const request = require('supertest');
const app = require('../src/app');
const Endpoint = require('../src/models/Endpoint');
const CapturedRequest = require('../src/models/CapturedRequest');
const { connectTestDb, clearTestDb, disconnectTestDb } = require('./helpers/db');

describe('Endpoints API & Ownership', () => {
  const ownerA = 'owner-a-uuid';
  const ownerB = 'owner-b-uuid';

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  test('GET /health reports connected status', async () => {
    const res = await request(app).get('/health').expect(200);
    expect(res.body).toEqual({ ok: true, db: 'connected' });
  });

  test('creates, lists, and deletes an endpoint with cascade capture cleanup', async () => {
    const createRes = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'Stripe Billing' })
      .expect(201);

    const ep = createRes.body.endpoint;
    expect(ep.name).toBe('Stripe Billing');
    expect(ep.ownerId).toBe(ownerA);
    expect(ep.token).toHaveLength(12);

    // Other owner should not see it
    const listB = await request(app)
      .get('/api/endpoints')
      .set('x-owner-id', ownerB)
      .expect(200);
    expect(listB.body.endpoints).toHaveLength(0);

    const listA = await request(app)
      .get('/api/endpoints')
      .set('x-owner-id', ownerA)
      .expect(200);
    expect(listA.body.endpoints).toHaveLength(1);
    expect(listA.body.endpoints[0]._id).toBe(ep._id);

    // Capture a request on this endpoint then delete endpoint
    await request(app)
      .post(`/hook/${ep.token}`)
      .send({ ok: true })
      .expect(200);

    expect(await CapturedRequest.countDocuments({ endpointId: ep._id })).toBe(1);

    await request(app)
      .delete(`/api/endpoints/${ep._id}`)
      .set('x-owner-id', ownerA)
      .expect(200, { ok: true });

    expect(await Endpoint.countDocuments({ _id: ep._id })).toBe(0);
    expect(await CapturedRequest.countDocuments({ endpointId: ep._id })).toBe(0);
  });

  test('returns 400 on validation failures and missing x-owner-id', async () => {
    const missingOwner = await request(app).get('/api/endpoints').expect(400);
    expect(missingOwner.body.error.code).toBe('MISSING_OWNER_ID');

    const emptyName = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: '   ' })
      .expect(400);
    expect(emptyName.body.error.code).toBe('VALIDATION_ERROR');

    const longName = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'x'.repeat(61) })
      .expect(400);
    expect(longName.body.error.code).toBe('VALIDATION_ERROR');

    const badId = await request(app)
      .delete('/api/endpoints/not-a-valid-id')
      .set('x-owner-id', ownerA)
      .expect(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('enforces max 20 endpoints per ownerId', async () => {
    const docs = Array.from({ length: 20 }, (_, i) => ({
      token: `tok_${String(i).padStart(8, '0')}`,
      ownerId: ownerA,
      name: `Endpoint ${i + 1}`,
    }));
    await Endpoint.insertMany(docs);

    const res = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'Endpoint 21' })
      .expect(400);

    expect(res.body.error.code).toBe('ENDPOINT_LIMIT_REACHED');
  });

  test('enforces ownership (403) and returns 404 for nonexistent endpoint', async () => {
    const createRes = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'Private Hook' })
      .expect(201);

    const epId = createRes.body.endpoint._id;

    const readForbidden = await request(app)
      .get(`/api/endpoints/${epId}/requests`)
      .set('x-owner-id', ownerB)
      .expect(403);
    expect(readForbidden.body.error.code).toBe('FORBIDDEN');

    const clearForbidden = await request(app)
      .delete(`/api/endpoints/${epId}/requests`)
      .set('x-owner-id', ownerB)
      .expect(403);
    expect(clearForbidden.body.error.code).toBe('FORBIDDEN');

    const deleteForbidden = await request(app)
      .delete(`/api/endpoints/${epId}`)
      .set('x-owner-id', ownerB)
      .expect(403);
    expect(deleteForbidden.body.error.code).toBe('FORBIDDEN');

    const notFound = await request(app)
      .get('/api/endpoints/000000000000000000000000/requests')
      .set('x-owner-id', ownerA)
      .expect(404);
    expect(notFound.body.error.code).toBe('NOT_FOUND');
  });
});
