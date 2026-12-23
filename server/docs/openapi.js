export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Parivaar Saathi REST API',
    version: '1.0.0',
    description:
      'Family Healthcare and Caregiving Management System API (Academic Prototype — Synthetic Data Only). Uses HTTP-only session cookies and server-side RBAC for NURSE, FAMILY_MEMBER, and PATIENT roles.',
  },
  servers: [
    { url: 'http://localhost:4000', description: 'Local Development Server' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'parivaar_sid',
      },
    },
  },
  security: [{ cookieAuth: [] }],
  paths: {
    '/api/health': {
      get: { summary: 'Health check', security: [], responses: { 200: { description: 'Server and DB status' } } },
    },
    '/api/auth/send-otp': {
      post: {
        summary: 'Validate deliverable email and send 6-digit verification OTP via SMTP',
        security: [],
        responses: {
          200: { description: 'OTP sent to recipient email' },
          400: { description: 'Invalid, disposable, or undeliverable email domain' },
          429: { description: 'Cooldown or rate limit active' },
          503: { description: 'SMTP credentials not configured' },
        },
      },
    },
    '/api/auth/verify-otp': {
      post: {
        summary: 'Verify a 6-digit email OTP before completing registration or password reset',
        security: [],
        responses: { 200: { description: 'OTP verified' }, 400: { description: 'Invalid or expired OTP' } },
      },
    },
    '/api/auth/forgot-password/reset': {
      post: {
        summary: 'Reset password using a verified RESET_PASSWORD email OTP',
        security: [],
        responses: { 200: { description: 'Password reset' }, 400: { description: 'Invalid or expired OTP' } },
      },
    },
    '/api/auth/register': {
      post: {
        summary: 'Register a new Family Member account with verified email OTP',
        security: [],
        responses: { 201: { description: 'Family member registered & session cookie set' }, 403: { description: 'Public nurse/patient registration blocked' } },
      },
    },
    '/api/auth/login': {
      post: {
        summary: 'Authenticate user and set HTTP-only session cookie',
        security: [],
        responses: { 200: { description: 'Authenticated' }, 401: { description: 'Invalid credentials' } },
      },
    },
    '/api/auth/logout': {
      post: { summary: 'Invalidate session and clear cookie', responses: { 200: { description: 'Signed out' } } },
    },
    '/api/auth/invitations': {
      post: { summary: 'Family member creates invitation code for Patient or Nurse', responses: { 201: { description: 'Invitation created' } } },
    },
    '/api/auth/accept-invite': {
      post: { summary: 'Accept Patient or Nurse invitation code', security: [], responses: { 201: { description: 'Account created and signed in' } } },
    },
    '/api/users/me': {
      get: { summary: 'Get authenticated user profile', responses: { 200: { description: 'Current user' } } },
      patch: { summary: 'Update profile and preferences', responses: { 200: { description: 'Updated user' } } },
    },
    '/api/users/me/deactivate': {
      post: { summary: 'Deactivate current account while preserving care history', responses: { 200: { description: 'Account deactivated' } } },
    },
    '/api/vitals': {
      get: { summary: 'List patient vital readings', responses: { 200: { description: 'Vitals list' } } },
      post: { summary: 'Record patient vitals (BP, Blood Sugar, Pulse, SpO2, Temp)', responses: { 201: { description: 'Vital recorded' } } },
    },
    '/api/dashboard': {
      get: { summary: 'Role-specific dashboard summary metrics and lists', responses: { 200: { description: 'Dashboard data' } } },
    },
    '/api/families': {
      get: { summary: 'List authorized families', responses: { 200: { description: 'Families list' } } },
      post: { summary: 'Create family profile', responses: { 201: { description: 'Family created' } } },
    },
    '/api/families/{id}': {
      get: { summary: 'Get authorized family details', responses: { 200: { description: 'Family details' } } },
      patch: { summary: 'Update family details (Family Member only)', responses: { 200: { description: 'Family updated' } } },
    },
    '/api/families/{id}/nurse-assignments': {
      post: { summary: 'Assign a nurse to a family', responses: { 201: { description: 'Assignment created' } } },
    },
    '/api/nurse/assignments': {
      get: { summary: 'Get nurse assigned families and history', responses: { 200: { description: 'Nurse assignments' } } },
    },
    '/api/patients': {
      get: { summary: 'List authorized patients', responses: { 200: { description: 'Patients list' } } },
      post: { summary: 'Create patient in family (Family Member only)', responses: { 201: { description: 'Patient created' } } },
    },
    '/api/patients/{id}': {
      get: { summary: 'Get full 7-section patient profile', responses: { 200: { description: 'Patient profile' } } },
      patch: { summary: 'Update patient profile', responses: { 200: { description: 'Patient updated' } } },
    },
    '/api/medications': {
      get: { summary: 'List medications and upcoming/overdue schedules', responses: { 200: { description: 'Medications and schedules' } } },
    },
    '/api/patients/{id}/medications': {
      get: { summary: 'Get patient medications', responses: { 200: { description: 'Patient medications' } } },
      post: { summary: 'Add prescribed medication and schedules (Family Member only)', responses: { 201: { description: 'Medication created' } } },
    },
    '/api/medications/{id}': {
      patch: { summary: 'Update or discontinue medication (Family Member only)', responses: { 200: { description: 'Medication updated' } } },
    },
    '/api/medication-records': {
      get: { summary: 'List Proof History medication administration records', responses: { 200: { description: 'Medication records' } } },
      post: { summary: 'Record Given/Not Given dose with optional supporting photo (Nurse only)', responses: { 201: { description: 'Record saved' } } },
    },
    '/api/medication-records/{id}': {
      get: { summary: 'Get single medication record with audit trail', responses: { 200: { description: 'Medication record' } } },
    },
    '/api/medication-records/{id}/corrections': {
      post: { summary: 'Append audit correction/review event without overwriting original record', responses: { 201: { description: 'Audit logged' } } },
    },
    '/api/attachments/{id}': {
      get: { summary: 'Download authorized medication record attachment', responses: { 200: { description: 'Image file stream' }, 403: { description: 'Forbidden' } } },
    },
    '/api/care-tasks': {
      get: { summary: 'List care tasks', responses: { 200: { description: 'Care tasks' } } },
      post: { summary: 'Create care task', responses: { 201: { description: 'Care task created' } } },
    },
    '/api/care-tasks/{id}': {
      patch: { summary: 'Update care task status or details', responses: { 200: { description: 'Care task updated' } } },
    },
    '/api/appointments': {
      get: { summary: 'List appointments', responses: { 200: { description: 'Appointments' } } },
      post: { summary: 'Create appointment', responses: { 201: { description: 'Appointment created' } } },
    },
    '/api/appointments/{id}': {
      get: { summary: 'Get appointment details', responses: { 200: { description: 'Appointment' } } },
      patch: { summary: 'Update appointment status or details', responses: { 200: { description: 'Appointment updated' } } },
    },
    '/api/complaints': {
      get: { summary: 'List complaints', responses: { 200: { description: 'Complaints' } } },
      post: { summary: 'Submit complaint', responses: { 201: { description: 'Complaint submitted' } } },
    },
    '/api/complaints/{id}': {
      patch: { summary: 'Update complaint progress status', responses: { 200: { description: 'Complaint updated' } } },
    },
    '/api/reminders': {
      get: { summary: 'List care reminders', responses: { 200: { description: 'Reminders' } } },
      post: { summary: 'Create care reminder', responses: { 201: { description: 'Reminder created' } } },
    },
    '/api/reminders/{id}': {
      patch: { summary: 'Update or toggle reminder completion', responses: { 200: { description: 'Reminder updated' } } },
    },
    '/api/notifications': {
      get: { summary: 'List user notifications', responses: { 200: { description: 'Notifications' } } },
    },
    '/api/events': {
      get: { summary: 'Authenticated Server-Sent Events (SSE) stream for live care-team sync & missed-event recovery', responses: { 200: { description: 'text/event-stream' } } },
    },
    '/api/reminders/{scheduleId}/acknowledge': {
      post: { summary: 'Acknowledge an active overdue medication reminder without falsely recording administration', responses: { 200: { description: 'Reminder acknowledged' } } },
    },
    '/api/notifications/{id}/read': {
      patch: { summary: 'Mark notification as read', responses: { 200: { description: 'Notification read' } } },
    },
    '/api/activity-logs': {
      get: { summary: 'List Activity History logs', responses: { 200: { description: 'Activity logs' } } },
    },
    '/api/conversations': {
      get: { summary: 'List user conversations', responses: { 200: { description: 'Conversations' } } },
      post: { summary: 'Start conversation with initial message', responses: { 201: { description: 'Conversation created' } } },
    },
    '/api/messages': {
      get: { summary: 'List messages for conversationId', responses: { 200: { description: 'Messages' } } },
      post: { summary: 'Send reply message in conversation', responses: { 201: { description: 'Message sent' } } },
    },
    '/api/reports': {
      get: { summary: 'Generate structured healthcare summary reports for authorized patients', responses: { 200: { description: 'Patient reports' } } },
    },
    '/api/inventory': {
      get: { summary: 'List medicine inventory items', responses: { 200: { description: 'Inventory items' } } },
      post: { summary: 'Add medicine inventory item', responses: { 201: { description: 'Inventory item added' } } },
    },
    '/api/inventory/{id}': {
      patch: { summary: 'Update medicine stock count or details', responses: { 200: { description: 'Inventory updated' } } },
    },
  },
};
