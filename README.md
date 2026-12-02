# RoadSathi

RoadSathi is a self-contained, responsive roadside-assistance platform for Nepal. It uses browser JavaScript and a dependency-free Node.js server, so no package installation is required.

## Run locally

1. Install Node.js 18 or newer.
2. Optionally copy `.env.example` to `.env` and set the values below.
3. Run `npm start` from this folder, then open `http://localhost:3000`.

The application creates `data/roadsathi.json` on first run. This local datastore supports the demo only; production needs a managed database with encryption, backups, access control and migrations.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Customer | `customer@roadsathi.test` | `Customer123!` |
| Provider | `provider@roadsathi.test` | `Provider123!` |
| Admin | `admin@roadsathi.test` | `Admin123!` |

## Included flows

- `scrypt` password hashing, signed HttpOnly sessions, role checks, validation and safe static-file serving.
- Customer registration, vehicle management, GPS capture, road-assistance booking, tracking, ETA lookup, messaging, invoices and reviews.
- Provider profile and availability management, verification, job acceptance and status progression.
- Admin verification and platform request/invoice oversight.
- Persisted users, providers, vehicles, service requests, message threads, notifications, invoices, reviews and sessions.

## Integrations and environment

Browser GPS is supported. `POST /api/route` reports a safe fallback estimate whenever real routing is unavailable, marked as `estimated`; it is not navigation-grade routing.

| Variable | Use |
| --- | --- |
| `MAPS_API_KEY`, `MAPS_DIRECTIONS_URL` | Maps/geocoding/directions provider for map tiles, traffic route geometry and accurate ETA. |
| `SMS_API_URL`, `SMS_API_KEY` | Notification provider for provider alerts and status updates. |
| `PAYMENT_PROVIDER`, `PAYMENT_SECRET_KEY` | PCI-compliant payment provider for invoice payments and webhooks. |
| `SESSION_SECRET` | Long, random production secret for session signing. |
| `PORT`, `SESSION_TTL_HOURS` | Local server configuration. |

Never expose keys in the browser or commit `.env`. Production should add HTTPS, rate limiting, CSRF controls appropriate to deployment, object storage for provider documents, audit retention, background workers, monitoring, privacy/consent policies, and WebSocket/SSE live tracking.

## API surface

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET|POST /api/vehicles`, `DELETE /api/vehicles/:id`
- `GET /api/providers`, `PATCH /api/provider/profile`
- `GET|POST /api/requests`, `POST /api/requests/:id/accept`, `PATCH /api/requests/:id/status`
- `POST /api/requests/:id/messages`, `POST /api/route`, `GET /api/notifications`, `GET /api/invoices`, `POST /api/reviews`
- `GET /api/admin/providers`, `PATCH /api/admin/providers/:id/verify`
