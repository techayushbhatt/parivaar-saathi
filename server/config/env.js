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
};
