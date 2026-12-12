const http = require('http');
const request = require('supertest');
const app = require('../src/app');
const sseHub = require('../src/services/sseHub');
const { connectTestDb, clearTestDb, disconnectTestDb } = require('./helpers/db');

describe('Rate Limiter, Security Headers & SSE Stream', () => {
  const ownerA = 'sse-owner-a';
  const ownerB = 'sse-owner-b';

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    sseHub.closeAll();
    await disconnectTestDb();
  });

  test('rate limits /hook/:token at 60 req/min per IP+token and returns 429', async () => {
    const ep1Res = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'Rate Limit 1' })
      .expect(201);
    const ep2Res = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'Rate Limit 2' })
      .expect(201);

    const tok1 = ep1Res.body.endpoint.token;
    const tok2 = ep2Res.body.endpoint.token;

    for (let i = 0; i < 60; i += 1) {
      await request(app).post(`/hook/${tok1}`).send('ok').expect(200);
    }

    const blocked = await request(app).post(`/hook/${tok1}`).send('over').expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

    // Different token from same IP has its own bucket
    await request(app).post(`/hook/${tok2}`).send('allowed').expect(200);
  });

  test('applies Helmet and CORS restricted to CLIENT_ORIGIN', async () => {
    const allowed = await request(app)
      .get('/api/endpoints')
      .set('Origin', 'http://localhost:5173')
      .set('x-owner-id', ownerA)
      .expect(200);

    expect(allowed.headers['x-content-type-options']).toBe('nosniff');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const disallowed = await request(app)
      .get('/api/endpoints')
      .set('Origin', 'http://evil.example')
      .set('x-owner-id', ownerA)
      .expect(200);

    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('enforces ownership on SSE stream and delivers live captures', async () => {
    const epRes = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerA)
      .send({ name: 'SSE Endpoint' })
      .expect(201);

    const ep = epRes.body.endpoint;

    await request(app)
      .get(`/api/endpoints/${ep._id}/stream`)
      .set('x-owner-id', ownerB)
      .expect(403);

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const received = await new Promise((resolve, reject) => {
        const chunks = [];
        let hookSent = false;

        const req = http.get(
          `http://127.0.0.1:${port}/api/endpoints/${ep._id}/stream?ownerId=${ownerA}`,
          (res) => {
            expect(res.statusCode).toBe(200);
            expect(res.headers['content-type']).toContain('text/event-stream');

            res.on('data', async (buf) => {
              const text = buf.toString('utf8');
              chunks.push(text);
              const joined = chunks.join('');

              if (!hookSent && joined.includes(': connected')) {
                hookSent = true;
                try {
                  await request(app)
                    .post(`/hook/${ep.token}`)
                    .set('Content-Type', 'application/json')
                    .send('{"streamed":true}')
                    .expect(200);
                } catch (err) {
                  req.destroy();
                  reject(err);
                }
              }

              if (joined.includes('event: capture') && joined.includes('"streamed":true')) {
                req.destroy();
                resolve(joined);
              }
            });
          }
        );

        req.on('error', (err) => {
          if (err.code !== 'ECONNRESET') {
            reject(err);
          }
        });
      });

      expect(received).toContain('event: capture');
      expect(received).toContain('"streamed":true');

      // Give server close listener a tick to clean up
      await new Promise((r) => setTimeout(r, 50));
      expect(sseHub.getClientCount(ep._id)).toBe(0);
    } finally {
      sseHub.closeAll();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
