const request = require('supertest');
const app = require('../src/app');
const CapturedRequest = require('../src/models/CapturedRequest');
const { connectTestDb, clearTestDb, disconnectTestDb } = require('./helpers/db');

describe('Capture API, Pagination, Filters & Retention', () => {
  const ownerId = 'capture-owner-uuid';

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  async function createTestEndpoint(name = 'Capture Bin') {
    const res = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerId)
      .send({ name })
      .expect(201);
    return res.body.endpoint;
  }

  test('captures JSON, form-urlencoded, and plain text payloads', async () => {
    const ep = await createTestEndpoint();

    await request(app)
      .post(`/hook/${ep.token}?env=prod`)
      .set('Content-Type', 'application/json')
      .send('{"event":"order.created","total":99}')
      .expect(200, { ok: true });

    await request(app)
      .post(`/hook/${ep.token}`)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('user=alice&role=admin')
      .expect(200, { ok: true });

    await request(app)
      .put(`/hook/${ep.token}`)
      .set('Content-Type', 'text/plain')
      .send('plain text body + special chars')
      .expect(200, { ok: true });

    const listRes = await request(app)
      .get(`/api/endpoints/${ep._id}/requests`)
      .set('x-owner-id', ownerId)
      .expect(200);

    const rows = listRes.body.requests;
    expect(rows).toHaveLength(3);

    // Newest first
    expect(rows[0].method).toBe('PUT');
    expect(rows[0].body).toBe('plain text body + special chars');
    expect(rows[0].bodyParsed).toBeUndefined();

    expect(rows[1].method).toBe('POST');
    expect(rows[1].contentType).toContain('application/x-www-form-urlencoded');
    expect(rows[1].body).toBe('user=alice&role=admin');
    expect(rows[1].bodyParsed).toBeUndefined();

    expect(rows[2].method).toBe('POST');
    expect(rows[2].query).toEqual({ env: 'prod' });
    expect(rows[2].bodyParsed).toEqual({ event: 'order.created', total: 99 });
    expect(rows[2].size).toBe(36);
  });

  test('keeps raw body without failing when Content-Type is application/json but body is invalid JSON', async () => {
    const ep = await createTestEndpoint();

    await request(app)
      .post(`/hook/${ep.token}`)
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(200, { ok: true });

    const listRes = await request(app)
      .get(`/api/endpoints/${ep._id}/requests`)
      .set('x-owner-id', ownerId)
      .expect(200);

    expect(listRes.body.requests).toHaveLength(1);
    expect(listRes.body.requests[0].body).toBe('{"broken":');
    expect(listRes.body.requests[0].bodyParsed).toBeUndefined();
  });

  test('returns 400 on invalid pagination query parameters', async () => {
    const ep = await createTestEndpoint();

    const badLimit = await request(app)
      .get(`/api/endpoints/${ep._id}/requests?limit=500`)
      .set('x-owner-id', ownerId)
      .expect(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');

    const badCursor = await request(app)
      .get(`/api/endpoints/${ep._id}/requests?before=not-a-cursor`)
      .set('x-owner-id', ownerId)
      .expect(400);
    expect(badCursor.body.error.code).toBe('INVALID_CURSOR');
  });

  test('returns 404 for unknown hook token', async () => {
    const res = await request(app)
      .post('/hook/doesNotExist')
      .send('hello')
      .expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  test('returns 413 for payloads exceeding 1MB', async () => {
    const ep = await createTestEndpoint();
    const oversized = Buffer.alloc(1024 * 1024 + 512, 'a');

    const res = await request(app)
      .post(`/hook/${ep.token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(oversized)
      .expect(413);

    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('supports cursor pagination, method filter, search q, and clear', async () => {
    const ep = await createTestEndpoint();

    await request(app).get(`/hook/${ep.token}?step=1`).expect(200);
    await request(app)
      .post(`/hook/${ep.token}`)
      .set('Content-Type', 'application/json')
      .send('{"msg":"first"}')
      .expect(200);
    await request(app)
      .put(`/hook/${ep.token}`)
      .set('Content-Type', 'text/plain')
      .send('a+b match target')
      .expect(200);
    await request(app).delete(`/hook/${ep.token}`).expect(200);

    const page1 = await request(app)
      .get(`/api/endpoints/${ep._id}/requests?limit=2`)
      .set('x-owner-id', ownerId)
      .expect(200);

    expect(page1.body.requests).toHaveLength(2);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get(`/api/endpoints/${ep._id}/requests?limit=2&before=${encodeURIComponent(page1.body.nextCursor)}`)
      .set('x-owner-id', ownerId)
      .expect(200);

    expect(page2.body.requests).toHaveLength(2);
    expect(page2.body.nextCursor).toBeNull();

    const allIds = [...page1.body.requests, ...page2.body.requests].map((r) => r._id);
    expect(new Set(allIds).size).toBe(4);

    const putOnly = await request(app)
      .get(`/api/endpoints/${ep._id}/requests?method=put`)
      .set('x-owner-id', ownerId)
      .expect(200);
    expect(putOnly.body.requests).toHaveLength(1);
    expect(putOnly.body.requests[0].method).toBe('PUT');

    const searchRes = await request(app)
      .get(`/api/endpoints/${ep._id}/requests?q=${encodeURIComponent('a+b')}`)
      .set('x-owner-id', ownerId)
      .expect(200);
    expect(searchRes.body.requests).toHaveLength(1);
    expect(searchRes.body.requests[0].body).toContain('a+b match');

    await request(app)
      .delete(`/api/endpoints/${ep._id}/requests`)
      .set('x-owner-id', ownerId)
      .expect(200);

    const afterClear = await request(app)
      .get(`/api/endpoints/${ep._id}/requests`)
      .set('x-owner-id', ownerId)
      .expect(200);
    expect(afterClear.body.requests).toHaveLength(0);
  });

  test('keeps only the most recent 200 captured requests per endpoint', async () => {
    const ep = await createTestEndpoint();
    const baseTime = Date.now() - 300000;

    const seeded = Array.from({ length: 200 }, (_, i) => ({
      endpointId: ep._id,
      method: 'POST',
      path: `/hook/${ep.token}`,
      query: {},
      headers: {},
      body: `seeded-${i}`,
      contentType: 'text/plain',
      ip: '127.0.0.1',
      size: 8,
      createdAt: new Date(baseTime + i * 1000),
    }));
    await CapturedRequest.insertMany(seeded);

    await request(app)
      .post(`/hook/${ep.token}`)
      .set('Content-Type', 'text/plain')
      .send('newest-capture-201')
      .expect(200);

    const count = await CapturedRequest.countDocuments({ endpointId: ep._id });
    expect(count).toBe(200);

    const oldest = await CapturedRequest.findOne({ endpointId: ep._id, body: 'seeded-0' }).lean();
    expect(oldest).toBeNull();
  });
});
