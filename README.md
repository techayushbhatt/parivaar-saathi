# Parivaar Saathi — Family Healthcare & Caregiving Management System

**Parivaar Saathi** is a full-stack, role-based web application designed to help **Family Members**, **Nurses**, and **Patients** coordinate everyday healthcare, medication schedules, dose administration documentation, care tasks, medical appointments, reminders, complaints, medicine inventory, and care-team communication in one unified portal.

> **Academic Prototype Disclaimer:** Parivaar Saathi is developed as an MCA academic prototype using synthetic data only. It is **not** a certified medical device or HIPAA/DISHA-audited clinical system. Production clinical deployment would require regulatory and safety review, multi-factor authentication, and encrypted cloud object storage.

---

## Live Architecture & Key Highlights

- **Split-Screen SaaS Landing & Authentication:** Responsive product introduction alongside a 3-tab authentication card (**Sign In**, **Family Register**, **Accept Invite**).
- **Strict Role-Based Access Control (RBAC):** Server-side authorization across `FAMILY_MEMBER`, `NURSE`, and `PATIENT` roles with cross-family and cross-patient isolation.
- **Medication Scheduling & Live Camera Documentation:**
  - Family members maintain prescribed medicines (`Medication`) and auto-generated dose slots (`MedicationSchedule`).
  - Nurses record `GIVEN` or `NOT_GIVEN` outcomes (mandatory reason required for `NOT_GIVEN`) with optional notes and live webcam capture (`navigator.mediaDevices.getUserMedia()`) or image upload fallback (`JPEG`/`PNG`/`WebP`, max `5 MB`).
  - Supporting photos are stored privately in `server/uploads/` and served exclusively via authenticated, resource-authorized `GET /api/attachments/:id`.
- **Immutable Audit Trail & Separated Histories:**
  - **Proof History** preserves original medication administration records (`administrationStatus`, `nurseUserId`, `recordedAt`, `reasonIfNotGiven`) permanently; corrections append separate timestamped `RecordAudit` events (`NEEDS_REVIEW` / `STATUS_REVIEW`).
  - **Activity History** tracks broader caregiving events (patient updates, nurse assignments, care tasks, appointments, complaints, inventory) separately from Proof History.
- **Appearance & Accessibility Preferences:** Instant and database-persisted **Light / Dark Mode**, text size options (`16px`, `17px`, `19px`), and **High Contrast Borders**.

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
- **Dashboard:** Assigned family count, patient count, due/overdue doses, upcoming care tasks, appointments, recent records, and alerts.
- **My Families:** View actively assigned families and assignment history; switch active family context without logging out.
- **Care Schedule:** List and Calendar views with filters (family, patient, date, status); create tasks and update progress (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`).
- **Medications & Recording:** Read-only prescription view + 9-step Medication Recording modal (`Given` / `Not Given`, mandatory reason, notes, live `CameraCapture` or file upload).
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
│   ├── migrations/
│   │   └── 20261212091123_init/migration.sql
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
│   │   └── communicationInventoryRoutes.js # Conversations, messages, reports & inventory
│   ├── services/
│   │   ├── activityService.js         # ActivityLog & care-team Notification helpers
│   │   └── authorizationService.js    # Resource-level RBAC enforcement helpers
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
├── tests/api.test.js                  # Vitest + Supertest API & RBAC tests (14 cases)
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

## Database Schema (20 Relational Models)

Defined in [prisma/schema.prisma](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/prisma/schema.prisma) and mirrored for PostgreSQL in [prisma/schema.postgres.prisma](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/prisma/schema.postgres.prisma):

- **Auth & Onboarding:** `User`, `Session`, `Invitation`
- **Profiles & Relationships:** `NurseProfile`, `FamilyProfile`, `PatientProfile`, `FamilyPatient`, `NurseAssignment`
- **Medication & Auditing:** `Medication`, `MedicationSchedule`, `MedicationRecord`, `RecordAttachment`, `RecordAudit`
- **Care Coordination & Communication:** `CareTask`, `Appointment`, `Complaint`, `Reminder`, `Notification`, `ActivityLog`, `Conversation`, `ConversationParticipant`, `Message`, `MedicineInventory`

---

## REST API Overview

Full interactive documentation is available at `http://localhost:4000/api/docs` (raw spec at `/api/docs.json`).

| Area | Endpoints |
| :--- | :--- |
| **Auth & Profile** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/invitations`, `GET /api/auth/invitations/:code`, `POST /api/auth/accept-invite`, `GET/PATCH /api/users/me`, `POST /api/users/me/password` |
| **Families & Nurses** | `GET/POST /api/families`, `GET/PATCH /api/families/:id`, `GET /api/nurses`, `POST /api/families/:id/nurse-assignments`, `PATCH /api/families/:id/nurse-assignments/:assignmentId`, `GET /api/nurse/assignments` |
| **Patients** | `GET/POST /api/patients`, `GET/PATCH /api/patients/:id` |
| **Medications & Proof** | `GET /api/medications`, `GET/POST /api/patients/:id/medications`, `PATCH /api/medications/:id`, `GET/POST /api/medication-records`, `GET /api/medication-records/:id`, `POST /api/medication-records/:id/corrections`, `GET /api/attachments/:id` |
| **Care & Visits** | `GET/POST /api/care-tasks`, `PATCH /api/care-tasks/:id`, `GET/POST /api/appointments`, `GET/PATCH /api/appointments/:id` |
| **Alerts & History** | `GET/POST /api/complaints`, `PATCH /api/complaints/:id`, `GET/POST /api/reminders`, `PATCH /api/reminders/:id`, `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`, `GET /api/activity-logs`, `GET /api/dashboard` |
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

## Testing & Verification

1. **Backend API & RBAC Integration Suite (Vitest + Supertest):**
   ```powershell
   npm test
   ```
   Verifies authentication, session invalidation, onboarding restrictions, cross-family/patient isolation, prescription vs. administration RBAC, mandatory `NOT_GIVEN` reasons, photo upload validation, protected attachments, immutable `RecordAudit` corrections, and messaging permissions.

2. **End-to-End Browser Suite (Playwright):**
   ```powershell
   npm run test:e2e
   ```
   Covers landing/auth responsiveness, Family Member onboarding & prescription flows, Nurse live `CameraCapture` + `Not Given` + Proof/Activity History, Patient read-only guards, Settings Light/Dark mode persistence, and camera permission-denied error handling.
   *(To run in Microsoft Edge: `$env:PW_CHANNEL='msedge'; npx playwright test`.)*

3. **Production Frontend Build:**
   ```powershell
   npm run build
   ```

---

## Single-Service Cloud Deployment (Render + Neon PostgreSQL)

This project is pre-configured via [render.yaml](file:///c:/Users/techa/OneDrive/Desktop/PARIVAAR%20SAATHI/render.yaml) to deploy **both the built React frontend (`dist/`) and the Express API on a single Render Free Web Service**, eliminating cross-origin cookie issues while keeping local SQLite development intact.

1. Push your code to GitHub.
2. Create a free PostgreSQL database on **https://neon.tech** and copy its `DATABASE_URL`.
3. On **https://render.com**, choose **New + → Blueprint** and connect your repository:
   - **Build Command:** `npm install --include=dev && npm run build:render`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Environment Variables:** `NODE_ENV=production`, `DATABASE_URL=<neon-postgresql-url>`, `SESSION_SECRET=<auto-generated>`, `SESSION_COOKIE_NAME=parivaar_sid`, `SESSION_TTL_HOURS=72`

---

## Current Limitations & Future Scope

- **Storage:** Local/Render disk uploads (`server/uploads/`) are ephemeral on Render Free Tier; production deployments should integrate private cloud object storage (e.g., S3 or GCS).
- **Notifications & Messaging:** Notifications are in-app only (no SMS/email gateway), and messaging uses persistent message-and-reply threads rather than WebSocket real-time chat.
- **Medicine Orders:** Manual inventory tracking and external pharmacy links only (no integrated checkout, payments, or delivery tracking).
- **Clinical Compliance:** Intended strictly as an academic prototype; requires formal security, privacy, and medical compliance audits before real patient use.
