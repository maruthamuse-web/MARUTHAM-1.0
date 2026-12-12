# MARUTHAM 2.0 — Architecture, API & Deployment Guide

## 1. System Architecture & Diagnostic Isolation
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Leaflet + Leaflet Draw, Workbox PWA, and native IndexedDB offline storage (`marutham_offline_db`).
- **Backend**: Node.js v22 ESM (`server.ts`) running Express with Gemini multimodal SDK (`@google/genai`), Firebase Admin token verification, Open-Meteo meteorological sync, and persistent JSON/Firebase/Supabase integrations.
- **Role-Based Access Control (RBAC)**:
  - **Farmer views** never display AI diagnostics, dataset monitoring banners, error telemetry, or auto-repair popups.
  - **Admin-only routes** (`/api/system/status`, `/api/ai/config`, `/api/ai/metrics`, `/api/console/integrations/status`, `/api/console/outbreaks`) enforce `requireAdmin` (401 Unauthenticated / 403 Forbidden for farmers).
  - **Admin Demo Simulator** runs exclusively inside an isolated `DemoSimulatorContext` (`sessionStorage`, cleared automatically for non-admins) with an explicit top `EXIT DEMO MODE` banner and zero writes to production data.

## 2. Supabase PostgreSQL + PostGIS Schema (`/supabase/migrations`)
Apply numbered migrations in order via Supabase CLI or SQL Editor:
1. `0001_extensions_and_helpers.sql` — `pgcrypto`, `uuid-ossp`, `postgis`, timestamp trigger helper.
2. `0002_profiles_and_roles.sql` — `profiles`, `user_roles`, `is_admin()`, auth trigger.
3. `0003_farm_profiles_fields_postgis.sql` — `farm_profiles`, `farm_fields` (`GEOMETRY(Polygon, 4326)` + GIST spatial index).
4. `0004_soil_tests_and_scans.sql` — `soil_tests`, `scan_history`.
5. `0005_pest_outbreaks_postgis.sql` — `pest_outbreaks` (`GEOMETRY(Point, 4326)`) + privacy-preserving `get_anonymized_outbreak_clusters()` 10 km grid-snapped RPC.
6. `0006_schemes_and_insurance.sql` — `schemes_catalog`, `insurance_policies`, `weather_alerts`.
7. `0007_marketplace_and_prices.sql` — `marketplace_sellers`, `marketplace_products`, `product_prices`.
8. `0008_calendar_mandi_ledger.sql` — `crop_calendar`, `mandi_prices`, `farm_expenses`, `farm_income`.
9. `0009_community_offline_audit_integrations.sql` — `expert_queries`, `offline_sync_records`, `admin_audit_logs`, `integration_status`.
10. `0010_zero_trust_admin_mfa_rls.sql` — Zero-Trust `app_metadata.role` + `aal === 'aal2'` RLS enforcement (`is_admin_aal2()`), profile privilege-tamper guard trigger, and append-only `admin_audit_logs` trigger (`UPDATE`/`DELETE`/`TRUNCATE` blocked & revoked).

## 3. Supabase Edge Functions (`/supabase/functions`)
- `geo-outbreak-radar`: Queries PostGIS `get_anonymized_outbreak_clusters` RPC within radius (default 10 km) without leaking reporter coordinates.
- `soil-ocr-extract`: Server-side Gemini OCR for Soil Health Cards returning `null` for unreadable values.
- `integration-health`: Admin-verified integration health probe.
- `admin-action`: Zero-Trust server-side proxy validating JWT `app_metadata.role` + `aal === 'aal2'`, strict CORS origin allowlist (`ALLOWED_FRONTEND_ORIGINS`/`APP_URL`), Zod schema validation, and atomic before/after diffs in `admin_audit_logs`.

## 4. Express API Reference
| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /api/crop-doctor/analyze` | Optional | Geo/weather/soil-aware leaf diagnosis with `<75%` expert-review flag |
| `GET /api/outbreaks/nearby` | Public | Anonymized ~1.5 km grid-snapped pest outbreak clusters within radius |
| `POST /api/outbreaks/report` | Farmer/Admin | Opt-in anonymized outbreak submission |
| `GET /api/console/outbreaks` | Admin | Outbreak moderation queue |
| `PUT /api/console/outbreaks/:id` | Admin | Verify or dismiss outbreak cluster + advisory note |
| `POST /api/soil-card/ocr` | Public | Gemini Soil Health Card OCR extraction (`null` for unreadable fields) |
| `GET / POST /api/soil-tests` | Farmer/Admin | Save & read verified farmer soil test history |
| `GET / POST /api/farm-fields` | Farmer/Admin | Save & list GeoJSON farm polygons + computed acreage |
| `DELETE /api/farm-fields/:id` | Farmer/Admin | Delete farmer field boundary |
| `GET /api/satellite/ndvi` | Public | Honest Sentinel-2 / AgroMonitoring NDVI readiness & stress bands |
| `GET /api/weather/pmfby-alerts` | Public | Live Open-Meteo 7-day forecast + weather risk alerts for PMFBY readiness |
| `GET /api/ondc/status`, `/api/ondc/search` | Public | ONDC participant readiness & verified agri catalog discovery |
| `GET / POST /api/ondc/enquiries` | Farmer/Admin | Log & retrieve input delivery enquiries |
| `POST /api/offline/sync` | Farmer/Admin | Reconcile queued IndexedDB offline crop scan submissions |
| `GET /api/console/integrations/status` | Admin | Live status probes across all 8 platform integrations |
| `GET / POST /api/console/security/mfa/*` | Admin | RFC 6238 TOTP enrollment, AAL2 elevation token verification, and manual/idle session downgrade |
| `GET /api/console/security/audit-logs` | Admin + AAL2 | Fetch immutable security audit logs and before/after diffs |
| `POST /api/console/security/admin-action` | Admin + AAL2 | Zod-validated privileged mutation proxy writing immutable audit records |
| `GET /api/system/status`, `/api/ai/config`, `/api/ai/metrics` | Admin | Protected AI runtime configuration, telemetry, and server health |

## 5. Production Deployment Checklist
1. Build client bundle (`npm run build`).
2. Start Express + static SPA server (`npm start` -> `node server.ts`, Node v22 ESM).
3. Configure server-only secrets (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_FRONTEND_ORIGINS`, optional `SENTINEL_HUB_*`, `AGROMONITORING_API_KEY`, `ONDC_*`, `ENAM_API_KEY`, `BHASHINI_API_KEY`).
4. Verify `/api/ai/config`, `/api/console/integrations/status`, and `/api/console/security/audit-logs` return `401` unauthenticated and `200` for `maruthamuse@gmail.com` after AAL2 MFA elevation.
