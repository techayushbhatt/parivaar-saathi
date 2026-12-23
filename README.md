# Parivaar Saathi — Family Healthcare & Caregiving Management System

**Parivaar Saathi** is a full-stack, role-based web application designed to help **Family Members**, **Nurses**, and **Patients** coordinate everyday healthcare, medication schedules, dose administration documentation, care tasks, medical appointments, reminders, complaints, medicine inventory, and care-team communication in one unified portal.

> **Academic Prototype Disclaimer:** Parivaar Saathi is developed as an MCA academic prototype using synthetic data only. It is **not** a certified medical device or HIPAA/DISHA-audited clinical system. Production clinical deployment would require regulatory and safety review, multi-factor authentication, and encrypted cloud object storage.

---

## Live Architecture & Key Highlights

- **Split-Screen SaaS Landing & Real Email OTP Authentication:** Responsive product introduction alongside a 3-tab authentication card (**Sign In** with Forgot-Password OTP reset, **Family Register** with deliverable email + SMTP 6-digit OTP verification, and **Accept Invite**).
- **Strict Role-Based Access Control (RBAC):** Server-side authorization across `FAMILY_MEMBER`, `NURSE`, and `PATIENT` roles with cross-family and cross-patient isolation.
- **Rolling Medication Scheduling, Timezone Consistency & Eligibility Gating:**
  - Family members maintain prescribed medicines (`Medication` with versioning via `MedicationAudit`), `startDate`/`endDate`, explicit optional inventory linkage (`inventoryItemId`), and rolling schedules across a configurable horizon (default `14` days) maintained by a persistent background worker.
  - Authoritative UTC instants (`scheduledAtUtc`) computed in explicit `CARE_TIMEZONE` (`Asia/Kolkata` default) prevent UTC/IST time shifts across servers and browsers.
  - Future doses remain disabled/greyed out until the configurable early recording window (`EARLY_RECORDING_WINDOW_MINUTES=10` default) and enforce one authoritative `MedicationRecord` per `MedicationSchedule` at the database level plus `clientRequestId` idempotency.
- **Camera-Only Supporting Documentation:**
  - Nurses record explicit `GIVEN` or `NOT_GIVEN` outcomes (no default selection; meaningful reason required for `NOT_GIVEN`; final confirmation dialog) using live browser camera capture (`navigator.mediaDevices.getUserMedia()`) with an explicit audited unavailability exception workflow — gallery/file uploads are disabled for clinical documentation integrity.
  - Supporting photos are stored privately (`server/uploads/` locally + PostgreSQL `RecordAttachment.fileData` byte persistence) and served exclusively via authenticated, resource-authorized `GET /api/attachments/:id`.
- **Real-Time SSE Sync, Persistent Reminders & Authoritative Reporting:**
  - Authenticated Server-Sent Events (`GET /api/events` with `Last-Event-ID` recovery + polling fallback) synchronize dashboards, medication queues, unread notification badges, and lists across connected sessions.
  - Background reminder worker persists `MedicationReminderState` to emit due notifications and repeating 5-minute overdue/escalated alerts across restarts without duplicates, stopping automatically upon resolution or discontinuation.
  - Reporting (`GET /api/reports`) computes period-filtered (`7d`, `30d`, `90d`, `all`) database-level adherence (`N/A` when denominator is `0`) using authoritative `effectiveStatus` after audit corrections and reconciles stock via `InventoryTransaction`.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite 5, React Router v6, Tailwind CSS 3 (`darkMode: 'class'`), Lucide React Icons |
| **Backend** | Node.js, Express.js (`trust proxy` enabled in production), Zod, Multer, Helmet, CORS, Express Rate Limit, Swagger UI (`/api/docs`) |
| **Database & ORM** | Prisma ORM v6 — SQLite (`prisma/schema.prisma`) for local development; PostgreSQL (`prisma/schema.postgres.prisma`) for Render + Neon deployment |
| **Authentication & Security** | `bcryptjs` password hashing, SHA-256 hashed DB-backed `Session` tokens in `HttpOnly` cookies (`parivaar_sid`), server-side RBAC |
| **Testing** | Vitest + Supertest (API & RBAC integration suite), Playwright (Chrome / Edge E2E browser suite) |

---

## User Roles & Modules

### 1. Nurse (`NURSE`)
- **Dashboard:** Assigned family count, patient count, due/overdue doses (including unresolved prior-day overdue doses), upcoming care tasks, appointments, recent records, and alerts.
- **My Families:** View actively assigned families and assignment history; switch active family context without logging out.
- **Care Schedule:** List, Agenda, and interactive Month Calendar Grid views with filters (family, patient, date, status); create tasks and update progress (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`).
- **Medications & Recording:** Read-only prescription view + live eligibility-gated Medication Recording modal (`Given` / `Not Given` explicit selection, mandatory reason, final confirmation dialog, live `CameraCapture` only or audited camera exception).
- **Appointments, Proof History, Activity History, Messages, Notifications, Settings.**

### 2. Family Member (`FAMILY_MEMBER`)
- **Dashboard:** Family member count, medication alerts, low-stock count, upcoming appointments, and care updates.
- **My Family & 7-Tab Patient Profile:** Add/edit patients (`Full Name`, `Relationship`, `DOB`, `Gender`, `Blood Group`, `Contact`, `Medical Conditions`, `Allergies`), generate `PAT-*` invitation codes, and view 7 patient tabs (`Overview`, `Medical Information`, `Medications`, `Care History`, `Appointments`, `Reports`, `Care Team`).
- **Care Team / Nurse:** Assign registered nurses, generate `NUR-*` invitations, and end assignments while preserving historical assignment records.
- **Medications:** Create, edit, and discontinue prescriptions (`Medication` + `MedicationSchedule`).
- **Medicine Orders (Inventory):** Manual stock tracking (`In Stock`, `Low Stock`, `Out of Stock` alerts) with external pharmacy reference links.
- **Care & Proof History, Reminders & Complaints, Messages & Reports, Appointments, Notifications, Settings.**

### 3. Patient (`PATIENT`)
- **Simplified Portal:** Read-only **Dashboard** (`Next Medication`, `Today's Care Activities`, `Upcoming Appointment`, `Recent Updates`), **Medications** (prescription editing disabled), **Care Schedule** (read-only list/calendar), **Appointments**, **Notifications**, and **Settings** (personal emergency contact & accessibility preferences).

---

## Project Structure

```text
PARIVAAR SAATHI/
├── prisma/
│   │   ├── migrations/
│   │   │   ├── 20261212091123_init/migration.sql
│   │   │   └── 20261223143412_add_vitals_co_caregivers_and_attachment_bytes/migration.sql
│   ├── schema.prisma                  # SQLite schema (local development)
│   ├── schema.postgres.prisma         # PostgreSQL schema (Render + Neon production)
│   ├── seed.js                        # Synthetic academic demo data script
│   └── clear.js                       # Clears all DB tables and uploaded files
├── server/
│   ├── config/env.js                  # Environment config & Render origin fallback
│   ├── db/prisma.js                   # Singleton PrismaClient instance
│   ├── docs/openapi.js                # OpenAPI 3.0 spec served at /api/docs
│   ├── middleware/
│   │   ├── auth.js                    # requireAuth (cookie session) & requireRole
│   │   ├── errorHandler.js            # Zod, Multer, Prisma & AppError JSON handler
│   │   └── upload.js                  # Multer image upload (JPEG/PNG/WebP, 5 MB max)
│   ├── routes/
│   │   ├── authRoutes.js              # Auth, sessions, invitations, /api/users/me
│   │   ├── familyRoutes.js            # Families, nurse directory & assignments
│   │   ├── patientRoutes.js           # Patients & 7-section profile data
│   │   ├── medicationRoutes.js        # Prescriptions, schedules, records, audits, attachments
│   │   ├── careTaskRoutes.js          # Care tasks CRUD & status progression
│   │   ├── appointmentRoutes.js       # Appointments CRUD & status updates
│   │   ├── complaintReminderRoutes.js # Complaints & care reminders
│   │   ├── notificationActivityRoutes.js # Notifications, activity logs & dashboard
│   │   ├── communicationInventoryRoutes.js # Conversations, messages, reports & inventory
│   │   └── vitalRoutes.js             # Patient vitals tracking (BP, sugar, pulse, SpO2, temp)
│   ├── services/
│   │   ├── activityService.js         # ActivityLog & care-team Notification helpers
│   │   ├── authorizationService.js    # Resource-level RBAC enforcement helpers
│   │   └── scheduleService.js         # Rolling medication schedule & missed-dose sync
│   ├── uploads/                       # Protected local file storage (gitignored)
│   ├── utils/
│   │   ├── crypto.js                  # bcryptjs, opaque tokens, SHA-256 hashing
│   │   ├── dates.js                   # Date & dose time-label helpers
│   │   └── errors.js                  # Typed AppError classes & asyncHandler
│   ├── app.js                         # Express app factory & production dist/ serving
│   └── index.js                       # HTTP server entrypoint
├── src/
│   ├── components/
│   │   ├── common/                    # CameraCapture, ConfirmDialog, EmptyState, LoadingSpinner, Toast
│   │   ├── layout/                    # Header, Layout, Sidebar
│   │   └── ui/                        # Badge, Button, Card, Input, Modal, Select, StatCard, Toggle
│   ├── context/AppContext.jsx         # Session state, toasts, theme/accessibility preferences
│   ├── hooks/useApp.js                # Context hook
│   ├── routes/AppRoutes.jsx           # ProtectedRoute & RoleRoute guards
│   ├── services/apiClient.js          # Fetch wrapper with credentials & 401 handling
│   ├── utils/i18n.js                  # English (en-IN) & Hindi (hi-IN) UI translations
│   ├── views/
│   │   ├── Appointments/Appointments.jsx
│   │   ├── CareSchedule/CareSchedule.jsx
│   │   ├── CareTeam/CareTeam.jsx
│   │   ├── Dashboard/Dashboard.jsx
│   │   ├── Families/                  # MyFamilies.jsx (Nurse) & MyFamily.jsx (Family Member)
│   │   ├── History/                   # ProofHistory.jsx, ActivityHistory.jsx, CareProofHistory.jsx
│   │   ├── Login/Login.jsx            # Split-screen SaaS landing + 3-tab Auth card
│   │   ├── Medications/Medications.jsx
│   │   ├── MedicineOrders/MedicineOrders.jsx
│   │   ├── MessagesReports/MessagesReports.jsx
│   │   ├── Notifications/Notifications.jsx
│   │   ├── Patient/PatientProfile.jsx
│   │   ├── RemindersComplaints/RemindersComplaints.jsx
│   │   └── Settings/Settings.jsx
│   ├── App.jsx
│   ├── index.css                      # Tailwind base + Light/Dark/High-Contrast themes
│   └── main.jsx
├── tests/api.test.js                  # Vitest + Supertest API & RBAC tests (16 cases)
├── e2e/parivaar-saathi.spec.js        # Playwright end-to-end browser suite (5 workflows)
├── .env.example                       # Template environment variables
├── package.json                       # Scripts & dependencies
├── playwright.config.js               # Playwright test runner config
├── render.yaml                        # Render Blueprint for single-service deployment
├── tailwind.config.js
├── vite.config.js                     # Vite config with /api proxy to :4000
└── vitest.config.js
```

---

## Database Schema (26 Relational Models)

Defined in [prisma/schema.prisma](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/prisma/schema.prisma) and mirrored for PostgreSQL in [prisma/schema.postgres.prisma](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/prisma/schema.postgres.prisma):

- **Auth & Onboarding:** `User`, `Session`, `EmailOtp`, `Invitation`
- **Profiles & Relationships:** `NurseProfile`, `FamilyProfile`, `FamilyMembership`, `PatientProfile`, `FamilyPatient`, `NurseAssignment`
- **Medication, Scheduling, Reminders & Auditing:** `Medication`, `MedicationAudit`, `MedicationSchedule`, `MedicationReminderState`, `MedicationRecord`, `RecordAttachment`, `RecordAudit`
- **Care Coordination & Communication:** `CareTask`, `Appointment`, `PatientVital`, `Complaint`, `Reminder`, `Notification`, `ActivityLog`, `Conversation`, `ConversationParticipant`, `Message`
- **Inventory & Ledger:** `MedicineInventory`, `InventoryTransaction`

---

## REST API Overview

Full interactive documentation is available at `http://localhost:4000/api/docs` (raw spec at `/api/docs.json`).

| Area | Endpoints |
| :--- | :--- |
| **Auth & Profile** | `POST /api/auth/send-otp`, `POST /api/auth/verify-otp`, `POST /api/auth/forgot-password/reset`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/invitations`, `GET /api/auth/invitations/:code`, `POST /api/auth/accept-invite`, `GET/PATCH /api/users/me`, `POST /api/users/me/password`, `POST /api/users/me/deactivate` |
| **Families & Nurses** | `GET/POST /api/families`, `GET/PATCH /api/families/:id`, `GET /api/nurses`, `POST /api/families/:id/nurse-assignments`, `PATCH /api/families/:id/nurse-assignments/:assignmentId`, `GET /api/nurse/assignments` |
| **Patients** | `GET/POST /api/patients`, `GET/PATCH /api/patients/:id` |
| **Medications & Proof** | `GET /api/medications`, `GET/POST /api/patients/:id/medications`, `PATCH /api/medications/:id`, `GET/POST /api/medication-records`, `GET /api/medication-records/:id`, `POST /api/medication-records/:id/corrections`, `GET /api/attachments/:id` |
| **Care & Visits** | `GET/POST /api/care-tasks`, `PATCH /api/care-tasks/:id`, `GET/POST /api/appointments`, `GET/PATCH /api/appointments/:id` |
| **Alerts, SSE & History** | `GET /api/events` (SSE), `POST /api/reminders/:scheduleId/acknowledge`, `GET/POST /api/complaints`, `PATCH /api/complaints/:id`, `GET/POST /api/reminders`, `PATCH /api/reminders/:id`, `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`, `GET /api/activity-logs`, `GET /api/dashboard` |
| **Messaging, Reports & Stock** | `GET/POST /api/conversations`, `GET/POST /api/messages`, `GET /api/reports`, `GET/POST /api/inventory`, `PATCH /api/inventory/:id`, `GET /api/health` |

---

## Local Development Setup

### Prerequisites
- **Node.js** v18+ (verified on v24.20.0) & **npm** v9+
- **Google Chrome** or **Microsoft Edge** (for Playwright E2E and camera testing)

### Step-by-Step Installation
1. **Install dependencies:**
   ```powershell
   npm install
   ```
2. **Create `.env` from `.env.example`:**
   ```powershell
   copy .env.example .env
   ```
   *(Update `SESSION_SECRET` with a secure random string for non-local usage.)*
3. **Initialize local SQLite database & Prisma Client:**
   ```powershell
   npx prisma migrate dev
   npx prisma generate
   ```
4. **Run the app (Frontend + Backend concurrently):**
   ```powershell
   npm run dev
   ```
   - **Frontend (Vite):** `http://localhost:3000`
   - **Backend (Express):** `http://localhost:4000`
   - **Swagger API Docs:** `http://localhost:4000/api/docs`

### Database Helper Commands
- **Inspect database visually in browser:** `npx prisma studio`
- **Clear all records & uploads (fresh blank state):** `npm run db:clear`
- **Load synthetic demo data (optional):** `npm run db:seed`

<details>
<summary>Optional Synthetic Demo Credentials (only available after running <code>npm run db:seed</code>)</summary>

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| **Nurse (Sharma Family)** | Anita Deshmukh | `anita.nurse@parivaarsaathi.demo` | `Nurse@1234` |
| **Nurse (Nair Family)** | Vikram Patel | `vikram.nurse@parivaarsaathi.demo` | `Nurse@1234` |
| **Family Member (Sharma)** | Priya Sharma | `priya.family@parivaarsaathi.demo` | `Family@1234` |
| **Family Member (Nair)** | Meera Nair | `meera.family@parivaarsaathi.demo` | `Family@1234` |
| **Patient (Sharma)** | Ramesh Sharma | `ramesh.patient@parivaarsaathi.demo` | `Patient@1234` |
| **Patient (Nair)** | Lakshmi Nair | `lakshmi.patient@parivaarsaathi.demo` | `Patient@1234` |

</details>

---

## Testing & Verification (Isolated Test Database)

All automated tests run strictly against an **isolated `prisma/test.db` database** (and isolated Playwright ports `3010`/`4010`) so running tests never modifies or wipes your local `prisma/dev.db` or production database.

1. **Backend API & Integration Suite (Vitest + Supertest):**
   ```powershell
   npm test
   ```
   Verifies authentication, email OTP registration & password reset, session invalidation, RBAC, rolling schedules, medication editing/discontinuation/reactivation, timezone DST/midnight conversion, early-window gating & exact time boundaries, concurrent/idempotent nurse submissions, mandatory `NOT_GIVEN` reasons, camera exceptions, immutable `RecordAudit` reconciliation, persistent 5-minute overdue reminders (fake clock), zero-dose `N/A` adherence, 25+ record aggregation, appointment completion guards, inventory deduction/reversal, and messaging permissions.

2. **End-to-End Browser Suite (Playwright):**
   ```powershell
   npm run test:e2e
   ```
   Covers multi-session SSE real-time synchronization across separate user browser contexts, landing/auth OTP responsiveness, Family Member onboarding & prescription flows, Nurse live camera-only capture + `Not Given` + confirmation dialog + Proof/Activity History, Patient read-only guards, Care Schedule Agenda & Calendar Grid views, Light/Dark mode persistence, and camera permission-denied exception handling.
   *(To run in Microsoft Edge: `$env:PW_CHANNEL='msedge'; npx playwright test`.)*

3. **Production Frontend Build:**
   ```powershell
   npm run build
   ```

---

## Single-Service Cloud Deployment (Render + Neon PostgreSQL) & Persistence Notes

This project is pre-configured via [render.yaml](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/render.yaml) to deploy **both the built React frontend (`dist/`) and the Express API on a single Render Web Service**.

### Required Environment Variables
See [.env.example](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/.env.example): `PORT`, `NODE_ENV`, `CLIENT_ORIGIN`, `DATABASE_URL`, `SESSION_SECRET`, `SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS`, `UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, `CARE_TIMEZONE`, `EARLY_RECORDING_WINDOW_MINUTES`, `DEFAULT_SCHEDULE_HORIZON_DAYS`, `REMINDER_INTERVAL_MINUTES`, `REMINDER_ESCALATION_THRESHOLD`, `REMINDER_MAX_ALERTS`, `BACKGROUND_WORKER_INTERVAL_MS`, `ENABLE_BACKGROUND_WORKERS`, `EMAIL_VERIFY_MX`, `BREVO_API_KEY` (HTTPS email delivery for Render Free Tier), `SENDER_EMAIL`, `RESEND_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.

### Deployment Persistence, Limitations & Cloud Migration Plan
- **Database Persistence:** Never use SQLite in production on Render (local container disks reset on redeploy). Always bind `DATABASE_URL` to a managed **Neon PostgreSQL** database and apply schema changes via `prisma/schema.postgres.prisma`.
- **Uploaded Photograph Persistence:** Render's local filesystem (`server/uploads/`) is ephemeral across restarts/redeploys. As an academic mitigation, `RecordAttachment.fileData` stores image bytes inside PostgreSQL so attachments remain downloadable after container restarts; for production scale, migrate storage to **private S3 / GCS / Cloudflare R2 buckets** with pre-signed short-lived URLs rather than bloating DB tables.
- **Background Workers & Free-Tier Sleep:** Render Free Web Services spin down after 15 minutes of inactivity, pausing in-process intervals (`backgroundWorker.js`). Upon wake/restart, the worker executes an immediate catch-up cycle; for guaranteed sub-minute unattended reminders, move `backgroundWorker.js` to an always-on **Render Background Worker** or scheduled external cron trigger.
- **Web Push Limitation:** Real-time alerts work across open connected browser tabs via authenticated SSE (`/api/events`). Closed-browser Web Push is not yet enabled (requires generating VAPID keys, subscribing via a Service Worker, and handling push subscription revocation).
- **Backup & Rollback:** Back up PostgreSQL before schema changes (`pg_dump` / Neon point-in-time branch). To roll back a local migration, revert the git commit and restore the prior DB snapshot (`prisma/dev.db` backup or Neon branch restore); in SQLite development, `npx prisma migrate reset` is strictly for disposable scratch DBs.

---

## Phase 7 — Future Architectural Enhancement Plan

The following multi-tenant clinical extensions are intentionally scoped as planned future architecture rather than incomplete UI stubs:

1. **Patient-Specific Nurse Assignment (`NursePatientAssignment`):** Introduce a normalized many-to-many join model (`nurseId`, `patientId`, `familyId`, `shiftType`, `startDate`, `endDate`, `coverageType`, `status`) replacing family-wide nurse access where finer per-patient privacy and temporary relief coverage are needed across medications, tasks, appointments, attachments, and messages.
2. **Scoped Multi-Family Managers:** Extend `FamilyMembership` with granular permission flags (`canManagePrescriptions`, `canInviteCaregivers`, `canResolveComplaints`, `canManageInventory`).
3. **Caregiver Shift Handover:** Add a `ShiftHandover` model capturing outgoing nurse summary notes, unresolved overdue items, escalation contacts, and incoming nurse sign-off timestamps.
4. **Unified Searchable Care Timeline:** Expose a unified indexed view (`MedicationRecord`, `MedicationAudit`, `CareTask`, `Appointment`, `RecordAudit`, `Complaint`, `Message`) with full-text filtering and cursor pagination.
5. **Authorized Date-Filtered Clinical PDF/CSV Exports:** Server-side streamed CSV/PDF generation scoped by `patientId`, date range, and RBAC audit logging.

---

## Current Limitations

- **Clinical Compliance:** Intended strictly as an academic prototype using synthetic data; requires formal regulatory/security audits (HIPAA/DISHA, MFA, key rotation, private encrypted object storage) before real patient use.
- **Medicine Orders:** Manual inventory tracking with immutable `InventoryTransaction` ledger and external pharmacy links only (no in-app purchasing, payments, or courier tracking).
