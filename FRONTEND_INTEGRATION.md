# SellKoro Frontend Integration Reference

This reference reflects the backend routes currently mounted by `src/app.ts`.
The backend is an Express API; all paths below are relative to the configured
API base URL. IDs are MongoDB ObjectId hex strings unless noted otherwise.

## Base URL and request setup

Configure the backend origin in the frontend environment, rather than
hard-coding it:

```env
VITE_API_BASE_URL=http://localhost:8000
```

For another frontend toolchain, use its equivalent public environment variable.
In production, use the deployed HTTPS API origin. Do not put backend secrets
(MongoDB, Better Auth, Stripe, or Gemini credentials) in frontend variables.

```ts
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(new URL(path, API_BASE_URL), {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => undefined);
  if (!response.ok) throw { status: response.status, body };
  return body;
}
```

Set `CLIENT_URL` on the backend to the exact frontend **origin**. CORS allows
that origin and credentials. Use `credentials: "include"` for Better Auth
cookie/session endpoints. Bearer authentication is required for application
routes marked protected below:

```ts
const token = /* obtain from POST /api/auth/token while signed in */;
await api("/orders/my-orders", {
  headers: { Authorization: `Bearer ${token}` },
});
```

The Better Auth session cookie is HTTP-only and cannot be read from frontend
JavaScript. The cookie authenticates Better Auth endpoints; application API
guards expect `Authorization: Bearer <JWT>`. JWT expiry is 15 minutes; obtain a
fresh token through Better Auth when necessary. Sign-out clears the auth
session, but clients should also discard any cached JWT.

## Authentication and permissions

Better Auth routes are mounted at `/api/auth/*`. Common routes:

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/sign-up/email` | Create an email/password account |
| POST | `/api/auth/sign-in/email` | Sign in; establishes Better Auth session cookie |
| GET | `/api/auth/get-session` | Read current session |
| POST | `/api/auth/sign-out` | End current session |
| GET | `/api/auth/token` | Obtain a JWT while signed in |
| GET | `/api/auth/jwks` | Public signing keys, used by API JWT verification |
| GET | `/api/auth/ok` | Better Auth status endpoint |

Example registration:

```json
{
  "name": "Alex Buyer",
  "email": "alex@example.com",
  "password": "use-a-strong-password"
}
```

Do not send a role during sign-up. Public registration defaults to `user` and
rejects client-supplied role fields.

| Role | Permissions |
|---|---|
| `user` | Public browsing, own buyer orders/payments/reviews, AI chat, and seller application |
| `seller` with `sellerStatus: "approved"` | Seller listing creation, own seller orders, and seller-scoped analytics; retains buyer features |
| `admin` | Moderation, admin analytics and admin order/application/category/review operations |

An application does not grant seller access until an admin approves it.
Unauthenticated requests to protected endpoints return 401; insufficient role
or ownership returns 403 or, for some owner-scoped lookups, 404.

## Response and error conventions

Many newer endpoints return:

```json
{ "success": true, "data": {} }
```

Validation and operational errors commonly return:

```json
{ "success": false, "message": "A human-readable explanation" }
```

The API also has legacy auth and seller-application handlers whose successful
responses use Better Auth's native body or named keys such as `application`,
and whose errors may contain only `message`. Product detail returns the product
document directly. Stripe webhook responses are `{ "received": true }` or
`{ "received": false }`; invalid webhook requests may be plain text. Always
check HTTP status and handle both JSON and non-JSON bodies.

Paginated APIs return `pagination` with `page`, `limit`, `totalItems`, and
`totalPages`. Pages start at 1. Refer to each route group for defaults and
limits.

## Seller applications

| Method and path | Access | Notes |
|---|---|---|
| `POST /seller-applications` | User | Submit application |
| `GET /seller-applications/me` | User/applicant | Latest own application |
| `GET /admin/seller-applications` | Admin | Pending applications |
| `GET /admin/seller-applications/:id` | Admin | Includes decrypted identity document; highly sensitive |
| `PATCH /admin/seller-applications/:id/approve` | Admin | Approve applicant |
| `PATCH /admin/seller-applications/:id/reject` | Admin | Optional `{ "reason": "..." }` |

Example submit body:

```json
{
  "businessName": "Alex's Shop",
  "businessDescription": "A small shop selling carefully described pre-owned items.",
  "identityDocument": { "type": "passport", "number": "example-document-number" }
}
```

Successful submission responds with `{ "application": { "id", "status", ... } }`.
Never log or expose identity-document values in frontend telemetry.

## Categories

| Method and path | Access |
|---|---|
| `GET /categories` | Public; active categories |
| `GET /categories/:id` | Public; active category by ObjectId |
| `GET /admin/categories` | Admin |
| `POST /admin/categories` | Admin |
| `PATCH /admin/categories/:id` | Admin |
| `PATCH /admin/categories/:id/status` | Admin |
| `DELETE /admin/categories/:id` | Admin |

Create example: `{ "name": "Cameras", "description": "Photo equipment" }`.
The slug may be omitted and generated from the name. Status example:
`{ "isActive": false }`. Deleting a category referenced by listings returns 409.

## Products and moderation

| Method and path | Access |
|---|---|
| `GET /products` | Public approved listings |
| `GET /products/featured` | Public approved featured listings |
| `GET /products/search?search=camera` | Public approved listings; `search` or `q` required |
| `GET /products/:id` | Public approved listing |
| `GET /products/seller/mine?status=pending&page=1&limit=12` | Approved seller; own listings only |
| `POST /products` | Approved seller or admin; creates pending listing |
| `PUT /products/:id` | Owning approved seller or admin; seller changes return to pending moderation |
| `DELETE /products/:id` | Owning approved seller or admin; blocked for listings with non-cancelled order history |
| `GET /admin/products` | Admin; optional `status=pending|approved|rejected`, `page`, `limit` |
| `GET /admin/products/:id` | Admin |
| `PATCH /admin/products/:id/approve` | Admin |
| `PATCH /admin/products/:id/reject` | Admin; requires `{ "reason": "..." }` |

Public listing query parameters: `search`/`q`, `category`, `minPrice`,
`maxPrice`, `condition`, `location`, `sortBy`, `order`, `page`, `limit`.
`sortBy` accepts `price`, `createdAt`, `title`, `condition`, or `location`;
`order` accepts `asc` or `desc`; default page is 1 and limit is 12 (maximum
100). Pending/rejected listings are not returned in public search or detail.
Seller management responses contain listing and moderation fields only, never
seller identity, private documents, or internal secrets.

Example listing create body:

```json
{
  "title": "Used mirrorless camera",
  "description": "Good condition; includes the pictured lens.",
  "price": 350,
  "condition": "used",
  "category": "cameras",
  "location": "Auckland",
  "quantity": 1,
  "image": "https://example.com/camera.jpg"
}
```

Do not send server-managed fields such as `sellerId`, moderation status,
featured flags, or inventory-active flags. Create responds 201 with a success
message and `insertedId`; new listings require admin approval before appearing
publicly or being orderable.

## Orders

| Method and path | Access |
|---|---|
| `POST /orders` | Authenticated buyer |
| `GET /orders/my-orders?page=1&limit=25` | Authenticated buyer; max limit 100 |
| `GET /orders/:id` | Owning buyer |
| `PATCH /orders/:id/cancel` | Owning buyer; only eligible unpaid orders |
| `GET /seller/orders?page=1&limit=25` | Approved seller; own orders |
| `PATCH /seller/orders/:id/status` | Owning approved seller |
| `GET /admin/orders?page=1&limit=25` | Admin |
| `GET /admin/orders/:id` | Admin |

Create body:

```json
{
  "listingId": "64b000000000000000000001",
  "quantity": 1,
  "shippingAddress": {
    "fullName": "Alex Buyer",
    "phone": "+1 555 0100",
    "line1": "10 Example Street",
    "city": "Auckland",
    "postalCode": "1010",
    "country": "NZ"
  }
}
```

The API calculates prices, rejects own-listing purchases, and atomically
reserves available quantity for a pending order. It only accepts approved
listings. Initial response is 201 with `data` containing `id`, `listingId`,
`quantity`, `unitPrice`, `totalPrice`, `status: "pending"`, and
`paymentStatus: "unpaid"`. Seller status transitions are
`pending → confirmed → processing → shipped → delivered`.

## Stripe payments

| Method and path | Access |
|---|---|
| `POST /payments/create-checkout-session` | Owning buyer |
| `GET /payments/my-payments?page=1&limit=25` | Authenticated buyer |
| `GET /payments/:id` | Owning buyer |
| `POST /payments/webhook` | Stripe signature; not a frontend call |

Request a checkout session with:

```json
{ "orderId": "64b000000000000000000002" }
```

The 201 response includes:

```json
{
  "success": true,
  "data": {
    "paymentId": "64b000000000000000000003",
    "orderId": "64b000000000000000000002",
    "checkoutUrl": "https://checkout.stripe.com/...",
    "sessionId": "cs_test_...",
    "amount": 35000,
    "currency": "usd",
    "status": "pending"
  }
}
```

`amount` is in the configured currency's minor unit (for example, USD cents).
Redirect the browser to the returned `checkoutUrl`; do not construct a Stripe
URL yourself. On Stripe return, display a processing/confirmation state and
refresh `GET /orders/:id` or `GET /payments/:id`. The frontend redirect query
is **not** proof of payment. Only a verified Stripe webhook changes persisted
payment/order status. Configured redirect URLs are
`{CLIENT_URL}/checkout/success?orderId=:orderId&session_id={CHECKOUT_SESSION_ID}`
and `{CLIENT_URL}/checkout/cancel?orderId=:orderId`. Do not trust the query
string as payment state.

Stripe event delivery is verified with the raw request body and
`STRIPE_WEBHOOK_SECRET`. Supported reconciliation events are Checkout session
completed, async success/failure, and expiration. A failed/expired order
currently needs a new order to retry payment.

No persistent product image provider is configured in this project. Listing
image URLs are accepted, but multipart image uploads are not available.

## Reviews

| Method and path | Access |
|---|---|
| `POST /reviews` | Buyer with own delivered **and paid** order |
| `GET /reviews/product/:productId?page=1&limit=20` | Public |
| `GET /reviews/my-reviews?page=1&limit=20` | Authenticated buyer |
| `PATCH /reviews/:id` | Owning buyer |
| `DELETE /reviews/:id` | Owning buyer |
| `GET /admin/reviews?status=pending&page=1&limit=20` | Admin |
| `PATCH /admin/reviews/:id/status` | Admin |

Create body: `{ "orderId": "...", "rating": 5, "text": "Great item." }`.
Rating is integer 1–5 and text length is 3–2000 characters. One review is
allowed per order. New reviews are pending. Moderation body:
`{ "status": "approved" }`, `"rejected"`, or `"hidden"`. Only approved reviews
are public and included in returned `rating: { "count", "average" }`.

## Analytics

| Method and path | Access |
|---|---|
| `GET /admin/analytics/overview` | Admin |
| `GET /admin/analytics/sales` | Admin |
| `GET /admin/analytics/users` | Admin |
| `GET /admin/analytics/products` | Admin |
| `GET /seller/analytics/overview` | Approved seller; own records |
| `GET /seller/analytics/sales` | Approved seller; own paid-order revenue |
| `GET /seller/analytics/products` | Approved seller; own listings |

Optional query parameters: `from`, `to`; for sales and user analytics,
`interval=day|week|month` (default `day`). Dates accept ISO datetimes or
`YYYY-MM-DD`; a date-only `to` includes that full UTC day. Example:
`GET /seller/analytics/sales?from=2026-01-01&to=2026-01-31&interval=week`.

Revenue is aggregated from paid, non-cancelled orders. Seller identity is
derived from the signed JWT, not from client-supplied seller IDs. Admin
overview includes marketplace totals, order statuses, revenue, top products,
category distribution, and recent activity; seller responses are scoped to
that seller.

## Gemini shopping assistant

| Method and path | Access |
|---|---|
| `POST /ai/chat` | Authenticated user |

Request:

```json
{ "message": "Help me find a used camera for travel" }
```

Response:

```json
{
  "success": true,
  "data": {
    "message": "Here are a few listings that may fit...",
    "recommendations": [
      {
        "id": "64b000000000000000000001",
        "title": "Used mirrorless camera",
        "description": "Good condition.",
        "price": 350,
        "condition": "used",
        "location": "Auckland",
        "category": "cameras",
        "image": "https://example.com/camera.jpg",
        "quantity": 1
      }
    ]
  }
}
```

Input length is 1–2000 characters. The endpoint applies a process-local
limit of 10 requests/user/minute (not shared across multiple server instances).
It uses the public listing query, which filters to approved, available
inventory, and removes explicitly inactive listings. Gemini response quality
and live-provider availability depend on server-side `GEMINI_API_KEY` and
provider configuration. A live Gemini response has not been verified in this
audit.

## Health and operational configuration

| Method and path | Access |
|---|---|
| `GET /health` | Public; MongoDB ping readiness |

`200` example: `{ "success": true, "data": { "status": "ok", "database": "connected" } }`.
Database ping failure returns 503 and an unavailable status.

Backend environment variables in use:

- Required core: `MONGODB_URI`, `BETTER_AUTH_URL`, `CLIENT_URL`,
  `BETTER_AUTH_SECRET`.
- Optional core: `DB_NAME` (default `sellkoro`), `PORT` (default `8000`),
  `NODE_ENV`.
- Optional OAuth pair: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (must be
  supplied together).
- Stripe: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `STRIPE_CURRENCY` (default `usd`).
- Gemini: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`),
  `GEMINI_REQUEST_TIMEOUT_MS` (default 15000; range 250–60000).

Production mode enables secure auth cookies. Use HTTPS for the frontend and
API, configure `CLIENT_URL` as the exact browser origin, and keep all server
credentials out of frontend builds. The process connects to MongoDB before
listening and handles SIGINT/SIGTERM for graceful shutdown.

## Audit status and known gaps

- The TypeScript production build and `npm start`/health startup check passed
  in this audit.
- No persistent automated test script or test files are configured in this
  package. Prior feature-specific integration checks covered auth routes and
  guards, review moderation/rating behavior, analytics scoping/revenue, and
  Stripe test-mode webhook reconciliation. Those checks are not a repeatable
  repository test suite.
- The prior auth persistence check found the user but did not find account and
  session records because its direct MongoDB lookup used a string `userId`.
  Better Auth's Mongo adapter stores references as ObjectIds; session and JWT
  API checks passed. Direct account/session storage verification should be
  repeated with ObjectId-aware queries if that persistence assertion is
  required.
- Live Gemini provider behavior has not been verified; the provider key was
  unavailable for this audit.
- There is no automated browser/frontend contract test yet.
