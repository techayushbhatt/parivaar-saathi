# Parivaar Saathi — Family Healthcare and Caregiving Management System

Parivaar Saathi is a full-stack, role-based web application designed to help families, assigned nurses, and patients coordinate daily caregiving, medication schedules, administration records, appointments, care tasks, reminders, complaints, medicine inventory, and care communication.

> **Academic Prototype Disclaimer:** This application is built as an MCA academic prototype using **synthetic data only**. It is **not** a certified medical product or clinical decision-support system. Real-world patient deployment would require regulatory/clinical safety review, HIPAA/DISHA compliance auditing, multi-factor authentication, encrypted object storage, and production infrastructure hardening.

---

## Technology Stack

- **Frontend:** React 18, Vite 5, React Router v6, Tailwind CSS 3, Lucide Icons
- **Backend:** Node.js, Express.js, Zod validation, Multer file uploads, Helmet, CORS, Express Rate Limit, Swagger UI (`/api/docs`)
- **Database & ORM:** SQLite (for local academic development) with **Prisma ORM** and SQL migrations (structured for straightforward PostgreSQL migration)
- **Security:** `bcryptjs` password hashing, DB-backed HTTP-only cookie sessions (`parivaar_sid`), server-side RBAC & resource-level authorization
- **Testing:** Vitest + Supertest (API & RBAC integration tests) and Playwright (end-to-end Chrome browser tests)

---

## Project Structure

```text
PARIVAAR SAATHI/
├── prisma/
│   ├── schema.prisma          # Normalized relational database schema
│   ├── migrations/            # Prisma SQL migrations
│   └── seed.js                # Synthetic academic demo seed script
├── server/
│   ├── config/env.js          # Environment configuration
│   ├── db/prisma.js           # Prisma client singleton
│   ├── docs/openapi.js        # OpenAPI 3.0 specification (/api/docs)
│   ├── middleware/
│   │   ├── auth.js            # Cookie session authentication & role guards
│   │   ├── errorHandler.js    # Centralized JSON error & Zod/Multer handler
│   │   └── upload.js          # Safe JPEG/PNG/WebP Multer upload (5 MB limit)
│   ├── routes/                # Express REST API routers
│   ├── services/              # RBAC resource authorization & activity/notification helpers
│   ├── uploads/               # Protected local upload storage (gitignored)
│   ├── utils/                 # Crypto, dates, custom error classes
│   ├── app.js                 # Express app factory
│   └── index.js               # Server entry point
├── src/
│   ├── components/            # Reusable UI & layout components + CameraCapture
│   ├── context/AppContext.jsx # Authenticated session, toast & accessibility state
│   ├── routes/AppRoutes.jsx   # Protected & role-guarded React Router routes
│   ├── services/apiClient.js  # Fetch API client with credentials & error parsing
│   └── views/                 # Role-based pages (Nurse, Family Member, Patient)
├── tests/api.test.js          # Vitest + Supertest API & RBAC test suite
├── e2e/parivaar-saathi.spec.js# Playwright end-to-end browser tests
├── .env.example               # Example environment variables
└── package.json
```

---

## Prerequisites

- **Node.js** v18+ (tested on Node v24.20.0)
- **npm** v9+
- **Google Chrome** or **Microsoft Edge** (for running Playwright E2E browser tests & live camera testing)

---

## Installation & Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` if `.env` does not already exist:
   ```bash
   copy .env.example .env
   ```
   Update `SESSION_SECRET` before any non-local deployment.

3. **Run database migrations & generate Prisma Client:**
   ```bash
   npx prisma migrate dev
   npx prisma generate
   ```

4. **Seed synthetic demo data:**
   ```bash
   npm run db:seed
   ```

---

## Running the Application

Start both the Express API server (`http://localhost:4000`) and Vite frontend (`http://localhost:3000`) concurrently:

```bash
npm run dev
```

- **Frontend App:** `http://localhost:3000`
- **Backend API Health:** `http://localhost:4000/api/health`
- **Swagger / OpenAPI Docs:** `http://localhost:4000/api/docs`

*(Vite automatically proxies `/api/*` requests to `http://localhost:4000` so HTTP-only cookies work seamlessly in local development.)*

To build the frontend for production:
```bash
npm run build
```

---

## Demonstration Credentials (Synthetic Data Only)

| Role | Name | Email | Password | Access Scope |
| :--- | :--- | :--- | :--- | :--- |
| **Nurse** | Anita Deshmukh | `anita.nurse@parivaarsaathi.demo` | `Nurse@1234` | Assigned to Sharma Family Circle |
| **Nurse** | Vikram Patel | `vikram.nurse@parivaarsaathi.demo` | `Nurse@1234` | Assigned to Nair Family Circle (isolated from Sharma) |
| **Family Member** | Priya Sharma | `priya.family@parivaarsaathi.demo` | `Family@1234` | Sharma Family Circle (`Ramesh`, `Sunita`) |
| **Family Member** | Meera Nair | `meera.family@parivaarsaathi.demo` | `Family@1234` | Nair Family Circle (`Lakshmi`) |
| **Patient** | Ramesh Sharma | `ramesh.patient@parivaarsaathi.demo` | `Patient@1234` | Read-only own records (Sharma Family) |
| **Patient** | Lakshmi Nair | `lakshmi.patient@parivaarsaathi.demo` | `Patient@1234` | Read-only own records (Nair Family) |

### Onboarding Rules
- **Family Members** can self-register on the **Family Register** tab.
- **Patients** and additional **Nurses** cannot publicly self-register; a Family Member generates an invitation code from **My Family** or **Care Team / Nurse**, and the invitee activates their account on the **Accept Invite** tab.

---

## Testing Commands

1. **Backend API & RBAC Integration Tests (Vitest + Supertest):**
   ```bash
   npm test
   ```

2. **End-to-End Browser Tests (Playwright in Chrome):**
   ```bash
   npm run test:e2e
   ```

---

## Free Single-Service Deployment (Render + Neon PostgreSQL)

The repository is configured for **single-service deployment** on Render Free Tier (serving both the built React frontend `dist/` and Express `/api/*` from the same origin so HTTP-only cookies work seamlessly) backed by a free Neon PostgreSQL database (`prisma/schema.postgres.prisma` + `render.yaml`), while keeping local SQLite (`prisma/schema.prisma`) working offline.

1. Push your repository to GitHub.
2. Create a free PostgreSQL database on **https://neon.tech** and copy the `DATABASE_URL`.
3. On **https://render.com**, create a **Blueprint** (auto-reads `render.yaml`) or a **Web Service** with:
   - **Build Command:** `npm install && npm run build:render`
   - **Start Command:** `npm start`
   - **Environment Variables:** `NODE_ENV=production`, `DATABASE_URL=<your-neon-postgres-url>`, `SESSION_SECRET=<random-secret>`

---

## Key Architecture & Clinical Safety Principles

- **Prescription vs. Administration Separation:** Family members maintain prescription-based medication entries (`Medication` + `MedicationSchedule`). Nurses can record dose outcomes (`GIVEN` / `NOT_GIVEN`) in `MedicationRecord` but cannot independently modify prescriptions. Patients have read-only medication access.
- **Supporting Photograph Disclaimer:** Optional camera/uploaded photos are supporting documentation only and are never treated as proof that a patient ingested or swallowed medicine. All photos are served through the authenticated, resource-authorized `/api/attachments/:id` endpoint.
- **Immutable Audit Trail:** Original medication records (`administrationStatus`, `nurseUserId`, `recordedAt`, `reasonIfNotGiven`) are never silently overwritten. Corrections append separate timestamped `RecordAudit` events.
- **Proof History vs. Activity History:** Proof History tracks medication administration documentation, whereas Activity History records broader caregiving and system events.

---

## Current Limitations & Future Scope

- Uses SQLite (`prisma/dev.db`) and local disk file uploads (`server/uploads/`) for academic simplicity; production requires PostgreSQL and private object storage (e.g., S3/GCS).
- Notifications are in-app only (email/SMS gateways are out of scope).
- Messaging uses persistent message-and-reply threads rather than WebSocket real-time chat.
- Medicine Orders provide manual inventory tracking and external pharmacy links without online payment or delivery tracking.
