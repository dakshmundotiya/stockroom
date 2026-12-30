# Stockroom

Private, single-origin inventory management and Point-of-Sale (POS) web application built for a boutique retail gift and home décor shop.

---

## Features

- **Authentication & Security:** Owner-only JWT login over HTTP-only cookies (no public signup), login rate limiting, production fail-fast secret enforcement, HTTP security headers, and safe error redaction.
- **Dashboard & Analytics:** Live inventory valuation (cost value, estimated selling value, potential gross margin), sales & purchasing overview, profit & expenses summary, low-stock highlights, and recent notifications.
- **Product Catalog & Media:** Full CRUD, category management, sparse unique SKUs, optional Cloudinary image uploads (server-side memory stream with rollback cleanup), product archiving/restoration, and below-cost pricing warnings.
- **Barcodes & QR Codes:** In-store 200-series EAN-13 (GS1 Modulo-10) and Code 128 generation, scanner lookup (`/api/products/lookup/:code`), optional QR labels, and dedicated `/labels` print sheets.
- **Stock Adjustments & Immutable Ledger:** Atomic `ADD`, `REMOVE`, and `SET` adjustments with non-negative stock guards and full `StockTransaction` audit history.
- **Sales & Billing (POS):** Cart checkout with atomic stock deduction, historical cost/currency/tax snapshots, customer selection or walk-in billing, idempotent checkout (`clientRequestId`), and printable invoices.
- **Suppliers, Purchases & WAC:** Purchase order management with automatic Weighted Average Cost (WAC) updates on receipt and atomic stock ledger entries.
- **Customers & History:** Customer CRUD, Indian phone normalization with duplicate warnings, and sales history analytics.
- **Expenses & Profit Tracking:** Preset and custom expense categories, immutable currency snapshots, append-only edit history, and strict separation of mixed/unclassified (`UNSPECIFIED`) currencies.
- **GST & Tax Management:** Configurable business GST settings, HSN/SAC codes, taxable/exempt/nil-rated/non-GST classifications, inclusive/exclusive pricing, and CGST/SGST/IGST invoice breakdowns.
- **Reports & CSV Exports:** Date-filtered sales, best-sellers, inventory valuation, stock movements, customers, profit & expenses, and GST reports with formula-safe UTF-8 CSV exports.
- **Notifications & Low-Stock Automation:** Persistent low-stock, out-of-stock, and restock notifications reconciled atomically after commits, backed by a race-safe periodic recovery worker and Topbar bell center.

---

## Technology Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS 3, React Router 7, Axios, Recharts, Lucide React, JsBarcode, `qrcode.react`
- **Backend:** Node.js (≥ 20), Express 5, Mongoose 9, JWT (`jsonwebtoken`), `bcryptjs`, Multer, Cloudinary SDK
- **Database:** MongoDB Atlas (replica set required for multi-document transactions)
- **Testing & Linting:** Zero-dependency unified Node test runner (`server/scripts/runTests.js`), Node built-in test runner (`node --test`), Oxlint

---

## Local Setup

### Prerequisites
- Node.js **20+** and npm
- A **MongoDB Atlas** cluster (or local MongoDB replica set)
- A **Cloudinary** account (optional for local UI work; required for product image uploads)

### 1. Install dependencies
```powershell
npm --prefix server install
npm --prefix client install
```

### 2. Configure environment variables
Copy `server/.env.example` to `server/.env` and fill in your private values (never commit `server/.env`):
```powershell
Copy-Item server\.env.example server\.env
```

### 3. Create the initial admin account (securely)
With `MONGO_URI` configured in `server/.env`, set your owner credentials **in the shell environment** (do not hardcode them in source files) and run the seed script:
```powershell
cd server
$env:ADMIN_EMAIL="owner@yourshop.com"
$env:ADMIN_PASSWORD="use-a-strong-unique-password"
$env:ADMIN_USERNAME="Shop Owner"
npm run seed:admin
Remove-Item Env:ADMIN_PASSWORD
```
The script checks for existing users and prevents duplicate accounts.

---

## Environment Variables (`server/.env` or Host Dashboard)

| Variable | Default | Required in Prod | Description |
| :--- | :--- | :---: | :--- |
| `NODE_ENV` | `development` | Yes (`production`) | Enables strict JWT checks, HSTS, redacted `/api/health`, generic 500 errors, and SPA serving. |
| `PORT` | `5000` | Auto-set by host | HTTP port Express binds to. |
| `MONGO_URI` | — | **Yes** | MongoDB Atlas connection string (`mongodb+srv://...`). Never commit or log. |
| `MONGO_DB_NAME` | `stockroom` | Optional | Fallback database name when `MONGO_URI` omits a path. |
| `MONGO_CONNECT_RETRIES` | `3` | Optional | Bounded startup connection retries with exponential backoff (0–10). |
| `JWT_SECRET` | Dev fallback (non-prod only) | **Yes** (≥ 32 chars) | Must be a random secret ≥ 32 chars; placeholders/dev fallback fail fast in production. |
| `JWT_EXPIRES_IN` | `7d` | Optional | JWT lifetime; HTTP-only cookie `maxAge` automatically matches. |
| `COOKIE_NAME` | `stockroom_token` | Optional | Name of the HTTP-only session cookie. |
| `COOKIE_SECURE` | `false` (`true` in prod) | Auto in prod | Marks cookie `Secure` over HTTPS. |
| `COOKIE_SAME_SITE` | `lax` | Optional | Cookie `SameSite` policy (`lax` works cleanly for single-origin hosting). |
| `CLIENT_URL` | `http://localhost:5173` | Optional (single-origin) | Explicit allowed CORS origin for split-origin setups. |
| `TRUST_PROXY` | `false` | Yes behind proxy (`1`) | Express proxy hop setting used for `req.ip` rate limiting. Use `1` on Render/Railway, **not** `true`. |
| `SERVE_CLIENT_DIST` | `false` (dev) / `true` (prod) | Optional | When `true`, Express serves `client/dist` with SPA fallback while keeping `/api/*` isolated. |
| `LOGIN_RATE_LIMIT_MAX` | `10` | Optional | Max failed login attempts per IP per window. |
| `LOGIN_RATE_LIMIT_WINDOW_MS` | `900000` | Optional | Login rate-limit window in milliseconds (default 15 min). |
| `NOTIFICATION_WORKER_ENABLED` | `true` | Optional | Enables the periodic notification recovery worker. Set `false` to disable. |
| `NOTIFICATION_WORKER_INTERVAL_MS` | `60000` | Optional | Worker polling interval in ms (minimum `5000`). |
| `CLOUDINARY_CLOUD_NAME` | — | For uploads | Cloudinary cloud name. |
| `CLOUDINARY_API_KEY` | — | For uploads | Cloudinary API key (backend only). |
| `CLOUDINARY_API_SECRET` | — | For uploads | Cloudinary API secret (backend only — never expose to `client/`). |

---

## Development Commands

Run backend and frontend in separate terminals:
```powershell
# Terminal 1 — Backend API (http://localhost:5000)
npm run dev:server

# Terminal 2 — Vite Frontend (http://localhost:5173, proxies /api -> :5000)
npm run dev:client
```

---

## Test, Build & Lint Commands

```powershell
# Backend offline regression suite (17+ suites, never connects to Atlas)
npm test

# List all registered backend suites
npm --prefix server run test:list

# Run one or more individual suites
npm --prefix server run test:suite -- barcodes
node server/scripts/runTests.js products hardening

# Opt-in live Atlas tests (uses isolated temporary sr_ni_*/sr_nc_* databases only)
$env:RUN_LIVE_TESTS='true'; npm run test:live

# Frontend unit tests
npm run test:client

# Frontend lint & production build
npm run lint
npm run build:client
```

---

## Deployment (Single-Origin: Render Recommended)

Stockroom uses a **single-origin architecture** in production: Express serves both `/api/*` and the built React SPA from `client/dist`, eliminating cross-origin cookie complications.

### Host Evaluation: Render vs Railway
- **Render (Recommended):** Starter tier is **$7/mo flat** (always-on, no idle spin-down, predictable billing), native `render.yaml` blueprint included in this repo, built-in `/api/health` checks, automatic HTTPS, and regional outbound CIDR blocks that can be allowlisted cleanly in Atlas. *(Note: Render Free $0/mo sleeps after 15 minutes of inactivity, causing 30–60s cold starts and pausing the in-process notification recovery worker.)*
- **Railway (Supported Alternative):** Hobby plan is **$5/mo base** (usage-metered credit; always-on compute with no idle sleep). Very smooth deployment UX, though usage-based RAM/egress billing can vary above $5/mo and outbound IPs are dynamic.

### Deploy on Render (Blueprint)
1. Push your reviewed branch to a private GitHub repository (verify `server/.env` is **not** tracked).
2. In Render Dashboard → **New** → **Blueprint**, select your repo. Render detects [render.yaml](render.yaml).
3. Enter the required secret values (`MONGO_URI`, `JWT_SECRET`, `CLOUDINARY_*`).
4. Deploy. Render builds `client/dist`, installs production backend dependencies, starts `node server/server.js`, and verifies `GET /api/health`.
5. Run initial admin seeding once via Render Shell (only if your Atlas database does not already have an owner account).

### Deploy on Railway (Alternative)
1. Create a Railway project from your GitHub repo.
2. Set **Build Command:** `npm --prefix client ci --include=dev && npm --prefix client run build && npm --prefix server ci --omit=dev`
3. Set **Start Command:** `node server/server.js`
4. Set **Healthcheck Path:** `/api/health`
5. Configure the same production env vars (`NODE_ENV=production`, `SERVE_CLIENT_DIST=true`, `TRUST_PROXY=1`, `COOKIE_SECURE=true`, `MONGO_URI`, `JWT_SECRET`, `CLOUDINARY_*`).

### MongoDB Atlas & Cloudinary Readiness
- **MongoDB Atlas:**
  - Ensure your Atlas cluster is a replica set (M0/M2/M5/M10+ all support transactions).
  - Match your Atlas region with your Render/Railway region for lower latency.
  - **Network Access:** Add your host's outbound CIDR block (recommended on Render Pro/documented region ranges) or configure a static outbound proxy (QuotaGuard/Fixie) before tightening away from temporary allowlist entries.
  - **Indexes:** Existing `stockroom` database already has Phase 21 notification indexes (`idx_products_notif_pending` and `Notification` unique indexes) migrated. For a brand-new database only, run `npm run migrate:notifications` after reviewing backups. **Never re-run migrations unnecessarily against production.**
  - **Backups:** Take an Atlas snapshot or `mongodump`/export before any future schema changes.
- **Cloudinary:**
  - Keep `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` strictly in backend env vars (never `VITE_*`).
  - Product images store only `imageUrl` and `imagePublicId` in MongoDB.

---

## Security Notes

- **JWT fail-fast:** In production, `server.js` exits immediately before binding a port if `JWT_SECRET` is missing, shorter than 32 characters, or uses a dev fallback/placeholder.
- **Cookies & Proxy:** Use `TRUST_PROXY=1` (exact hop count), never `true`, behind Render/Railway so spoofed `X-Forwarded-For` headers cannot bypass login rate limiting.
- **In-memory rate limiter:** Counters live in process memory for a single Node instance (reset on restart, not shared across replicas). Use Redis or edge limiting if scaling horizontally.
- **HSTS:** Production responses send `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Safe on `*.onrender.com` and `*.up.railway.app`; if attaching a **custom root domain**, verify every subdomain serves HTTPS before enabling `includeSubDomains`.
- **Content-Security-Policy:** Strict inline-script/style CSP is intentionally omitted so Vite bundles, Google Fonts, Recharts SVGs, and Cloudinary images render without breakage.
- **Error & Health redaction:** Production `/api/health` omits `database.host` and `database.name`. Production `500` and `JwtConfigError` responses return generic messages and redact URIs/JWTs/secrets from server logs.
- **Legacy sales:** Four historical sales created before currency snapshots remain explicitly marked `UNSPECIFIED` and are never silently backfilled or combined with INR/USD profit totals.

---

## Troubleshooting

- **Server exits immediately in production (`Startup Configuration Error`):** `JWT_SECRET` is missing, `< 32` chars, or matches a placeholder. Generate a strong secret (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
- **MongoDB `MongooseServerSelectionError` / TLS error:** Confirm the Atlas cluster is active (not paused), your outbound IP is allowlisted in Atlas Network Access, and `MONGO_URI` has no surrounding quotes or `< >` brackets.
- **API returns `503 DatabaseUnavailable` on authenticated requests:** Expected fail-closed behavior during a DB outage in production; check Atlas connectivity and backend logs.
- **Cloudinary uploads return `503 CloudinaryNotConfigured`:** Verify `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are set in the backend environment.
- **Cookie not sent after login:** Ensure the site is served over HTTPS in production (`COOKIE_SECURE=true`) on the same origin (`SERVE_CLIENT_DIST=true`).
