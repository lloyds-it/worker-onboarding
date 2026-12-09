# Lloyds Metals & Energy Limited — Worker Onboarding & Camp Management System

Enterprise digital onboarding, occupational medical screening, EHS safety induction, CWMS data integration, IT biometrics enrollment, camp accommodation management, and automated operational reporting platform built for **Lloyds Metals & Energy Limited (Hedri Plant)** and **Lloyds Infrastructure & Construction**.

---

## 🏗️ Architecture & 6-Stage Onboarding Workflow

The platform orchestrates contractor worker intake across an optional Contractor pre-submission queue followed by 6 mandatory operational stages:

```
[Contractor Portal] ➡️ [1: HR Intake / Review] ➡️ [2: Medical Exam] ➡️ [3: EHS Safety] ➡️ [4: CWMS Data Entry] ➡️ [5: IT Biometrics & CWMS Push] ➡️ [6: Camp Housing] ➡️ [Gate Pass ID Card]
```

1. **Stage 1 — HR & Contractor Intake (`HR` / `CONTRACTOR`)**: Personal demographics, trade/activity qualification, emergency contacts, agency mapping, portrait photograph capture/cropping, and Aadhaar / Govt ID deduplication.
2. **Stage 2 — Medical Fitness Examination (`MEDICAL`)**: Clinical vitals (`BP`, `SpO2`, `Pulse`, `RBS`, `BMI`), vision/hearing/vertigo checks, sobriety screening, and medical fitness status (`FIT`, `FIT_WITH_PRECAUTIONS`, `FIT_WITH_FOLLOW_UP`, `HOLD`, `UNFIT`) with automated follow-up alerts.
3. **Stage 3 — EHS Safety Induction (`SAFETY`)**: Site hazard briefing checklists, safety officer signoff, and mandatory PPE issuance tracking.
4. **Stage 4 — CWMS Master Data Entry (`CWMS`)**: Mapping of `CWMS Site`, `Department`, `Designation`, `Area`, `Category`, and `Division` master codes prior to turnstile provisioning.
5. **Stage 5 — IT Biometrics & CWMS API Push (`IT`)**: Direct sync to CWMS (`AtTrackPlusAPI /employee/save`), turnstile facial biometric enrollment, and digital undertaking verification.
6. **Stage 6 — Camp Housing & Gate Pass Activation (`CAMP`)**: Structured living-quarters assignment (`Camp` -> `Block` -> `Room` -> `Bed` across Gondwana Camps & Supervisor Blocks) and dual-sided printable Gate Pass ID Card with QR verification and applicant address defaults.

---

## 🔐 Authentication, Security & Role-Based Access Control (RBAC)

- **Bcrypt + JWT Bearer Sessions**: Salted bcrypt password hashing with server-signed 12-hour JWT tokens, per-IP + per-account login throttling, and Helmet CSP/security headers.
- **Enterprise Google Workspace SSO**: Optional OIDC ID token verification restricted to `@lloyds.in` domain claims when configured via `ENABLE_GOOGLE_SSO=true`.
- **Role-Based Access Control (9 Roles)**:
  - `ADMIN`: Full platform control, user provisioning, master registers, stage overrides, Fabric SQL diagnostics, and End-of-Day KPI report recipients.
  - `LEADERSHIP`: Executive read-only KPI analytics, contractor breakdowns, and audit visibility.
  - `HR`: Candidate registration, contractor queue acceptance, photo management, and Gate Pass issuance.
  - `MEDICAL`: Occupational medical screening, clinical vitals, and follow-up tracking.
  - `SAFETY`: EHS induction briefings and PPE distribution records.
  - `CWMS`: CWMS organizational code mapping (`Site`, `Dept`, `Designation`, `Category`, `Division`).
  - `IT`: Biometric turnstile enrollment and CWMS API employee master synchronization.
  - `CAMP`: Camp/Block/Room/Bed allocation and Gate Pass activation.
  - `CONTRACTOR`: Agency-scoped candidate pre-registration and status tracking.

---

## 🗄️ Microsoft Fabric SQL & Automated Reporting

- **Microsoft Fabric SQL Database (15 Synchronized Tables)**: Direct TDS connectivity via Entra ID Service Principal (`mssql`, direct IPv4 OAuth2 token acquisition, plus `database/fabric_schema.sql`):
  - **Worker Pipeline**: `WorkersMaster`, `WorkerHRData`, `WorkerMedicalVitals`, `WorkerSafetyInduction`, `WorkerITBiometrics`, `WorkerCampAllocation`
  - **Masters & Camp Inventory**: `ContractorsMaster`, `LocationsMaster`, `DropdownMastersConfig`, `CampFacilities`, `CampRoomsMaster`
  - **Auth, Configs & Logs**: `SystemUsers`, `AppConfigStore`, `EmailNotificationLogs`, `AuditTrailLogs`
- **SMTP Notifications & EOD Daily KPI Summary**:
  - Automatic next-stage emails via Nodemailer (`server/emailService.js`) with IPv4 DNS resolution and transient-error retry.
  - Admin-configurable End-of-Day IST Daily Summary KPI scheduler (`EmailNotificationsCenter.jsx` / `#daily-report`) tracking today's registrations, stage pipeline queues, contractor-wise completion breakdowns, and CC recipients.

---

## 🚀 Development Quick Start

```bash
# 1. Install dependencies (Node.js v20+ LTS required)
npm ci

# 2. Configure environment variables (never commit .env)
cp .env.example .env

# 3. Start local development servers
npm run dev      # Frontend Vite dev server at http://localhost:3000 (proxies /api -> 127.0.0.1:5000)
npm run server   # Backend Express API server at http://localhost:5000

# 4. Verify test suite & production build
npm test         # Runs node:test security, stage-transition & validation tests
npm run build    # Builds Vite production bundle to ./dist
```

Required environment keys in `.env` (see [.env.example](.env.example)):
- `FABRIC_SERVER`, `FABRIC_DATABASE`, `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`
- `JWT_SECRET` (minimum 32 random characters in production; auto-generated with `0600` in `server/data/.jwt_secret` if omitted)
- `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- Optional site integration keys: `CWMS_BASE_URL`, `CWMS_USER_<SITE>`, `CWMS_PASS_<SITE>`

> ⚠️ **Security Note**: Runtime files under `server/data/` (`.jwt_secret`, `users_store.json`, `workers_store.json`, `audit_store.json`, `email_logs.json`), `.env`, and `.xlsx` reports contain sensitive credentials or worker PII and must never be committed to version control.

---

## 🐧 Production Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) and [HOSTING_DEPLOYMENT.md](HOSTING_DEPLOYMENT.md) for Linux `systemd`, Nginx subpath proxy (`/workeronboarding/` & `/onboarding/`), and Docker setup instructions.

---

## 📄 License & Intellectual Property
© 2026 Lloyds Metals & Energy Limited. All rights reserved.  
Internal Enterprise Production Application.
