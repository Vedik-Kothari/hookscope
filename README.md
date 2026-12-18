# HookScope

Capture, inspect and compare webhooks as they arrive. Use a configurable receiver to reproduce failures without changing your application.

When a payment notification appears twice, seeing the latest JSON is only the beginning. HookScope keeps both deliveries, highlights possible retries, compares fields side by side and shows the response configured for each delivery.

## Try it in two minutes

1. Create **Payments**. The inspector opens automatically. Check for **Live SSE**.
2. Open **Playground** and send the synthetic **Payment successful** example twice. The second delivery should link to the earlier match.
3. Change `amount` from 4900 to 5900 and send again. Check the original and newest rows in that order. Choose **Compare two** and inspect `payload.amount`.
4. Under **Response**, load **500 Server error** and save. Send again. The playground shows HTTP 500 and the feed still receives a row. Choose **Reset to 200** afterwards.
5. Open **Analytics** for the retained window. Use **/** to focus request search. Select rows to export masked JSON.

## Run locally

Use Node.js 20.19+ (tested on 24.19), npm and a running MongoDB server. The client and server have separate lockfiles. From the repository root run

```sh
npm ci --prefix server
npm ci --prefix client
npm run dev --prefix server
```

In a second terminal run `npm run dev --prefix client`. Open [localhost:5173](http://localhost:5173). For custom settings copy each package's `.env.example` to its own `.env`. Keep real credentials out of Git.

| Variable | Location | Default or purpose |
|---|---|---|
| PORT | server | 4000 |
| MONGODB_URI | server | mongodb://127.0.0.1:27017/hookscope |
| CLIENT_ORIGIN | server | http://localhost:5173, exact browser origin |
| NODE_ENV | server | development |
| SIGNING_KEY | server | Optional 64 random hex digits, required to save signing secrets |
| VITE_API_URL | client | http://localhost:4000, public API base at build time |
| TEST_MONGODB_URI | test process only | Optional local server such as mongodb://127.0.0.1:27017 without a database name |

For signature support, generate 32 random bytes with a password manager and store their hex representation in the server's secret settings. Restart the server. Keep the same key across restarts. Changing it requires re-entering endpoint secrets. Never put it in Vite variables.

## Architecture

```text
React + Router + TanStack Query  ── owner-scoped API ──> Express routes
          ↑                                             ↓ middleware + Zod
          │ EventSource                                 ↓ controllers
          └──────── in-memory SSE hub <──── capture service ──── Mongoose / MongoDB
                                                   ↑
Playground or sender ─────── /hook/:token ─────────┘
Explicit replay ─── ownership + destination checks ─── pinned Node HTTP(S) request
```

React and plain CSS run in Vite. Express uses Helmet, CORS and express-rate-limit. MongoDB stores two collections.

- **Endpoint** holds a name, unique random token, indexed browser owner ID, creation time, response settings and optional signature header and encrypted secret. Creation is serialized per owner in the server process to enforce the 20-endpoint limit.
- **CapturedRequest** holds the endpoint ID, timestamp, method, path, query, headers, IP, type, byte size, UTF-8 text, optional parsed JSON, configured status and delay, signature result, fingerprint, optional earlier match and last ten replay attempts. A TTL index expires data after roughly 24 hours. Each insert prunes beyond 200 rows. Compound indexes support endpoint and fingerprint lookups ordered by timestamp and ID.

## API

Send `x-owner-id` on management requests. Browser EventSource also accepts `?ownerId=` on the stream. Errors use `{ "error": { "code": "...", "message": "..." } }`. Management JSON is capped at 100 KB and 300 calls per IP per minute.

| Method | Path | Purpose |
|---|---|---|
| POST / GET | /api/endpoints | Create with `{"name":"Payments"}` or list with activity |
| PATCH | /api/endpoints/:id | Update response and/or signing |
| DELETE | /api/endpoints/:id | Remove endpoint and captures |
| GET | /api/endpoints/:id/requests | Newest first, limit 1–100 (default 50), before = nextCursor, method, q |
| DELETE | /api/endpoints/:id/requests | Clear captures and their replay history |
| GET | /api/endpoints/:id/stream | SSE capture events and 25-second heartbeat |
| GET | /api/endpoints/:id/analytics | Counts, active UTC hours, methods, average bytes, signatures, configured statuses, duplicate and replay counts |
| POST | /api/requests/:id/replay | Send `{"targetUrl":"https://example.org/receiver"}` to a destination you control |
| HTTP methods | /hook/:token | Public capture, default HTTP 200 with `{"ok":true}`, 404 for unknown token, 413 over 1 MB |
| GET | /health | 200 connected or 503 disconnected |

Example settings update

```json
{
  "response": {
    "status": 429,
    "delayMs": 250,
    "type": "json",
    "body": "{\"retry\":true}",
    "headers": { "Retry-After": "30", "X-Demo-Event": "payments" }
  }
}
```

- Use integer statuses 200–599 except 204, 205 and 304. Choose `text` or `json` with a body of up to 4096 characters. Only the two example headers are accepted. A timer delays the response by 0–3000 ms after capture. At 50 outstanding waits a new delayed response gets 503. Recorded settings describe the simulation, not confirmed delivery or observed latency.
- Public hooks accept uncompressed requests up to 1 MB at 60 per IP and token per minute. Browser preflights can be handled by CORS before capture. Binary data is decoded as UTF-8 for display. Invalid or excessively nested JSON remains available as text. Search checks path, body, method and content type.
- For generic HMAC verification, PATCH a `signing` object with `header` set to `x-webhook-signature` or `x-signature-256` and an 8–256 character `secret`. Use `signing: null` to disable. Send `sha256=` followed by 64 hexadecimal HMAC-SHA256 digits calculated over the exact raw bytes with the UTF-8 secret. The server checks length and format before timing-safe comparison. Missing, invalid and unavailable verification remain inspectable. This does not implement provider-specific timestamp or replay checks. AES-256-GCM protects configured secrets with a fresh IV and endpoint ID as associated data. Secrets are excluded from API results.
- SHA-256 covers the UTF-8 JSON encoding of [method, original query string without leading ?] followed by the raw body bytes. Lookup is scoped to the endpoint and excludes headers. Whitespace and query order matter. Concurrent arrivals may both miss the other insert. A match suggests a retry. Idempotency would require preventing duplicate business effects, which this inspector does not attempt.
- Compare walks shared objects by key and arrays by index. Added or removed subtrees count once. Moving an array entry can affect several indices. Metadata, parsed payload and raw text are counted separately. At most 500 comparison rows render. Masking can conceal differences.
- Analytics describes retained data across all filters, including historical duplicate flags whose references may have expired. Only hours with deliveries are shown. The feed merges by ID and refetches on stream open, reconnect and every minute. Events outside retention cannot be recovered.

## Security and operating limits

Use synthetic events. The browser UUID in local storage acts as a bearer capability. Anyone with it can manage the workspace. Clearing storage loses access. Protect capture URLs too. Avoid logging stream queries or bodies. CORS limits browser reads and does not authenticate callers.

The inspector masks common credential keys. Reveal affects display only. Copies, comparison, exports and reproduction commands use masked data. The generated POSIX cURL uses a placeholder URL and omits captured headers and query. Raw requests remain in MongoDB and owner-authorized API responses. Free text, unusual field names and embedded credentials can evade detection. Review data before sharing.

Replay requires a deliberate send. Only public HTTP(S) default ports are accepted, without URL credentials, query or fragment. The server checks literal addresses and all DNS results, pins a validated address on a fresh connection, skips redirects, allows selected content types only and rejects suspicious bodies. GET and HEAD omit bodies. Replay uses UTF-8 text, a five-second network deadline, a 256 KB response limit and up to 2048 preview characters. The immediate result shows the full target. History keeps only its origin for privacy. Restrict outbound traffic at the network layer before exposing replay publicly.

Use one API instance. SSE clients, delay slots, rate counters and creation locks are process-local. For deployment build with `npm run build --prefix client`, serve `client/dist` with SPA fallback, configure HTTPS origins and MongoDB, then run `npm start --prefix server`. Disable proxy buffering on event streams and allow idle intervals above 25 seconds. Verify IP forwarding rules for your specific proxy before relying on throttling.

## Verification

```sh
npm test --prefix server
node --test client/inspect.test.js
npm run build --prefix client
```

Jest and Supertest use a temporary MongoDB server by default. The first run can download a large binary. Windows defaults to MongoDB 7.0.14 for test compatibility. Set MONGOMS_VERSION to override. Tests ignore the application's .env and generate a separate database name. Only a loopback test URI supplied directly to the process is accepted.

Verified on Windows with Node 24.19 and temporary MongoDB 7.0.14. The original 20 tests passed before changes. The updated suite passed 31 backend tests and 3 client utility tests. Vite built successfully. Browser checks covered creation, SSE, payment retries, side-by-side comparison, HTTP 500, analytics and reset. External replay transport was mocked. No coverage percentage was measured.

## Screenshots

Earlier working UI, before the new inspector panels and dashboard changes. The current workflow is described above.

![Original endpoint dashboard](docs/dashboard.jpg)
![Original JSON inspector](docs/endpoint-inspector.jpg)

## AI development workflow

The author confirmed these earlier Code0 activities. Current filenames and behavior are listed for reproducibility.

- Code search and symbol lookup helped trace the recursive JSON viewer. Manual expansion and collapse checks informed the refactor in `JsonTree.jsx`.
- Code search and call hierarchy helped trace replay from route to service. The author tested blocked destinations and forwarding with curl and automated checks.
- Code search and file reading informed the replay tests. The current `server/tests/replay.test.js` mocks DNS and Node HTTP transport.
- Reference lookup and diff review helped investigate live disconnections. The author observed heartbeat behavior in a browser. Today the server sends heartbeats and the browser hook handles reconnects.

Codex assisted with the subsequent audit, implementation, tests, UI checks and documentation. Future work includes authenticated workspaces, durable event recovery across instances and byte-preserving binary storage.
