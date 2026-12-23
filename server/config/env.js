import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

const isTest = process.env.NODE_ENV === 'test';

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isTest,
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  clientOrigin:
    process.env.CLIENT_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000',
  sessionSecret: process.env.SESSION_SECRET || 'parivaar-saathi-dev-secret-change-in-prod',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'parivaar_sid',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 72),
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'server/uploads'),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
  careTimezone: (process.env.CARE_TIMEZONE || 'Asia/Kolkata').trim(),
  earlyRecordingWindowMinutes: Number(process.env.EARLY_RECORDING_WINDOW_MINUTES || 10),
  defaultScheduleHorizonDays: Number(process.env.DEFAULT_SCHEDULE_HORIZON_DAYS || 14),
  reminderIntervalMinutes: Number(process.env.REMINDER_INTERVAL_MINUTES || 5),
  reminderEscalationThreshold: Number(process.env.REMINDER_ESCALATION_THRESHOLD || 3),
  reminderMaxAlerts: Number(process.env.REMINDER_MAX_ALERTS || 6),
  backgroundWorkerIntervalMs: Number(process.env.BACKGROUND_WORKER_INTERVAL_MS || 30000),
  enableBackgroundWorkers:
    process.env.ENABLE_BACKGROUND_WORKERS !== undefined
      ? process.env.ENABLE_BACKGROUND_WORKERS === 'true'
      : !isTest,
  emailVerifyMx: isTest ? false : process.env.EMAIL_VERIFY_MX !== 'false',
  brevoApiKey: (process.env.BREVO_API_KEY || '').trim(),
  resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
  senderEmail: (process.env.SENDER_EMAIL || '').trim(),
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from:
      (process.env.SMTP_FROM || '').trim() ||
      ((process.env.SMTP_USER || '').trim()
        ? `Parivaar Saathi <${process.env.SMTP_USER.trim()}>`
        : ''),
  },
};
