const dns = require('dns').promises;
const { EventEmitter } = require('events');
const http = require('http');
const request = require('supertest');
const app = require('../src/app');
const { isBlockedIp } = require('../src/services/replayService');
const { connectTestDb, clearTestDb, disconnectTestDb } = require('./helpers/db');

describe('Replay API & SSRF Protection', () => {
  const ownerA = 'replay-owner-a';
  const ownerB = 'replay-owner-b';

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  async function createCapturedRequest(ownerId = ownerA) {
    const epRes = await request(app)
      .post('/api/endpoints')
      .set('x-owner-id', ownerId)
      .send({ name: 'Replay Endpoint' })
      .expect(201);

    const ep = epRes.body.endpoint;

    await request(app)
      .post(`/hook/${ep.token}`)
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', 'sig-123')
      .set('Authorization', 'Bearer synthetic')
      .set('Cookie', 'session=synthetic')
      .send('{"event":"payment.succeeded"}')
      .expect(200);

    const listRes = await request(app)
      .get(`/api/endpoints/${ep._id}/requests`)
      .set('x-owner-id', ownerId)
      .expect(200);

    return listRes.body.requests[0];
  }

  test('isBlockedIp blocks all private, loopback, link-local, and mapped IPv6 ranges', () => {
    const blocked = [
      '10.0.0.1',
      '10.255.255.255',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.0.1',
      '192.168.1.50',
      '127.0.0.1',
      '127.255.0.1',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.5',
    ];
    for (const ip of blocked) {
      expect(isBlockedIp(ip)).toBe(true);
    }

    const allowed = ['93.184.216.34', '172.15.255.255', '172.32.0.1', '8.8.8.8', '2606:4700:4700::1111'];
    for (const ip of allowed) {
      expect(isBlockedIp(ip)).toBe(false);
    }
  });

  test('enforces ownership (403/404) and validates targetUrl', async () => {
    const captured = await createCapturedRequest(ownerA);

    await request(app)
      .post(`/api/requests/${captured._id}/replay`)
      .set('x-owner-id', ownerB)
      .send({ targetUrl: 'https://example.com/hook' })
      .expect(403);

    await request(app)
      .post('/api/requests/000000000000000000000000/replay')
      .set('x-owner-id', ownerA)
      .send({ targetUrl: 'https://example.com/hook' })
      .expect(404);

    await request(app)
      .post(`/api/requests/${captured._id}/replay`)
      .set('x-owner-id', ownerA)
      .send({ targetUrl: '' })
      .expect(400);

    const badProto = await request(app)
      .post(`/api/requests/${captured._id}/replay`)
      .set('x-owner-id', ownerA)
      .send({ targetUrl: 'file:///etc/passwd' })
      .expect(400);
    expect(badProto.body.error.code).toBe('SSRF_BLOCKED');
  });

  test('rejects literal private/loopback/link-local IPs and DNS resolving to loopback', async () => {
    const captured = await createCapturedRequest(ownerA);

    const blockedUrls = [
      'http://127.0.0.1:4000/hook',
      'http://10.0.0.5/hook',
      'http://172.16.10.2/hook',
      'http://192.168.1.1/hook',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]:8080/hook',
      'http://[fc00::1]/hook',
      'http://[::ffff:127.0.0.1]/hook',
      'http://localhost:4000/hook',
    ];

    for (const targetUrl of blockedUrls) {
      const res = await request(app)
        .post(`/api/requests/${captured._id}/replay`)
        .set('x-owner-id', ownerA)
        .send({ targetUrl })
        .expect(400);
      expect(res.body.error.code).toBe('SSRF_BLOCKED');
    }

    jest.spyOn(dns, 'lookup').mockResolvedValueOnce([{ address: '10.20.30.40', family: 4 }]);
    const dnsBlocked = await request(app)
      .post(`/api/requests/${captured._id}/replay`)
      .set('x-owner-id', ownerA)
      .send({ targetUrl: 'https://internal.example.com/webhook' })
      .expect(400);
    expect(dnsBlocked.body.error.code).toBe('SSRF_BLOCKED');
  });

  test('forwards captured request to verified public target without following redirects', async () => {
    const captured = await createCapturedRequest(ownerA);

    jest.spyOn(dns, 'lookup').mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }]);

    let capturedOpts;
    let writtenBody = '';
    const originalHttpRequest = http.request.bind(http);
    jest.spyOn(http, 'request').mockImplementation((urlOrOpts, opts, cb) => {
      if (!(urlOrOpts instanceof URL) || urlOrOpts.hostname === '127.0.0.1') {
        return originalHttpRequest(urlOrOpts, opts, cb);
      }
      capturedOpts = opts;
      const fakeReq = new EventEmitter();
      fakeReq.write = (chunk) => {
        writtenBody += chunk.toString('utf8');
      };
      fakeReq.destroy = jest.fn();
      fakeReq.end = () => {
        const fakeRes = new EventEmitter();
        fakeRes.statusCode = 302;
        fakeRes.statusMessage = 'Found';
        fakeRes.headers = { location: 'http://127.0.0.1/secret' };
        cb(fakeRes);
        fakeRes.emit('data', Buffer.from('redirecting'));
        fakeRes.emit('end');
      };
      return fakeReq;
    });

    const res = await request(app)
      .post(`/api/requests/${captured._id}/replay`)
      .set('x-owner-id', ownerA)
      .send({ targetUrl: 'http://webhooks.example.com/receive' })
      .expect(200);

    expect(capturedOpts.method).toBe('POST');
    expect(capturedOpts.timeout).toBe(5000);
    expect(capturedOpts.headers.host).toBeUndefined();
    expect(capturedOpts.headers['x-webhook-signature']).toBeUndefined();
    expect(capturedOpts.headers.authorization).toBeUndefined();
    expect(capturedOpts.headers.cookie).toBeUndefined();
    capturedOpts.lookup('webhooks.example.com', {}, (err, ip) => {
      expect(ip).toBe('93.184.216.34');
    });
    expect(writtenBody).toBe('{"event":"payment.succeeded"}');

    // Redirect is returned directly, not followed
    expect(res.body.replay.status).toBe(302);
    expect(res.body.replay.body).toBe('redirecting');
  });

  test('blocks mixed public/private DNS records before opening the target', async () => {
    const captured = await createCapturedRequest();
    jest.spyOn(dns, 'lookup').mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 }, { address: '::1', family: 6 },
    ]);
    const result = await request(app).post('/api/requests/' + captured._id + '/replay')
      .set('x-owner-id', ownerA).send({ targetUrl: 'https://mixed.example.org/hook' }).expect(400);
    expect(result.body.error.code).toBe('SSRF_BLOCKED');
  });

  test('stops an oversized upstream response before it finishes', async () => {
    const captured = await createCapturedRequest();
    const original = http.request.bind(http);
    const destroy = jest.fn();
    jest.spyOn(http, 'request').mockImplementation((url, opts, callback) => {
      if (!(url instanceof URL) || url.hostname !== '93.184.216.34') return original(url, opts, callback);
      const req = new EventEmitter();
      req.write = jest.fn();
      req.destroy = destroy;
      req.end = () => {
        const res = new EventEmitter();
        callback(res);
        res.emit('data', Buffer.alloc(256 * 1024 + 1));
      };
      return req;
    });
    const result = await request(app).post('/api/requests/' + captured._id + '/replay')
      .set('x-owner-id', ownerA).send({ targetUrl: 'http://93.184.216.34/sample' }).expect(502);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(result.body.error.code).toBe('REPLAY_TOO_LARGE');
  });

  test('returns 504 when target exceeds 5s timeout', async () => {
    const captured = await createCapturedRequest(ownerA);

    jest.spyOn(dns, 'lookup').mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }]);

    const originalHttpRequest = http.request.bind(http);
    jest.spyOn(http, 'request').mockImplementation((urlOrOpts, opts, cb) => {
      if (!(urlOrOpts instanceof URL) || urlOrOpts.hostname === '127.0.0.1') {
        return originalHttpRequest(urlOrOpts, opts, cb);
      }
      const fakeReq = new EventEmitter();
      fakeReq.write = jest.fn();
      fakeReq.destroy = jest.fn();
      fakeReq.end = () => {
        process.nextTick(() => fakeReq.emit('timeout'));
      };
      return fakeReq;
    });

    const res = await request(app)
      .post(`/api/requests/${captured._id}/replay`)
      .set('x-owner-id', ownerA)
      .send({ targetUrl: 'http://slow.example.com/hook' })
      .expect(504);

    expect(res.body.error.code).toBe('REPLAY_TIMEOUT');
  });
});
