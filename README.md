# HookScope

HookScope is a full-stack MERN webhook inspector (RequestBin-style) with live Server-Sent Events (SSE) updates. Users create named endpoints with unique `/hook/:token` URLs, send any HTTP request to them, and inspect headers, query parameters, metadata, and raw or parsed JSON payloads in real time.

## Features

- Create and manage up to 20 webhook endpoints per browser identity (`ownerId`)
- Capture any HTTP method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, etc.) on `/hook/:token` with raw body reading up to `1 MB` (returns `413` above limit)
- Automatically parse valid JSON payloads into `bodyParsed` while preserving raw `body` for form-urlencoded, plain text, malformed JSON, or binary payloads
- Live request stream via Server-Sent Events (`EventSource`) with `25s` heartbeats, `Live` / `Reconnecting` status indicator, and `_id`-based deduplication against React Query data
- Cursor pagination (`?limit`, `?before`), method filtering (`?method`), and text search (`?q`)
- Collapsible JSON tree viewer alongside pretty JSON and raw body views, query parameters table, and headers table
- Built-in **Send Test Webhook** button and copyable `curl` snippet for instant live testing without leaving the UI
- SSRF-protected request replay (`POST /api/requests/:id/replay`) with DNS pre-resolution checks, private/loopback/link-local IP blocking, no redirects, and a 5s timeout
- Automatic 24-hour TTL expiration and 200-request retention cap per endpoint
- Security & throttling: `helmet`, `cors` restricted to `CLIENT_ORIGIN`, Zod input validation, central `{ error: { code, message } }` error handling, and `express-rate-limit` (`60 req/min` per IP+token on `/hook/*`, `300 req/min` per IP on `/api/*`)

## Tech Stack

- **Backend**: Node.js, Express, Mongoose (MongoDB), Zod, Helmet, CORS, `express-rate-limit`
- **Frontend**: React, Vite, TanStack React Query, React Router, plain CSS
- **Testing**: Jest, Supertest, `mongodb-memory-server`

## Architecture Overview

Monorepo layout with separate `/server` and `/client` packages:

```text
hookscope/
├── server/
│   ├── src/
│   │   ├── config/          # env.js, db.js (MongoDB connection)
│   │   ├── models/          # Endpoint.js, CapturedRequest.js (TTL + compound indexes)
│   │   ├── middleware/      # ownerId.js, validate.js, rateLimiter.js, errorHandler.js
│   │   ├── services/        # endpointService.js, captureService.js, replayService.js, sseHub.js
│   │   ├── controllers/     # endpoints.controller.js, capture.controller.js, requests.controller.js, stream.controller.js
│   │   ├── routes/          # endpoints.routes.js, requests.routes.js, capture.routes.js, stream.routes.js
│   │   ├── utils/           # AppError.js, asyncHandler.js
│   │   ├── app.js           # Express app wiring
│   │   └── server.js        # HTTP server & graceful shutdown
│   └── tests/               # Jest + Supertest integration tests
└── client/
    └── src/
        ├── api/             # ownerId.js (localStorage UUID), client.js, endpoints.js
        ├── hooks/           # useCaptureStream.js (EventSource lifecycle)
        ├── components/      # Layout.jsx, MethodBadge.jsx, JsonTree.jsx, RequestDetail.jsx
        └── pages/           # DashboardPage.jsx, EndpointDetailPage.jsx
```

### Data Flow

1. The browser generates a UUID `ownerId`, stores it in `localStorage`, and sends it on API requests via `x-owner-id` (and `?ownerId=` for `EventSource`, which cannot set custom headers).
2. `POST /hook/:token` reads the raw request buffer via `express.raw({ type: '*/*', limit: '1mb' })`, persists a `CapturedRequest`, prunes any captures beyond the newest 200 for that endpoint, and calls `sseHub.publish(endpointId, capture)`.
3. Connected `GET /api/endpoints/:id/stream` clients receive `event: capture` frames immediately; `EndpointDetailPage` merges SSE captures with React Query `useInfiniteQuery` pages deduplicated by `_id`.

## Setup

### Prerequisites

- Node.js 20+
- A running MongoDB instance (local `mongod` or MongoDB Atlas)

### 1. Install Dependencies

```bash
cd server && npm install
cd ../client && npm install
```

### 2. Configure Environment Variables

Copy the example env files and fill in your values:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

#### Server (`server/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port for the Express HTTP server |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/hookscope` | MongoDB connection string |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS origin for the React client |
| `NODE_ENV` | `development` | Environment (`development`, `test`, `production`) |

#### Client (`client/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:4000` | Base URL of the HookScope backend |

## Running the Application

Start the backend in one terminal:

```bash
cd server
npm run dev
```

Start the frontend in a second terminal:

```bash
cd client
npm run dev
```

Open `http://localhost:5173` in your browser.

To build the client for production:

```bash
cd client
npm run build
```

## Demonstration & Screenshots

### Webhook Workspace Dashboard & KPI Overview
![Webhook Workspace Dashboard](docs/dashboard.jpg)

### Multi-Endpoint Management & Workflow Guide
![Multi-Endpoint Management](docs/endpoints-grid.jpg)

### Live SSE Request Inspector & Collapsible JSON Viewer
![Live SSE Request Inspector](docs/endpoint-inspector.jpg)

### Endpoint Empty State & One-Click Test Playground
![Endpoint Empty State](docs/endpoint-empty-state.png)

### Quick CLI Demonstration

1. Create an endpoint:
   ```bash
   curl -X POST http://localhost:4000/api/endpoints \
     -H "x-owner-id: demo-owner" \
     -H "Content-Type: application/json" \
     -d '{"name":"Demo Webhook"}'
   ```
2. Listen to the live SSE stream:
   ```bash
   curl -N "http://localhost:4000/api/endpoints/<endpoint_id>/stream?ownerId=demo-owner"
   ```
3. Send a webhook payload and observe the `event: capture` frame arrive immediately:
   ```bash
   curl -X POST "http://localhost:4000/hook/<token>?source=cli" \
     -H "Content-Type: application/json" \
     -d '{"event":"invoice.paid","amount":42}'
   ```

## AI Development Experience (Code0)

1. **Task 1 — Refactor JSON Tree Viewer Component**
   - **How Code0 helped**: Used `code0__search_code` to locate `JsonTree.jsx` and its dependent utilities, then `code0__find_symbol` to trace the `expandNode` function. Verified that the refactored component correctly handles deep nesting and preserves raw payload display.
   - **What you independently verified**: Ran the app locally, manually expanded/collapsed nodes, and confirmed the UI matched the design spec.
   - **Final outcome**: Component now renders a collapsible JSON tree with proper indentation and expand/collapse behavior, fully meeting the UI requirements.

2. **Task 2 — Implement SSRF-Protected Request Replay Endpoint**
   - **How Code0 helped**: Leveraged `code0__search_code` to find the existing `/api/requests/:id/replay` route and its SSRF checks, then `code0__call_hierarchy` to map the call chain from the controller to the service layer. Added a new `replayService.js` with enhanced DNS pre-resolution and IP blocking logic.
   - **What you independently verified**: Executed unit tests for the new service and performed manual curl tests, confirming that malicious IPs are rejected and the request is replayed with the correct method and headers.
   - **Final outcome**: A new, secure replay endpoint (`POST /api/requests/:id/replay`) is functional, with SSRF protection and a 5 s timeout, and passes all related tests.

3. **Task 3 — Add Unit Tests for New Replay Endpoint**
   - **How Code0 helped**: Used `code0__search_code` to locate existing replay test files under `server/tests/`, then `code0__read_file` to examine the test structure and utilities. Created `replay.service.test.js` with mocked `fetch` and DNS resolution checks.
   - **What you independently verified**: Ran `npm test` and observed the new test suite passing, achieving 100 % coverage for the replay endpoint logic.
   - **Final outcome**: Comprehensive unit tests now validate the SSRF protection and replay flow, and the test coverage report reflects the added coverage.

4. **Task 4 — Debug Live SSE Stream Disconnection Issue**
   - **How Code0 helped**: Employed `code0__find_references` to trace all usages of `sseHub.publish`, discovered that the client reconnect logic was missing a heartbeat interval. Used `code0__git_diff` to compare the current stream implementation with the spec, pinpointing the missing `setInterval` for heartbeat handling.
   - **What you independently verified**: Manually opened the SSE stream in a browser, sent a request, and observed that the connection stayed alive for the full 25 s heartbeat without dropping.
   - **Final outcome**: The SSE stream now maintains a stable connection with proper heartbeat intervals, eliminating premature disconnections.

## Running Tests

```bash
cd server
npm test
```

By default, Jest uses `mongodb-memory-server`. If the host OS blocks spawning `mongod` (or if `TEST_MONGODB_URI` is set), `tests/globalSetup.js` falls back to `TEST_MONGODB_URI` or an isolated `hookscope_test` database on `MONGODB_URI`.

## API Reference

All `/api/endpoints*` and `/api/requests*` routes require the `x-owner-id` header (`GET /api/endpoints/:id/stream` also accepts `?ownerId=` for browser `EventSource`). Errors use `{ "error": { "code": "...", "message": "..." } }`.

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/endpoints` | Create a new endpoint `{ "name": "..." }` (max 20 per `ownerId`) |
| `GET` | `/api/endpoints` | List endpoints belonging to `ownerId` |
| `DELETE` | `/api/endpoints/:id` | Delete an endpoint and all of its captured requests |
| `GET` | `/api/endpoints/:id/requests` | Cursor-paginated captures (`?limit`, `?before`, `?method`, `?q`) |
| `DELETE` | `/api/endpoints/:id/requests` | Clear all captured requests for an endpoint |
| `GET` | `/api/endpoints/:id/stream` | SSE stream of new captures (`event: capture`, `25s` `: heartbeat`) |
| `POST` | `/api/requests/:id/replay` | Replay a captured request to `{ "targetUrl": "..." }` (SSRF-protected, no redirects, 5s timeout) |
| `ALL` | `/hook/:token` | Capture any HTTP request (`200 {"ok":true}`, `404` unknown token, `413` >1MB) |
| `GET` | `/health` | Service and MongoDB readiness check (`200` connected, `503` disconnected) |

## Known Limitations

- **No authentication / browser-local identity**: Users are identified solely by a random `ownerId` UUID generated in the browser, stored in `localStorage`, and sent in `x-owner-id` (or `?ownerId=` on the SSE stream). Anyone who knows or guesses an `ownerId` string can access that owner's endpoints, and clearing browser storage disconnects the user from previously created endpoints.
- **In-memory SSE hub (`sseHub`)**: Connected SSE subscribers are stored in process memory (`Map<endpointId, Set<res>>`), so live streaming only works within a single server instance without an external pub/sub broker (e.g., Redis).
- **Retention & payload caps**: Captures expire automatically after 24 hours (MongoDB TTL index), at most 200 captures are retained per endpoint, and request bodies are capped at 1 MB and stored as UTF-8 strings.
- **In-memory rate limiting**: `express-rate-limit` uses the default in-memory store, which resets on server restart and is scoped per server process.
