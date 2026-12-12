# Security Summary

MARUTHAM security hardening spans transport headers, origin validation, owner-scoped API access, private Admin Console lockdown, Public Read-Only Demo isolation, Firestore rule verification, and production Firebase Hosting configuration:

1. **Origin-Validated CORS & Security Headers (`server/shieldMiddleware.ts` & `supabase/functions/_shared/cors.ts`)**:
   - Replaced wildcard `Access-Control-Allow-Origin: *` across Express API routes and Supabase Edge Functions with strict allowlist matching (configured frontend/origin domains + local dev hostnames on port 3000) and `Vary: Origin`.
   - Enforced `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

2. **Rate Limiting, Public AI Quotas & Payload Inspection (`server/shieldMiddleware.ts`, `server/datasetParser.ts`)**:
   - Applied route-specific sliding-window rate limits plus tiered unauthenticated **Public Demo AI Quotas** (`checkPublicDemoAiQuota`: 4 requests / 15 minutes and 12 requests / 24 hours per IP, returning `HTTP 429` with `demoQuotaReached: true`).
   - Added deep prototype-pollution (`__proto__`, `constructor`, `prototype`) rejection across request inspection and CSV/XLSX/JSON dataset parsing, plus magic-byte file verification on admin dataset uploads.
   - Added rate limits to self-healing issue reporting (`checkSelfHealingReportLimit`).

3. **Private Admin Lockdown & Zero Backdoor Codes (`server.ts`, `server/adminSecurityService.ts`, `server/selfHealingService.ts`, `src/components/admin/AdminMfaGate.tsx`)**:
   - Removed all hardcoded fallback/bypass MFA verification codes and removed `/console/login` links and admin email disclosures from public UI components (`Footer.tsx`, `TopNav.tsx`, `FarmerAuthPage.tsx`, `AdminLoginPage.tsx`, `AuthContext.tsx`).
   - Disabled unauthenticated admin bootstrap (`POST /api/auth/console/bootstrap` returns `HTTP 403`) and enforced constant-time `ADMIN_BOOTSTRAP_PASSCODE` verification on admin console login.
   - Stripped internal secret env var names, raw `storagePath`/`uploadedBy` metadata, and recovery OTP previews from API JSON responses.

4. **Owner-Scoped CRUD & Public Read-Only Demo Mode (`server.ts`, `src/data/publicDemoData.ts`, `src/context/DemoSimulatorContext.tsx`)**:
   - Enforced Firebase ID token Bearer verification (`requireAuthUser`) and strict `uid` ownership checks on `/api/marketplace`, `/api/farm-plots`, `/api/expenses`, `/api/community*`, `/api/expert-questions`, and `/api/modules/*`.
   - Enabled unauthenticated visitors to explore all farmer modules using PII-free Cauvery/Mandya sample datasets (`publicDemoData.ts`) with browser-local simulation only and zero writes to Firestore or backend persistence.

5. **Firestore Security Rules & Hosting (`firestore.rules`, `firebase.json`, `DEPLOYMENT.md`)**:
   - Updated `isBootstrappedAdmin()` in `firestore.rules` to strictly require `request.auth.token.email_verified == true` alongside email match, preventing unverified email-spoofed admin escalation.
   - Validated `firestore.rules` via `@firebase/eslint-plugin-security-rules` and deployed via Firebase `DeployRules`.
   - Configured `firebase.json` for Firebase Hosting (`dist/` output, ignoring `server/`, `uploads/`, `.env*`, and source TypeScript files) with security headers and cache rules.

## Verification

- **Firestore Rules ESLint & Deploy**: Verified `npx eslint firestore.rules` with zero errors and deployed rules to `marutham-eee58`.
- **Production Build & Secret Scan**: Verified `npm run build` (`vite build`), `compile_applet`, `lint_applet`, and scanned `dist/` for leaked server-side secrets.
- **Live Server Security Checks (`http://127.0.0.1:3000`)**:
  - Verified security headers and untrusted `Origin` rejection (`HTTP 403`).
  - Verified `POST /api/auth/console/bootstrap` returns `HTTP 403`, unauthenticated `/api/farm-plots` & `/api/expenses` return `HTTP 401`, `/api/datasets` omits `uploadedBy`/`storagePath`, and unauthenticated `/api/ai/soil-advisory` triggers `HTTP 429` (`demoQuotaReached: true`) on the 5th request.
