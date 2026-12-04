# MARUTHAM Smart Agriculture Platform — Admin Dashboard & Real-Time Firebase Upgrade

This plan fixes the live Firestore administrator permissions failure and upgrades the MARUTHAM Admin Dashboard into a real-time operations console featuring live Mandi Market Prices, a Gemini AI Crop Diagnostics review queue, Field Telemetry & IoT valve controls with live Recharts graphs, System Logs, and an integrated farmer-plowing splash screen with replay support.

## User Review & Critical Decisions

> [!IMPORTANT]
> Because the clarifying questions were skipped, the plan applies the recommended defaults below so all existing MARUTHAM features stay intact alongside the new capabilities. Use the feedback control if you prefer a different option before execution begins.

- **Unified Sidebar Navigation (Recommended Default)**: Groups the 5 core operational modules (**Overview**, **Mandi Market Prices**, **Crop Diagnostics AI**, **Field Telemetry & IoT**, **System Logs**) under *Live Operations*, while preserving existing management tools (**Datasets**, **Schemes**, **Crops & Rules**, **Content**, **Users & Roles**) under *Platform Management* in the same sidebar.
- **Splash Screen Integration & Replay (Recommended Default)**: Displays the animated farmer-plowing splash screen (`0%–100%`) once per browser session on entry (supporting both Homepage and Admin Portal contexts) and adds a manual **Replay Intro** trigger directly in the Admin header and Farmer Portal.
- **Realtime Database + Firestore Dual-Sync for IoT Telemetry (Recommended Default)**: Integrates the modular Firebase Realtime Database SDK (`firebase/database`) as the primary real-time stream for Soil Moisture, NPK sensors, and Zone A/B/C irrigation valves when a Realtime Database URL is present, with an automatic synchronized Cloud Firestore mirror (`/field_telemetry`) so live telemetry and valve toggling work out of the box even before a Realtime Database instance URL is added.
- **Automatic Crop Diagnostics Queue Capture (Recommended Default)**: Automatically saves every farmer Crop Doctor Gemini AI diagnosis (crop image preview, detected disease, confidence score, and severity) into Firestore (`/crop_diagnoses`) so agronomists can immediately review and override results in the Admin queue.

---

## 1. Overview & Core Concept

- **What It Does**:
  - Resolves the live Firestore permission block on administrator bootstrapping (`maruthamuse@gmail.com`) and ensures every real-time collection is properly schema-validated and deployed.
  - Delivers a unified, soft-agricultural Admin Workspace synchronized in real time across connected farmer views (`Mandi Price Intelligence`, `AI Crop Doctor`, `Smart Irrigation`, and notifications).
- **Target Audience / Persona**:
  - MARUTHAM Platform Administrators and Agronomists monitoring farmer adoption, regional commodity pricing, AI plant disease accuracy, field sensor telemetry, and system audit trails.
- **Key Value**:
  - Replaces static reference tables with instant bidirectional Firebase synchronization: admin price updates, agronomist diagnosis overrides, and irrigation valve state changes propagate across all open clients without page reloads.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Boot & Splash Flow**: On initial visit, the animated farmer-plowing splash overlay loads smoothly from `0%` to `100%` with a manual **Continue to Homepage / Admin Portal** button. Once unlocked, a compact **Replay Splash** trigger in the top workspace header lets administrators re-open the intro animation at any time.
  2. **Admin Authentication & Sync Health**: Signing in with an authorized administrator account resolves permissions cleanly, reveals the Admin Workspace header with the MARUTHAM leaf/sprout logo badge, admin profile summary, and a live **"🟢 Firebase Sync Active"** connection indicator.
  3. **Overview Monitoring**: Displays four primary metric cards (**Total Active Farmers**, **Pending AI Diagnoses**, **Average Soil Moisture**, **Active Drip Irrigation Pumps**) with live telemetry trends and quick drill-down actions into each queue.
  4. **Mandi Market Prices Workflow**: Admins filter commodities/states, click **Add Rate** or inline **Edit / Delete**, and save directly to Firestore; connected Farmer Mandi Price views update instantaneously.
  5. **Crop Diagnostics AI Queue**: Agronomists inspect submitted farmer leaf photos alongside Gemini AI detected disease, confidence score (`%`), pathogen category, and severity, then either **Approve Diagnosis** or apply an **Agronomist Override** (edited disease title, confidence adjustment, and verified field notes) pushed back to the farmer.
  6. **Field Telemetry & IoT Control**: Live sensor readouts and Recharts time-series charts track soil moisture (`%`) and N-P-K readings across **Zone A**, **Zone B**, and **Zone C**, paired with instant toggle switches to open or close each automated drip irrigation valve in real time.
  7. **System Logs Inspection**: Streams chronological audit events across database mutations, connection/API health checks, and user role activities with category filtering.

- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Calm, crisp agricultural operations console balancing high-density data legibility with organic warmth.
  - *Color Palette & Mood*:
    - Workspace Canvas (`--background`): Soft agricultural mist `#f5f9f6`
    - Primary Brand (`--primary`): Deep Marutham forest green `#0f4c29`
    - Accent Highlight (`--accent`): Harvest sun gold `#f59e0b` (used sparingly for active alerts, pending counts, and solar/sunrise accents)
    - Card & Surface (`--card`): Pure white `#ffffff` with subtle `1px` single-elevation borders (no nested card-in-card clutter)
    - Typography Ink: Dark Slate (`#0f172a` / `#1e293b`) with semantic status colors (`#16a34a` nominal, `#d97706` warning, `#dc2626` critical)
  - *Typography & Hierarchy*:
    - Crisp sans display & body headings paired with strict `tabular-nums` / monospace figures on all numeric metrics, Mandi Rs. rates, AI confidence percentages, sensor readings, and timestamps.
  - *Layout & Density*:
    - Fixed `260px` desktop sidebar (`scrollable horizontal tabs` on narrow viewports) + sticky top header bar with contextual section title, live sync badge, Replay trigger, and admin profile widget + structured main viewport with `36px–44px` high-density table rows.

- **Interactive Feedback & State Completeness**:
  - Dedicated skeleton loading states matching card/table geometry, actionable empty states (e.g., seeding initial live telemetry or Mandi benchmarks with one click if empty), optimistic toggle indicators with rollback on error, and inline confirmation banners for every write.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Resolving the Administrator Write Permission Error**
  - *Chosen Approach*: Audit and update the Firestore Security Rules validation and admin bootstrap logic so the live database strictly deploys the synchronized ruleset, checks verified email ownership case-insensitively during bootstrap, and safely checks whether an admin document already exists or creates/merges it without failing client sync.
  - *Why*: Eliminates the blocking `Missing or insufficient permissions` error on `admins/{uid}` writes during Google sign-in while maintaining strict RBAC boundaries for non-admin farmers.
  - *Alternatives Considered*: Bypassing the `admins` collection entirely via client-only state (rejected because other Firestore rules depend on `admins/{uid}` existence checks for admin privilege validation).

- **Decision 2: Firebase Realtime Database (`firebase/database`) with Firestore Telemetry Mirror**
  - *Chosen Approach*: Wire modular `firebase/database` (`getDatabase`, `ref`, `onValue`, `update`, `set`) cleanly for low-latency IoT zone valve toggling and telemetry streams whenever a `databaseURL` is available, backed seamlessly by Firestore (`/field_telemetry`) when the project configuration lacks a Realtime Database URL.
  - *Why*: Ensures the requested Firebase Realtime Database architecture is genuinely implemented and ready while guaranteeing zero broken screens or empty placeholders in the current project configuration.
  - *Alternatives Considered*: Requiring manual Firebase Console provisioning before any telemetry tab can load (rejected to avoid blocking the live preview).

- **Decision 3: Live Mandi Prices & Gemini Crop Diagnostics Persistence**
  - *Chosen Approach*: Migrate Farmer Mandi Prices and Admin Crop Diagnostics off static/ephemeral-only flows into real-time Firestore collections (`/mandi_prices` and `/crop_diagnoses`), keeping static regional entries as an optional one-click seed source for empty databases.
  - *Why*: Fulfills real-time end-to-end sync between Admin and Farmer views with zero fake statistics or disconnected UI tables.

---

## 4. Technical Architecture & Data Strategy

- **System Architecture & Real-Time Flow**:

```
┌───────────────────────────────────────────────────────────────────────────┐
│                    MARUTHAM Entry Splash Overlay (0%–100%)                │
│     Animated Plowing Scene ─▶ "Continue to Homepage / Admin Portal"       │
│                    ▲                                                      │
│                    └────────────── Replay Trigger (Header) ───────────────│
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │
                                    ▼
┌───────────────────────────────────────────────────────────────────────────┐
│               MARUTHAM Admin Workspace (#f5f9f6 / #0f4c29)                │
│  Header: Sprout Badge · Live Connection ("🟢 Firebase Sync Active") · User │
├────────────────────────┬──────────────────────────────────────────────────┤
│ Grouped Sidebar        │ Active Viewport                                  │
│                        │                                                  │
│ Live Operations        │ 1. Overview (4 KPI Cards + Quick Health Pulse)   │
│ ├─ Overview            │ 2. Mandi Market Prices (Live CRUD Table)         │
│ ├─ Mandi Market Prices │ 3. Crop Diagnostics AI (Gemini Queue + Override) │
│ ├─ Crop Diagnostics AI │ 4. Field Telemetry & IoT (Zones A/B/C + Recharts)│
│ ├─ Field Telemetry IoT │ 5. System Logs (Audit Trail & Health Status)     │
│ └─ System Logs         │                                                  │
│                        │ 6. Existing Management Views (Datasets, Schemes, │
│ Platform Management    │    Crops & Rules, Knowledge Content, Users)      │
│ └─ Datasets/Schemes/...│                                                  │
└───────────┬────────────┴─────────────────────────┬────────────────────────┘
            │                                      │
            ▼ (onSnapshot)                         ▼ (onValue / Mirror)
┌──────────────────────────────┐       ┌────────────────────────────────────┐
│       Cloud Firestore        │       │    Firebase Realtime Database      │
│                              │       │                                    │
│ • /admins/{uid} (Fixed RBAC) │       │ • /iot_zones/zone_a (Moisture,     │
│ • /mandi_prices/{id}  ◄──────┼───────┼── Syncs to Farmer Mandi Page       │
│ • /crop_diagnoses/{id}◄──────┼───────┼── Syncs from/to AI Crop Doctor     │
│ • /field_telemetry/{id}      │       │ • /iot_zones/zone_b (NPK, Valve)   │
│ • /adminActivityLogs/{id}    │       │ • /iot_zones/zone_c (Pump State)   │
│ • Existing MARUTHAM schemas  │       └────────────────────────────────────┘
└──────────────────────────────┘
```

- **Data Model & State**:
  - **Mandi Price Entry** (`/mandi_prices`): Commodity name, variety, state, district, market name, unit, minimum price, modal price, maximum price, trend indicator, last updated timestamp, and editor email.
  - **Crop Diagnosis Review** (`/crop_diagnoses`): Farmer UID & name, location, crop image data/URL, reported crop & symptoms, Gemini AI output (identified crop, disease title, pathogen category, confidence percentage `0–100`, severity, organic/chemical treatments), review status (`pending_review`, `approved`, `overridden`), and optional agronomist override notes.
  - **IoT Zone Telemetry** (`/iot_zones/{zoneId}` in RTDB + `/field_telemetry/{zoneId}` mirror in Firestore): Zone label (`Zone A`, `Zone B`, `Zone C`), assigned crop, soil moisture percentage, Nitrogen/Phosphorus/Potassium (NPK `mg/kg`), valve status (`open` / `closed`), pump state, rolling telemetry history samples for Recharts line/area visualizations, and updated timestamp.
  - **System Audit Log** (`/adminActivityLogs`): Actor email, action type (`MANDI_UPDATE`, `DIAGNOSIS_OVERRIDE`, `VALVE_TOGGLE`, `HEALTH_CHECK`, `DATASET_UPLOAD`, etc.), entity type, entity ID, summary details, and server timestamp.

- **Interactive Component & State Mapping**:
  - **Mandi Price Table**: Search, state filter, modal/inline add & edit form with numeric validation, and two-step delete confirmation; every write logs to System Logs and propagates via `onSnapshot` to the Farmer Mandi page.
  - **Crop Diagnostics AI Queue**: Filterable by status (`Pending`, `Approved`, `Overridden`); displays leaf photo preview, Gemini confidence bar (`tabular-nums`), and inline override drawer (override disease label, adjust confidence/severity, add agronomist guidance, commit status update).
  - **Field Telemetry & IoT Panel**: Recharts responsive multi-series chart displaying Moisture `%` and N-P-K trends over time alongside Zone A/B/C control cards with accessible valve toggle buttons, instant busy states, and real-time sync badge verification.
  - **Gemini Integration Upgrade**: Extends the server-side Crop Doctor Gemini schema to include a calibrated numeric `confidenceScore` (`0–100`) so the Admin review queue displays genuine model confidence alongside disease classification.
