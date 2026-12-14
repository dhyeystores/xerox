# PROMPT FOR ANTIGRAVITY: Print Shop (Xerox) File Upload System

You are building a complete, working **print shop system**. Customers upload documents from their phone, set print options, pay, and get a token. The shop owner's Windows desktop app receives the job instantly and prints it with the right settings.

**Before writing code:** produce a short implementation plan, list your assumptions, then build phase by phase (see "Build Order"). Ask me only about things marked **[ASK]**. Everything else, make a sensible decision and note it in the README.

---

## 1. The Three Components

- **Customer Web Page (static):** plain HTML/CSS/JS, no framework, no login. Opened by scanning a QR code at the shop (`/?shop=<shop_id>`).
- **Backend (Python, Vercel serverless):** jobs, pricing, payments, auth, realtime relay.
- **Shop Desktop App (Electron, Windows):** receives jobs live, downloads files, shows the queue, prints through SumatraPDF or the local Office/LibreOffice install.

Files are stored on my existing media host **media.dhyey.cc** (Cloudflare Worker + D1 + Telegram storage + R2). Do not use S3/R2 directly.

---

## 2. Hard Rules

- **Never convert or modify customer files.** Store the original bytes exactly as uploaded. No PDF conversion anywhere in the cloud pipeline.
- **Never expose secrets in the static page.** The media API key, Razorpay secret, and DB credentials live only in backend env vars.
- **Files must be deleted automatically** after the job is collected (or expires). Customers upload Aadhaar cards, resumes, and forms, so privacy matters.
- **Media links must be unguessable:** ticketed uploads get 24+ character random slugs from the Worker patch. Never use sequential or short names.
- Keep the code simple and readable. I am a student developer and will maintain it.

---

## 3. Platform Constraints You MUST Design Around

These are known limits. Handle them as described.

- **Vercel serverless cannot hold WebSocket connections.**
  - Build a `RealtimeTransport` abstraction in the desktop app.
  - **v1 transport:** HTTP long-polling (`GET /api/desktop/poll?since=<event_id>`, 25s hold, then return), which works on Vercel.
  - **v2 transport (WebSocket):** write the client with auto-reconnect and heartbeat, and a small standalone relay server (Python `websockets` or Node) that I can host elsewhere. The backend publishes events to it. Make switching a single config flag.
- **Customer files NEVER pass through Vercel.** Vercel handles only small JSON requests (job creation, status, polling).
  - The customer's browser uploads **directly** to the media host's `/api/upload` endpoint (section 4).
  - The backend only receives the resulting file URLs when the job is created.
- **The media host has a 20 MB per-file limit for now (may be raised later).**
  - Put the limit in one config value (`MAX_FILE_MB=20`) used by the page, the backend validation, and the Worker patch.
  - If a file is too big, show: "File is over 20 MB. Please compress or split it, or share it with the shop directly."
- **Vercel has no persistent storage.** Use **MongoDB Atlas (free tier)** for jobs, shops, and events. Read the connection string from `MONGODB_URI`.
- **SumatraPDF can only print PDFs and images.** It cannot print DOCX/PPTX/XLSX. See the printing rules in section 7.

---

## 4. Media Host API (real, use exactly this)

Base: `https://media-hosting.dhyeyp254.workers.dev`

**Upload**
- `POST /api/upload`, `multipart/form-data`, field `file`. Optional header `X-API-Key` if the server has a key configured. Also accepts JSON `{"url": "..."}` to fetch and host a remote file (do not use this).
- Response (200):
```json
{ "success": true,
  "url": "https://media-hosting.dhyeyp254.workers.dev/1794849181001_81n59t.bat",
  "filename": "my_script.bat", "size": 1024, "size_formatted": "1.00 KB",
  "mime_type": "application/x-bat", "uploaded_at": "2026-11-16T17:40:00.000Z" }
```

**Delete**
- `POST` or `DELETE /api/delete`, JSON body `{"url": "..."}` or `{"urls": ["...", "..."]}` (batch).
- Auth: `X-API-Key`, `Authorization: Bearer`, `?key=`, or a matching `delete_token`. A key can only delete files uploaded under that same key. Removes from cloud storage and edge cache.

**Wrap it in one module each** (`media_client.py` for the backend, `mediaClient.js` for the browser and desktop). Config via env: `MEDIA_BASE`, `MEDIA_API_KEY` (backend only).

### The API key problem (important)
- Delete uses the same key as upload, and a key can delete **all** files uploaded under it. So the key must **never** be put in the static page or desktop app.
- Solution: a small **Worker patch** (write it as `media-worker-patch.md` with exact code; **[ASK]** me for my Worker code if you need it):
  - Backend endpoint `POST /api/upload-ticket` returns a short-lived signed ticket: `base64url(payload).HMAC_SHA256(secret)`, payload = `{shop_id, exp (about 10 min), max_size, jti}`.
  - The browser uploads with header `X-Upload-Ticket: <ticket>` (instead of `X-API-Key`).
  - The Worker verifies the signature, expiry, and size, then accepts the upload and records it as owned by the **server's API key**, so the backend can delete it later with that key.
  - The Worker allows CORS only for my static site's origin (OPTIONS preflight included).
  - The Worker generates **24+ character random slugs** for ticketed uploads (the current `timestamp_6chars` format is too guessable for sensitive documents).
  - The Worker rejects executable and script extensions (`.bat, .exe, .cmd, .ps1, .js, .vbs, .msi, .scr, .jar, .com`) on ticketed uploads. It allows only the allowlist in section 10.
  - Basic rate limit per IP and per ticket.
- Browser upload uses `XMLHttpRequest` (not `fetch`) so real upload progress events are available.

---

## 5. Data Model (MongoDB)

**shops**
- `shop_id, name, owner_phone, device_key_hash, rates{bw_single, bw_double, color_single, color_double, a3_multiplier, binding, stapling}, is_open, upi_id, created_at`

**jobs**
- `job_id, shop_id, token_number (resets daily, shown as #42), customer_name, customer_phone`
- `files[]: {file_id, original_name, ext, mime, size, media_slug, media_url, pages_known (bool), page_count, page_count_source (exact | metadata | manual), options{copies, color, sides, paper, page_range, pages_per_sheet, binding, stapling}, line_price}`
- `notes, total_price, price_is_estimate (bool), payment{mode (upi | razorpay | counter), status (pending | paid | failed), txn_ref}`
- `status (uploaded | queued | printing | ready | collected | failed | rejected | expired), reject_reason`
- `created_at, updated_at, expires_at, collected_at`

**events** (for the realtime relay)
- `event_id (monotonic), shop_id, type (new_job | job_updated | job_cancelled), job_id, ts`

---

## 6. Customer Flow (static web page)

- **Landing:** opened via the shop QR code and shows the shop name and an Open/Closed badge. If closed, block uploads with a friendly message.
- **Step 1, Upload:**
  - Drag and drop or tap to select multiple files (PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, JPG, PNG).
  - Show per-file progress bars; uploads go directly to the media host (section 3).
  - Reject unsupported types and oversized files immediately.
- **Step 2, Options (per file):** copies, B/W or colour, single or double sided, paper size (A4/A3/Legal), page range, pages per sheet, binding, stapling. Add an "Apply to all files" button.
- **Page counting without conversion:**
  - PDF: count pages in the browser with pdf.js, **exact**. The backend never sees file bytes, so the desktop app re-counts after download and flags any mismatch.
  - Images: 1 page each, **exact**.
  - DOCX/PPTX/XLSX: read page or slide count from the file's internal metadata (`docProps/app.xml`: `<Pages>`, `<Slides>`), **metadata** (may be inaccurate). If missing, let the customer enter the page count, **manual**.
  - If any file is not "exact", mark the job `price_is_estimate = true` and show "Final price confirmed by the shop".
- **Step 3, Price:** live price breakdown per file and total, using the shop's rate card.
- **Step 4, Details and Pay:** name, phone, optional note. Payment choices: **Pay by UPI**, **Pay at counter**, or **Razorpay** (if enabled for the shop).
- **Step 5, Done:** big **token number**, a QR code of the job id, and a status page (`/status?job=<id>`) that auto-refreshes: Received → Printing → Ready.
- Mobile-first design, large buttons, fast, works on slow 4G.

---

## 7. Shop Desktop App (Electron, Windows)

**Login and setup**
- First run: enter shop ID plus an owner-generated pairing code. The backend returns a **device key**, stored with Electron `safeStorage`. All later API calls use it.
- Settings: choose the default printer, SumatraPDF path (bundle it), download folder, notification sound, and rate card editor.

**Live queue (main screen)**
- New job appears instantly with a sound and notification.
- Each card shows: token, customer name/phone, files, page count (flag "estimated" counts), options, price, payment status, and time waiting.
- Actions: **Print**, **Open file**, **Edit options or price**, **Mark paid**, **Reject (with reason)**, **Mark ready**, **Mark collected**.

**Download**
- On `new_job`, auto-download every file to `<downloads>/<token>/<original_name>`, with a progress indicator and retry. Verify the size matches.
- Keep originals untouched.

**Printing rules (by file type)**
- **PDF and images (JPG/PNG):** use SumatraPDF silently:
  - `SumatraPDF.exe -print-to "<printer>" -print-settings "<settings>" -silent "<file>"`
  - Settings string built from the options: copies as `Nx`, `duplexlong` or `simplex`, `color` or `monochrome`, `paper=A4`, page ranges like `1-3,5`, and `fit` or `noscale` as needed.
- **DOCX/PPTX/XLSX:** do not convert files. Print through the local application, in this priority order:
  - 1. Microsoft Office via COM automation (PowerShell) if installed: `Word.Application` / `PowerPoint.Application` / `Excel.Application` with `PrintOut`, applying copies, page range, and duplex.
  - 2. LibreOffice direct print: `soffice --headless --pt "<printer>" "<file>"`. This prints directly and does not create or change a converted file.
  - 3. Fallback: open the file in its default app with a "Print manually" prompt.
- Detect which method is available at startup and show it in Settings.
- Show a clear error if printing fails, with the job returning to the queue ("Printer offline" or "Out of paper").
- **Preview:** PDFs and images render in-app. Office files show a file icon plus an "Open in Word/PowerPoint/Excel" button, since previews would require conversion.

**Other**
- Offline handling: if the internet drops, show a banner. On reconnect, pull missed events using `since=<last_event_id>`.
- Daily summary: jobs done, pages printed, total collected.
- Shop Open/Closed toggle that updates the customer page.
- Auto-delete: when a job is marked collected (or expires), delete the local files and tell the backend; the backend deletes the media files.

---

## 8. Backend API (Python, Vercel)

Use FastAPI (or Flask) with serverless-compatible structure.

**Customer-facing**
- `GET /api/shop/{shop_id}`: public info, rates, open status
- `POST /api/upload-ticket`: signed short-lived upload ticket for the media Worker (rate-limited per IP and per shop)
- `POST /api/jobs`: create a job from the uploaded file URLs and options, compute prices, assign the token number, publish `new_job`. Validate every URL starts with `MEDIA_BASE`, the extension is allow-listed, and the size is within `MAX_FILE_MB`; reject otherwise
- `GET /api/jobs/{job_id}/status`: public status for the customer page
- `POST /api/payments/razorpay/order` and `POST /api/payments/razorpay/webhook`: signature-verified

**Desktop-facing (device key required)**
- `GET /api/desktop/poll?since=`: long-poll for events
- `GET /api/desktop/jobs?status=`: list jobs
- `PATCH /api/jobs/{job_id}`: update status, options, price, payment
- `POST /api/jobs/{job_id}/collected`: triggers cleanup. **The backend** calls the media `/api/delete` with the server-side key (batch `urls`); the desktop app never holds the key

**Maintenance**
- `GET /api/cron/cleanup` (Vercel Cron, hourly): expire unpaid or abandoned jobs after N hours and delete their media.

---

## 9. Payments

- **UPI (default, simplest):** generate a UPI deep link and QR (`upi://pay?pa=<shop_upi>&pn=<shop>&am=<amount>&tn=<token>`). The customer pays in their UPI app. The shop owner confirms receipt with **Mark paid** in the desktop app (no gateway fee).
- **Pay at counter:** job prints first, payment is collected at pickup.
- **Razorpay (optional module, behind a flag):** create an order, verify the webhook signature, auto-mark paid. Keep it isolated so it can be switched on later.
- Never mark a job paid based only on a client-side redirect.

---

## 10. Security and Abuse Prevention

- **Allow-list only:** `pdf, doc, docx, ppt, pptx, xls, xlsx, jpg, jpeg, png, txt`. Because uploads go straight to the media host (which accepts any format), the backend must re-validate on job creation, and the **desktop app must re-check the extension and magic bytes after download** and refuse to open or print anything else.
- **Never execute or auto-open customer files** except through the printing paths in section 7. A `.bat` or `.exe` from a customer must never run on the shop PC.
- Rate limit tickets, uploads, and job creation per IP and per phone number. Orphaned uploads (no job created) are deleted by the cron job.
- Upload tokens: short TTL (about 10 minutes), single use, scoped to upload only.
- Device keys: stored hashed on the server, revocable by the owner.
- HTTPS only, strict CORS (only my static page's domain), no secrets in the frontend.
- Sanitize filenames. Customer-provided text is escaped everywhere, including in the desktop UI.
- Auto-delete: media deleted when `collected`, or when `expires_at` passes (default 24 hours after creation, configurable).

---

## 11. Edge Cases to Handle

- Password-protected PDFs: detect and ask the customer to remove the password or upload an unlocked file.
- Corrupt files: fail with a clear message.
- File over 20 MB: blocked in the UI before upload, with a clear message.
- Customer bypasses the page and uploads a disallowed type straight to the Worker: backend rejects the job, desktop app refuses to open the file.
- Customer closes the browser mid-upload: orphan uploads are cleaned up by the cron job.
- Duplicate submissions: make job creation idempotent with a client-generated key.
- Multiple files per job with different options.
- Two customers at once: FIFO queue, token numbers never collide (atomic counter).
- Shop owner edits price after an estimate: customer status page shows the updated price.
- Printer offline, out of paper, or SumatraPDF missing: surface clear errors.
- Desktop app restarts mid-print: job returns to `queued`, no silent duplicate prints (confirm before re-printing a job that was `printing`).

---

## 12. Suggested Folder Structure

```
printshop/
├── web/                  # static customer page
├── backend/              # Python API (Vercel)
│   ├── api/
│   ├── media_client.py
│   └── vercel.json
├── desktop/              # Electron app
│   ├── main/
│   ├── renderer/
│   ├── printing/         # sumatra.js, office.js, libreoffice.js
│   └── realtime/         # longpoll.js, websocket.js
├── relay/                # optional WebSocket relay (v2)
├── media-worker-patch.md
└── README.md             # setup, env vars, deploy steps, assumptions
```

---

## 13. Build Order

1. **Phase 1 (core loop):** static page, direct upload to the media host, job creation, MongoDB, desktop app with long-poll, auto-download, SumatraPDF printing for PDFs and images, status updates.
2. **Phase 2:** Office file printing (COM, then LibreOffice, then fallback), page-count metadata and estimate flow, UPI QR and Mark paid, auto-delete and cron cleanup.
3. **Phase 3:** Razorpay module, WebSocket relay (v2 transport), daily summary, multi-shop support, and an optional **SFTP gateway** for regular or bulk clients (a small service that watches an SFTP folder, uploads each file to the media host, and creates a job with default options through the same pipeline).

**Deliverables:** working code for all three components, `README.md` with exact setup and deploy steps (Vercel, Atlas, Electron build), `.env.example` files, and the `media-worker-patch.md`.

Start by posting your implementation plan and list of assumptions. Then build Phase 1.
