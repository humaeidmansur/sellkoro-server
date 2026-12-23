# SellKoro Backend

SellKoro is a community marketplace for buying and selling pre-owned products. This repository contains the Express API, Better Auth integration, MongoDB persistence, Stripe Checkout integration, analytics, reviews, and the Gemini shopping assistant.

## Technology

- Node.js (ES modules)
- Express 5 and TypeScript
- MongoDB official Node.js driver
- Better Auth with JWT/JWKS verification
- Stripe Checkout and signed webhooks
- Google Gemini through the official `@google/genai` SDK

## Architecture

The API is organized by feature under `src/module`. Each feature generally contains a route, controller, and model. Routes reuse the shared token, admin, and seller middleware. MongoDB access is provided by `src/config/db.ts`; the API does not use an ORM.

```text
server/
├── index.ts
├── src/
│   ├── app.ts
│   ├── config/          # Auth and MongoDB configuration
│   ├── middleware/      # Database, JWT, admin, and seller guards
│   └── module/          # Feature routes, controllers, and models
└── dist/                # TypeScript build output
```

## Database collections

Better Auth manages `user`, `account`, `session`, `verification`, and `jwks`. Marketplace data uses:

- `products` — listings, moderation state, inventory, and maintained review rating totals.
- `categories` — active/inactive marketplace categories.
- `sellerApplications` — seller applications and review metadata.
- `orders` — buyer/seller, listing snapshot, order/payment status, and trusted totals.
- `payments` — Stripe Checkout session and payment identifiers, amount, currency, and status.
- `reviews` — purchase-linked reviews and moderation state.

Feature models create supporting indexes on use, including unique category name/slug, one review per order, payment session/payment-intent uniqueness, and query indexes for buyer/seller history, moderation, analytics, and public listings. Payment uniqueness allows only one pending or paid payment record per order.

## Environment variables

Set these in the deployment environment or a local, untracked environment file. Do not commit credentials.

**Core**

- `MONGODB_URI`
- `DB_NAME`
- `PORT`
- `NODE_ENV`
- `CLIENT_URL`
- `BETTER_AUTH_URL`
- `BETTER_AUTH_SECRET`

**Optional Better Auth providers**

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

**Stripe**

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_CURRENCY` (defaults to `usd`)

**Gemini**

- `GEMINI_API_KEY`
- `GEMINI_MODEL` (defaults to `gemini-2.5-flash`)
- `GEMINI_REQUEST_TIMEOUT_MS` (defaults to 15000; accepted range is 250–60000)

## Install and run

Run commands from this directory:

```sh
npm ci
npm run dev
```

Build and run the production output:

```sh
npm run build
npm start
```

`npm run build` runs the TypeScript compiler. `npm run dev` uses `tsx watch index.ts`. The server connects to MongoDB before listening and closes the HTTP server and MongoDB client on `SIGINT`/`SIGTERM`.

## Authentication and permissions

Better Auth handles registration, login, sessions, and JWT issuance. Clients can request a JWT through the Better Auth token endpoint and send it as:

```http
Authorization: Bearer <JWT>
```

The API verifies JWT signatures against Better Auth's JWKS and validates issuer/audience. Roles are `user`, `seller`, and `admin`; the server does not accept a client-selected role. Seller-only routes require an approved seller status. Admin routes use the shared admin guard. Admin provisioning is an operational task and must not be exposed through public registration.

## API

Unless stated otherwise, successful JSON endpoints use `{ "success": true, "data": ... }`. Paginated responses include `pagination`. Protected routes require a Bearer JWT.

### Authentication

Better Auth is mounted at `/api/auth/*`. Refer to Better Auth for the supported sign-up, sign-in, session, and token actions.

### Seller applications

| Method | Path | Access |
|---|---|---|
| POST | `/seller-applications` | Authenticated user |
| GET | `/seller-applications/me` | Applicant |
| GET | `/admin/seller-applications` | Admin |
| GET | `/admin/seller-applications/:id` | Admin |
| PATCH | `/admin/seller-applications/:id/approve` | Admin |
| PATCH | `/admin/seller-applications/:id/reject` | Admin |

### Categories

| Method | Path | Access |
|---|---|---|
| GET | `/categories` | Public; active only |
| GET | `/categories/:id` | Public; active only |
| GET | `/admin/categories` | Admin |
| POST | `/admin/categories` | Admin |
| PATCH | `/admin/categories/:id` | Admin |
| PATCH | `/admin/categories/:id/status` | Admin |
| DELETE | `/admin/categories/:id` | Admin; referenced categories are protected |

### Products

| Method | Path | Access |
|---|---|---|
| GET | `/products` | Public; approved listings |
| GET | `/products/featured` | Public; approved featured listings |
| GET | `/products/search` | Public; approved listings |
| GET | `/products/:id` | Public; approved listings |
| POST | `/products` | Approved seller |
| PUT | `/products/:id` | Authenticated owner or admin |
| DELETE | `/products/:id` | Admin |
| GET | `/admin/products` | Admin |
| GET | `/admin/products/:id` | Admin |
| PATCH | `/admin/products/:id/approve` | Admin |
| PATCH | `/admin/products/:id/reject` | Admin |

Public product queries support `search`/`q`, `category`, `minPrice`, `maxPrice`, `condition`, `location`, `sortBy`, `order`, `page`, and `limit`. Admin listing queries support `status`, `page`, and `limit`.

### Orders

| Method | Path | Access |
|---|---|---|
| POST | `/orders` | Authenticated buyer |
| GET | `/orders/my-orders` | Authenticated buyer |
| GET | `/orders/:id` | Owning buyer |
| PATCH | `/orders/:id/cancel` | Owning buyer |
| GET | `/seller/orders` | Approved seller |
| PATCH | `/seller/orders/:id/status` | Owning seller |
| GET | `/admin/orders` | Admin |
| GET | `/admin/orders/:id` | Admin |

Order totals are calculated from the listing on the server. An order includes a listing snapshot so history remains readable if a listing is later removed.

### Payments

| Method | Path | Access |
|---|---|---|
| POST | `/payments/create-checkout-session` | Owning buyer; body contains only `orderId` |
| GET | `/payments/my-payments` | Authenticated buyer |
| GET | `/payments/:id` | Owning buyer |
| POST | `/payments/webhook` | Stripe signature |

Configure the Stripe webhook destination as `/payments/webhook` and subscribe to Checkout events for completed, asynchronous success/failure, and expiration. The webhook route is mounted with an Express raw-body parser before JSON parsing. Configure test keys for development and separate live keys only in production.

Payment status is changed by signed Stripe webhooks, not by a success redirect. A failed/expired order currently needs a new order to attempt payment again.

### Reviews

| Method | Path | Access |
|---|---|---|
| POST | `/reviews` | Authenticated buyer with a delivered, paid order; body uses `orderId`, `rating`, `text` |
| GET | `/reviews/product/:productId` | Public; approved reviews only |
| GET | `/reviews/my-reviews` | Authenticated buyer |
| PATCH | `/reviews/:id` | Owning buyer |
| DELETE | `/reviews/:id` | Owning buyer |
| GET | `/admin/reviews` | Admin |
| PATCH | `/admin/reviews/:id/status` | Admin |

Reviews begin pending moderation. Approved reviews alone contribute to public averages and product rating totals.

### Analytics

| Method | Path | Access |
|---|---|---|
| GET | `/admin/analytics/overview` | Admin |
| GET | `/admin/analytics/sales` | Admin |
| GET | `/admin/analytics/users` | Admin |
| GET | `/admin/analytics/products` | Admin |
| GET | `/seller/analytics/overview` | Approved seller |
| GET | `/seller/analytics/sales` | Approved seller |
| GET | `/seller/analytics/products` | Approved seller |

Analytics accept optional `from` and `to` ISO date/datetime parameters; date-only `to` values include that entire UTC day. Sales and user trend endpoints also accept `interval=day|week|month`. Revenue counts only paid, non-cancelled orders. Seller scope is derived from the verified JWT.

### Shopping assistant

| Method | Path | Access |
|---|---|---|
| POST | `/ai/chat` | Authenticated user; body `{ "message": "..." }` |

The assistant uses approved, publicly available listing data and returns recommendations containing database product IDs and prices. It cannot perform marketplace operations. Per-user in-memory rate limiting is applied.

### Health

| Method | Path | Access |
|---|---|---|
| GET | `/health` | Public; includes MongoDB ping status |

## Testing

```sh
npm run build
git diff --check
```

There is no persistent automated test runner configured in this package. Feature integration checks should use temporary MongoDB records and Stripe test-mode credentials. Never test checkout with live Stripe credentials. Gemini behavior can be tested with a mocked SDK response; a configured Gemini API key is required to verify a live provider response.

## Deployment

1. Use MongoDB Atlas with TLS, a least-privilege database user, and an IP/network allowlist for the application.
2. Set `NODE_ENV=production`, `PORT`, `MONGODB_URI`, `DB_NAME`, `CLIENT_URL`, `BETTER_AUTH_URL`, and a strong `BETTER_AUTH_SECRET`.
3. Configure CORS `CLIENT_URL` to the exact frontend origin.
4. Configure Stripe production credentials and the deployed webhook URL in Stripe Dashboard. Verify webhook delivery/signatures before enabling payments.
5. Configure `GEMINI_API_KEY` and a supported model on the server only.
6. Run `npm ci`, `npm run build`, then `npm start`.
7. Use `/health` for service/database readiness monitoring.

Do not expose secret variables to browser builds, logs, API responses, or source control. The server handles `SIGINT` and `SIGTERM` for graceful shutdown.
