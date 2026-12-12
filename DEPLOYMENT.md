# MARUTHAM Public Demonstration Deployment Guide

## 1. Architecture Overview for Public Hosting

MARUTHAM supports two deployment tiers so you can publish a permanent HTTPS demonstration link immediately and optionally attach the live Node.js AI backend:

1. **Instant Permanent HTTPS Frontend (Firebase Hosting — `https://marutham-eee58.web.app`)**:
   - Serves the production `dist/` bundle over HTTPS across mobile, tablet, and desktop browsers.
   - Public visitors automatically enter **Read-Only Public Demo Mode** (`!user`) with synthetic PII-free Mandya/Cauvery sample data across My Farm, Expense Ledger, Livestock, Post-Harvest, Smart Farm Map, Crop Calendar, Soil Health sample, Crop Doctor sample, Schemes, Crop Library, Pest Library, and Weather (live Open-Meteo).
   - All mutations by unauthenticated visitors stay isolated in browser React state and never modify Firestore or backend records.
   - Zero source files, `server/`, `uploads/`, `.env*`, or admin console links are published (`firebase.json` `ignore` block + no public `/console/login` links).

2. **Optional Live Express API & Gemini AI Backend (Cloud Run / Node.js)**:
   - Routes under `/api/*` (live Gemini AI Assistant streaming, live Crop Doctor vision, live Soil Health Card OCR, Community WebSocket sync, telemetry) run on `server.ts`.
   - Unauthenticated demo visitors are strictly capped at **4 live AI requests per 15 minutes (12 per 24h)** per IP, while private CRUD routes return `HTTP 401/403` without a valid Firebase Bearer token.
   - On static-only Firebase Hosting (without `/api/*` attached), AI pages gracefully surface demo sample previews and notice banners without crashing.

---

## 2. Publish Your Permanent HTTPS Website Link (Firebase Hosting)

Run these commands from the project root on a machine logged into Firebase CLI (`npm install -g firebase-tools`):

```bash
# 1. Authenticate with the Google account that owns project marutham-eee58
firebase login

# 2. Verify active project is marutham-eee58
firebase use marutham-eee58

# 3. Install dependencies and generate production build into dist/
npm ci
npm run build

# 4. Deploy Firebase Hosting + Firestore Rules + Storage Rules
firebase deploy --only hosting,firestore:rules,storage
```

Once complete, your permanent HTTPS link is:
- **Primary URL**: `https://marutham-eee58.web.app`
- **Alternate URL**: `https://marutham-eee58.firebaseapp.com`

### Attaching the Live `/api/*` Backend (Recommended for Live AI Chat & Crop Doctor)

Deploy `server.ts` to Google Cloud Run (or any HTTPS Node host with port `3000`/`8080`) with **server-side environment variables only** (never prefix secrets with `VITE_`):

- `GEMINI_API_KEY` (required for live Gemini routes)
- `APP_URL=https://marutham-eee58.web.app`
- `ALLOWED_FRONTEND_ORIGINS=https://marutham-eee58.web.app,https://marutham-eee58.firebaseapp.com`
- `ADMIN_MASTER_KEY` (required Master Lock secret stored in Cloud Run Secret Manager — min 12 chars; if omitted in fresh local setups, the first verified admin sets an `scrypt`-hashed master key through the secure setup gate)
- `ADMIN_BOOTSTRAP_PASSCODE` (long random passphrase required on admin console login)
- `MALWARE_SCAN_API_URL` / `VIRUSTOTAL_API_KEY` (optional external upload virus-scan webhook / hash lookup)
- Optional integrations: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AGMARKNET_API_KEY`, `SENTINEL_HUB_CLIENT_ID`, `SENTINEL_HUB_CLIENT_SECRET`, `TWILIO_*`

Then either:
- **Option A**: Set `VITE_API_BASE_URL=https://your-cloud-run-url` (and optional `VITE_FIREBASE_RECAPTCHA_SITE_KEY` for App Check) before running `npm run build && firebase deploy --only hosting`, **OR**
- **Option B**: Add a `/api/**` Cloud Run rewrite rule **above** the `"**"` rewrite inside `firebase.json`:
  ```json
  {
    "source": "/api/**",
    "run": {
      "serviceId": "marutham-api",
      "region": "asia-south1"
    }
  }
  ```

---

## 3. Mandatory Manual Security Actions in Firebase, Supabase & Google Cloud Console

Before sharing `https://marutham-eee58.web.app` widely on LinkedIn or with investors, complete these console settings manually (cannot be configured purely via client code):

1. **Firebase Authentication → Settings → Authorized Domains**:
   - Ensure `marutham-eee58.web.app`, `marutham-eee58.firebaseapp.com`, and any custom domain are listed, and remove unused test domains if desired.
2. **Google Cloud Console → APIs & Services → Credentials (Browser Firebase API Key)**:
   - Restrict the public web API key by **HTTP Referrers** (`https://marutham-eee58.web.app/*`, `https://marutham-eee58.firebaseapp.com/*`).
   - Restrict **API permissions** solely to Firebase Auth (`Identity Toolkit API`), `Token Service API`, and `Cloud Firestore API` — never grant Gemini/Generative Language API access to the public browser key.
3. **Firebase App Check**:
   - Register the web app with **reCAPTCHA v3** in Firebase Console → App Check, set `VITE_FIREBASE_RECAPTCHA_SITE_KEY` during build, and enforce App Check on Firestore and Cloud Storage.
4. **Google Cloud Secret Manager & Admin Master Lock**:
   - Store `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_MASTER_KEY`, and `ADMIN_BOOTSTRAP_PASSCODE` inside Google Cloud Secret Manager and attach them as runtime environment variables on the Cloud Run API service.
   - Repeated invalid logins or Master Key / MFA attempts automatically lock out for **15 minutes** (`HTTP 423`). Admin sessions automatically expire after **60 minutes** (or **15 minutes** of inactivity) and can be locked manually via the **Lock** button.
5. **Supabase Database Migrations & Edge Functions**:
   - Apply `supabase/migrations/0015_security_rls_audit_hardening.sql` via `supabase db push` or the Supabase SQL Editor, and redeploy updated Edge Functions (`supabase functions deploy admin-action`).
6. **Google Cloud Billing Budgets & Alerts**:
   - Set hard budget alerts on project `marutham-eee58` (and your Gemini API project) to prevent unexpected overage.
7. **Administrator Account Protection**:
   - Ensure the admin account (`maruthamuse@gmail.com`) uses strong 2-Step Verification (passkey QR / WebAuthn / authenticator app) alongside the server-verified `ADMIN_MASTER_KEY`.
