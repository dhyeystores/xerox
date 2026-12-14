# Print Shop (Xerox) File Upload System

A 3-component print shop system:
1. **`web/`** — Static customer web page (HTML/CSS/JS, no framework, mobile-first).
2. **`backend/`** — Python FastAPI backend (Vercel serverless + MongoDB Atlas).
3. **`desktop/`** — Windows Electron app for the shop owner (long-poll, auto-download, SumatraPDF silent printing).
4. **`upload-proxy-worker/`** — Standalone Cloudflare Worker proxy that verifies `X-Upload-Ticket` and forwards uploads to `https://media-hosting.dhyeyp254.workers.dev/api/upload` with `X-API-Key` kept secret.

---

## Setup & Local Development

### 1. MongoDB Atlas
Create a free M0 cluster on MongoDB Atlas and copy your `MONGODB_URI`.

### 2. Upload Proxy Worker (`upload-proxy-worker/`)
Because `media-hosting.dhyeyp254.workers.dev` deletes files only under the same `X-API-Key`, this tiny proxy keeps `MEDIA_API_KEY` out of the browser while letting customers upload directly without files passing through Vercel:
```powershell
cd upload-proxy-worker
npx wrangler secret put MEDIA_API_KEY
npx wrangler secret put UPLOAD_TICKET_SECRET
npx wrangler deploy
```
Set `ALLOWED_ORIGIN` in `wrangler.jsonc` to your static web origin in production.

### 3. Backend (`backend/`)
```powershell
cd backend
cp .env.example .env
# Fill in MONGODB_URI, MEDIA_API_KEY, UPLOAD_TICKET_SECRET, MEDIA_UPLOAD_PROXY_URL
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python scripts/seed_shop.py --shop-id demo-shop --name "Campus Xerox"
uvicorn api.index:app --reload --port 8000
```
Deploy to Vercel from `backend/` (`vercel --prod`) and set the same env vars in the Vercel dashboard.

### 3b. Hourly Cleanup Cron (`cron-jobs.org`)
Vercel Hobby allows only daily crons, so schedule an hourly `GET` job on [cron-jobs.org](https://cron-jobs.org):
- **URL:** `https://<your-vercel-backend>.vercel.app/api/cron/cleanup`
- **Auth:** Either header `Authorization: Bearer <CRON_SECRET>` or query param `?key=<CRON_SECRET>`
- **Schedule:** Every 1 hour (`0 * * * *`)

### 4. Static Customer Web (`web/`)
Serve `web/` with any static server locally (or deploy to Vercel / Cloudflare Pages):
```powershell
cd web
python -m http.server 3000
```
Open `http://localhost:3000/?shop=demo-shop`.
> To point `web/` at a deployed backend URL, update `API_BASE` in `web/js/config.js` (or set `localStorage.PRINTSHOP_API_BASE` in DevTools).

### 5. Desktop App (`desktop/`)
Place `SumatraPDF.exe` in `desktop/bin/SumatraPDF.exe` (or set its path in Settings).
```powershell
cd desktop
npm install
npm start
```
Enter your Backend URL, Shop ID (`demo-shop`), and the 6-character pairing code printed by `seed_shop.py`.

To build a Windows installer:
```powershell
npm run build
```

### 6. Optional Phase 3 Modules
- **WebSocket Relay (`relay/`):**
  ```powershell
  cd relay
  pip install -r requirements.txt
  uvicorn server:app --host 0.0.0.0 --port 8765
  ```
  Set `REALTIME_RELAY_URL=http://your-relay-host:8765` and `REALTIME_RELAY_SECRET` on the backend, then switch **Realtime Transport** to `WebSocket Relay (v2)` in the desktop app Settings.
- **Razorpay:** Set `RAZORPAY_ENABLED=true`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in backend env vars, and point Razorpay webhooks to `POST /api/payments/razorpay/webhook`.
- **Multi-shop Onboarding:** `POST /api/admin/shops` with `X-Admin-Secret: <ADMIN_SECRET>` creates/updates a shop and returns a pairing code.
- **SFTP Gateway (`sftp-gateway/`):**
  ```powershell
  cd sftp-gateway
  pip install -r requirements.txt
  python gateway.py
  ```

---

## Assumptions
- `POLL_HOLD_SECONDS` defaults to `25` (lower to `8` if your Vercel plan has a strict 10s serverless timeout).
- Customer `web/` loads `pdf.js`, `fflate`, and `qrcodejs` from jsDelivr CDN with zero build step.
