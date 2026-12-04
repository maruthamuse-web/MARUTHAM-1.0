# MARUTHAM Firebase Security Specification

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every unmatched Firestore path is denied (`allow read, write: if false;`).
2. **Identity & Email Verification**: All user-initiated writes require an authenticated Firebase user with `request.auth.token.email_verified == true`.
3. **RBAC Isolation**: Admin authorization is verified strictly via `maruthamuse@gmail.com` (`email_verified == true`) or existence in `/admins/{uid}`, never via client-controlled claims or user profile `role` strings.
4. **PII Privacy**: `/users/{userId}` and `/farmers/{farmerUid}` records are readable only by the document owner or verified admins; never via blanket `isSignedIn()` reads or public list queries.
5. **Private Farm, Calendar & Crop Isolation**: `/farms/{farmId}`, `/farmer_crops/{cropId}`, `/crop_activities/{activityId}`, `/farmer_reminders/{reminderId}`, `/weather_records/{recordId}`, `/crop_history/{historyId}`, `/farmPlots/{plotId}`, `/expenses/{expenseId}`, `/farmer_scheme_matches/{matchId}`, and private `/crop_images/{imageId}` enforce `ownerUid == request.auth.uid` on both single-document reads/writes and `allow list` queries (`resource.data.ownerUid == request.auth.uid`).
6. **Public Agronomy & Calendar Reference Isolation**: `/crop_catalog`, `/crop_recommendations`, `/state_crop_mapping`, `/district_crop_mapping`, `/crop_calendar_templates`, `/schemes`, `/scheme_eligibility`, `/crops`, and `/diseases` are publicly readable for farmer discovery and writable exclusively by verified administrators.
7. **Temporal & Key Integrity**: Every create and update enforces strict `keys().hasAll(...) && keys().hasOnly(...)`, type/length limits, and server timestamps (`request.time`).

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Self-Assigned Admin Role on Signup**: `create /users/{uid}` with `role: "super_admin"` by non-admin user.
2. **Ghost Field Injection on Profile Update**: `update /farmers/{uid}` adding unvalidated keys or changing `uid`/`email`/`createdAt`.
3. **Spoofed Unverified Bootstrapped Admin**: Authenticated token with `email: "maruthamuse@gmail.com"` and `email_verified: false` attempting `create /schemes/s1`.
4. **Cross-Tenant Crop & Activity Read/Write**: Farmer A calling `list /farmer_crops` or `list /crop_activities` without `where("ownerUid", "==", uidA)`, `get /crop_activities/actB`, or `delete /farmer_reminders/remB`.
5. **Owner Hijack on Farm / Expense / Calendar Update**: Farmer A updating `/farms/farmA`, `/crop_activities/actA`, or `/expenses/expA` to set `ownerUid: "uidB"`.
6. **Direct Catalog / Calendar Template Tampering by Farmer**: Farmer creating or modifying `/crop_catalog/c1`, `/crop_recommendations/r1`, `/state_crop_mapping/s1`, `/district_crop_mapping/d1`, or `/crop_calendar_templates/t1`.
7. **Oversized ID Poisoning**: Creating `/farmer_crops/{150-char-invalid-id}` or `/crop_activities/{150-char-invalid-id}` violating `isValidId()`.
8. **Client Timestamp Backdating**: Creating `/crop_images/img1`, `/crop_activities/act1`, or `/communityPosts/p1` with `createdAt` different from `request.time`.
9. **Private Crop Photo Scraping or Public Visibility Escalation**: Farmer A creating `/crop_images/img1` with `visibility: "public"` or reading Farmer B's private crop photo metadata.
10. **Self-Answering Expert Question Status Skip**: Farmer creating `/expertQuestions/q1` with `status: "Answered"` or updating `answer`.
11. **PII & Private Weather/History Scraping**: Non-admin user calling `list /users`, `list /farmers`, `get /farmers/otherUid`, or reading `/weather_records/otherDoc` / `/crop_history/otherDoc`.
12. **Admin Registry Escalation**: Ordinary admin (`role: "admin"`) writing `/admins/otherUid` with `role: "super_admin"`.
