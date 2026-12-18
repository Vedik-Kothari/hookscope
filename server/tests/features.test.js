const request = require('supertest');
const crypto = require('node:crypto');
const app = require('../src/app');
const Endpoint = require('../src/models/Endpoint');
const { connectTestDb, clearTestDb, disconnectTestDb } = require('./helpers/db');

const owner = 'test-workspace';
const auth = { 'x-owner-id': owner };
const response = { status: 500, type: 'text', body: 'try later', delayMs: 30, headers: { 'Retry-After': '4' } };
let endpoint, api, hook;

async function create() {
  const result = await request(app).post('/api/endpoints').set(auth).send({ name: 'Payments' }).expect(201);
  return result.body.endpoint;
}

async function rows() {
  const result = await request(app).get(api + '/requests').set(auth).expect(200);
  return result.body.requests;
}

beforeAll(connectTestDb);
beforeEach(async () => {
  await clearTestDb();
  endpoint = await create();
  api = '/api/endpoints/' + endpoint._id;
  hook = '/hook/' + endpoint.token;
});
afterAll(disconnectTestDb);

test('default success, delayed error capture and reset', async () => {
  await request(app).get(hook).expect(200, { ok: true });
  await request(app).patch(api).set(auth).send({ response }).expect(200);
  const start = Date.now();
  await request(app).post(hook).send('demo').expect(500, 'try later').expect('Retry-After','4');
  expect(Date.now() - start).toBeGreaterThanOrEqual(25);
  expect((await rows())[0]).toMatchObject({ responseStatus: 500, delayMs: 30, body: 'demo' });
  await request(app).patch(api).set(auth).send({ response: endpoint.response }).expect(200);
  await request(app).get(hook).expect(200, { ok: true });
});

test('rejects unsafe headers, invalid bodies, delays and status codes', async () => {
  for (const change of [{ delayMs: -1 }, { delayMs: 3001 }, { status: 600 }, { type: 'json' },
    { headers: { 'Set-Cookie': 'a' } }, { headers: { 'X-Demo-Event': 'a\r\nb' } }]) {
    await request(app).patch(api).set(auth).send({ response: { ...response, ...change } }).expect(400);
  }
});

test('configuration and analytics require ownership', async () => {
  await request(app).patch(api).set('x-owner-id','other').send({ response }).expect(403);
  await request(app).get(api + '/analytics').set('x-owner-id','other').expect(403);
  const empty = await request(app).get(api + '/analytics').set(auth).expect(200);
  expect(empty.body).toMatchObject({ total: 0, average: 0, duplicates: 0 });
});

test('duplicates use exact method, raw query and bytes inside one endpoint', async () => {
  const second = await create();
  await request(app).post('/hook/' + second.token).send('abc').expect(200);
  await request(app).post(hook).send('abc').expect(200);
  await request(app).post(hook).send('abc').expect(200);
  await request(app).post(hook + '?x=1').send('abc').expect(200);
  await request(app).put(hook).send('abc').expect(200);
  const captures = await rows();
  expect(captures).toHaveLength(4);
  expect(captures[2].duplicateOf).toBe(captures[3]._id);
  const stats = await request(app).get(api + '/analytics').set(auth).expect(200);
  expect(stats.body).toMatchObject({ total: 4, duplicates: 1, average: 3, methods: { POST: 3, PUT: 1 },
    statuses: { 200: 4 }, signatures: { 'Not configured': 4 } });
  expect(Object.values(stats.body.hours).reduce((a,b) => a+b, 0)).toBe(4);
});

test('signatures use exact raw bytes, omit secrets and retain invalid deliveries', async () => {
  const header = 'x-webhook-signature';
  const secret = crypto.randomBytes(24).toString('hex');
  const signing = { header, secret };
  delete process.env.SIGNING_KEY;
  await request(app).patch(api).set(auth).send({ signing }).expect(503);
  process.env.SIGNING_KEY = crypto.randomBytes(32).toString('hex');
  const updated = await request(app).patch(api).set(auth).send({ signing }).expect(200);
  expect(updated.text).not.toContain(secret);
  expect(updated.body.endpoint.encryptedSecret).toBeUndefined();
  const stored = await Endpoint.findById(endpoint._id).select('+encryptedSecret');
  expect(stored.encryptedSecret).toBeTruthy();
  expect(stored.encryptedSecret).not.toContain(secret);
  const bytes = '{ "a": 1 }';
  const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(bytes).digest('hex');
  await request(app).post(hook).set(header,signature).type('json').send(bytes).expect(200);
  await request(app).post(hook).set(header,signature).type('json').send('{"a":1}').expect(200);
  await request(app).post(hook).set(header,'short').send(bytes).expect(200);
  await request(app).post(hook).send(bytes).expect(200);
  const result = await request(app).get(api + '/requests').set(auth).expect(200);
  expect(result.text).not.toContain(secret);
  expect(result.text).not.toContain(stored.encryptedSecret);
  expect(result.body.requests.map(r => r.signature)).toEqual(['Missing signature','Invalid signature','Invalid signature','Verified']);
  await request(app).patch(api).set(auth).send({ signing: null }).expect(200);
  await request(app).get(hook).expect(200);
  expect((await rows())[0].signature).toBe('Not configured');
});

test('blocked replay history appears in retained metrics without leaking target credentials', async () => {
  await request(app).post(hook).send('test').expect(200);
  const [row] = await rows();
  for (const targetUrl of ['https://user:private@example.org/', 'http://100.64.0.1', 'http://[64:ff9b::1]']) {
    await request(app).post('/api/requests/' + row._id + '/replay').set(auth).send({ targetUrl }).expect(400);
  }
  const [updated] = await rows();
  expect(updated.replays).toHaveLength(3);
  expect(JSON.stringify(updated.replays)).not.toContain('private');
  const stats = await request(app).get(api + '/analytics').set(auth).expect(200);
  expect(stats.body.replays).toEqual({ failed: 3 });
});

test('parallel creates cannot cross the per-owner cap', async () => {
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    request(app).post('/api/endpoints').set(auth).send({ name: 'parallel' })));
  expect(results.filter(r => r.status === 201)).toHaveLength(19);
  expect(results.filter(r => r.status === 400)).toHaveLength(1);
});

test('replay refuses sensitive body fields before contacting a destination', async () => {
  await request(app).post(hook).send({ nested: { apiKey: 'fake' } }).expect(200);
  const [row] = await rows();
  const response = await request(app).post('/api/requests/' + row._id + '/replay')
    .set(auth).send({ targetUrl: 'http://127.0.0.1' }).expect(400);
  expect(response.body.error.code).toBe('UNSAFE_REPLAY');
});

test('untyped bytes are retained and unsupported encoding is explicit', async () => {
  await request(app).post(hook).send('untyped').unset('Content-Type').expect(200);
  expect((await rows())[0].body).toBe('untyped');
  await request(app).post(hook).set('Content-Encoding', 'unsupported').send('data').expect(415);
});
