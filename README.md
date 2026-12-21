# BOSS_BUNDLE — Data Bundle & Agent Storefront Platform

**BOSS_BUNDLE** is a full-stack data bundle vending and reseller storefront web application built with **React, TypeScript, Tailwind CSS, Express, and built-in Node.js SQLite (`node:sqlite`)**.

It supports three isolated roles (**Non-Agent**, **Agent**, and **Super Admin**), automatic agent storefront creation with custom package pricing, **Paystack / Flutterwave / Manual MoMo / Custom Payment APIs**, and a configurable **External Data Bundle Supplier API Hub** for connecting any third-party telecom reseller API.

---

## 1. Portal Links & Default Access

| Portal | URL Path | Purpose |
| :--- | :--- | :--- |
| **Welcome & Non-Agent Login** | `/` | Full-screen intro slideshow (`WELCOME TO BOSS_BUNDLE` + `JOIN NOW`), Sign In, and Non-Agent account creation |
| **Agent Registration & Portal** | `/agent` | Direct **Register as Agent** sign-up and reseller dashboard |
| **Super Admin Control Center** | `/admin` | Platform owner dashboard (monetization, users, agent store approvals, pricing, payments, and API hub) |
| **Agent Customer Storefronts** | `/store/<slug>` or `/buy/<buy_code>` | Public storefront links shared by Agents for customers to buy bundles |

### Default Super Admin Credentials
- **Email / Username:** `boss@bossbundle.com` (or `bossadmin`)
- **Password:** `BossAdmin@2026`

> **Security Note:** Sign in at `/admin` and change your Super Admin password immediately before taking live traffic. Set a private `BOSS_BUNDLE_SECRET` environment variable in production.

---

## 2. Account Roles & Permissions

1. **Non-Agent (`role: 'user'`)**
   - Can browse packages (`AT - iShare`, `TELECEL`, `MTN`, `AT - BigTime`), buy single/cart/bulk bundles, submit MTN AFA registrations, fund wallet, view their own orders & transactions, and submit support tickets.
   - Cannot create a bundle storefront until upgraded to **Agent** and granted **Store Access** by Super Admin.
   - New accounts start with **0 orders**, **0 transactions**, and **GHS 0.00** balance.

2. **Agent (`role: 'agent'`)**
   - Purchases at discounted **Agent Base Prices**.
   - Once **Store Access** is granted by Super Admin (or auto-enabled in Admin settings), clicking **My Store** automatically creates their store and pre-populates all **48 packages** with default retail prices.
   - Can customize store branding (name, description, custom domain, theme color, WhatsApp links, logo, shop announcement), fix selling prices per package, recruit sub-agents, and request reward withdrawals.

3. **Super Admin (`role: 'super_admin'`)**
   - Routed exclusively to `/admin` (Super Admin accounts manage & monetize the platform and do not buy data bundles).
   - Tracks **Total Monetization**, **Net Bundle Profit**, **Supplier Cost**, **Agent Commissions**, **AFA Revenue**, and **Withdrawal Fees**.
   - Controls all Agent upgrades, **Store Access** locks/unlocks, **Pause / Approve / Disable** on agent stores, package pricing & margins, manual MoMo confirmations, withdrawals, and external API integrations.

---

## 3. Connecting Payment Platforms (`/admin` → Payment & API Hub)

### Paystack & Hubtel (Automatic Ghana Mobile Money & Card)
1. Open `/admin` → **Payment & API Hub** → **Paystack (Ghana MoMo & Card)** or **Hubtel (Ghana Mobile Money)**.
2. Leave keys blank to run in **Sandbox Mode** (for instant test checkouts), or paste your live credentials:
   - **Paystack:** **Public Key (`pk_live_...`)**, **Secret Key (`sk_live_...`)**, and **Webhook Secret**. Supports Paystack Checkout (`mobile_money` + `card`) and direct Ghana MoMo prompt.
   - **Hubtel:** **Client ID**, **Client Secret**, **Merchant Account Number**, and optional **Webhook Secret**.
3. Configure your **Admin MoMo Network**, **Admin MoMo Number**, and **Admin MoMo Account Name** under **Monetization & Store Governance Rules** (no numbers are hardcoded).
4. Set your Webhook URLs:
   - Paystack: `https://your-domain.com/api/payments/paystack/webhook`
   - Hubtel: `https://your-domain.com/api/payments/hubtel/webhook`
5. Once a payment webhook is verified, **BOSS_BUNDLE** automatically creates the order and dispatches it to your active Supplier API.

---

## 4. Connecting External Data Bundle Supplier APIs (Avoiding `404` Errors)

In `/admin` → **Payment & API Hub** → **External Data Bundle Supplier APIs**:

1. **Base URL:** Enter your provider's API base URL (e.g., `https://api.vendor.com/api/v1`) without trailing slashes.
2. **Order Endpoint Path:** Enter the purchase endpoint from your vendor's docs (e.g., `/orders` or `/data/buy`).
3. **Test Path (GET):** Many REST APIs return **`HTTP 404`** when you send `GET` to a bare Base URL (because `/api/v1` alone has no `GET` handler). Enter a real `GET` endpoint from your vendor's docs—such as `/packages`, `/bundles`, `/wallet/balance`, or `/health`—so **Save & Test Endpoint** verifies both reachability and authentication.
4. **Auth Type:** Choose the exact header format your vendor requires:
   - **Bearer Token** (`Authorization: Bearer <api_key>`)
   - **X-API-Key Header** (`X-API-Key: <api_key>`)
   - **Basic Auth** (`Authorization: Basic base64(api_key:api_secret)`)
   - **Custom Header** (specify custom header name + key)
5. **JSON Payload Template:** Customize the body fields to match your vendor's docs using these placeholders:
   - `{{network}}` — Full network name (`MTN`, `TELECEL`, `AT - iShare`, `AT - BigTime`)
   - `{{network_code}}` — Mapped network code from `network_map_json` (`mtn`, `telecel`, `ishare`, `bigtime`)
   - `{{volume_gb}}` — Bundle size in GB (e.g. `5`)
   - `{{volume_mb}}` — Bundle size in MB (e.g. `5000`)
   - `{{package_label}}` — Label (e.g. `5GB`)
   - `{{phone}}` — Beneficiary phone number
   - `{{reference}}` — Unique BOSS_BUNDLE order reference
6. Switch **Fulfillment Mode** under **Monetization & Store Governance Rules** to **`Connected Supplier API (Live Auto-Fulfill)`** and click **Save Platform Rules**.

---

## 5. Agent Programmatic API (`/api/v1`)

Agents with **API Access** enabled by Super Admin can generate an `X-API-Key` (`bb_live_...`) inside **Profile → API Keys**.

### List Available Packages
```http
GET /api/v1/packages
X-API-Key: bb_live_your_key_here
```

### Purchase a Bundle
```http
POST /api/v1/orders
X-API-Key: bb_live_your_key_here
Content-Type: application/json

{
  "packageId": 22,
  "beneficiaryPhone": "0590000000"
}
```

---

## 6. Local Development & Render Deployment

### Requirements
- **Node.js 24+** (uses built-in `node:sqlite`)

### Run Locally
```bash
npm install
npm run build
npm start
```
The app runs at `http://localhost:5000`.

### Deploy on Render.com
This repo includes `render.yaml` (`Build Command: npm install && npm run build`, `Start Command: npm start`, `NODE_VERSION: 24`).
Connect your GitHub repository in Render (`Blueprint` or `Web Service`) and deploy.

> **Persistence Note:** Render's Free Web Service uses ephemeral local disk storage, meaning `boss_bundle.db` resets when the container restarts or sleeps. For permanent production storage on Render, attach a persistent disk (paid plan) or connect `server/db.js` to an external database (e.g., PostgreSQL or Turso).
