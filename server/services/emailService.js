import dns from 'dns/promises';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { AppError, ValidationError } from '../utils/errors.js';

const EMAIL_SYNTAX_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  'dispostable.com',
  'fakeinbox.com',
  'getairmail.com',
  'getnada.com',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'maildrop.cc',
  'mailinator.com',
  'mailnesia.com',
  'mintemail.com',
  'mohmal.com',
  'mytemp.email',
  'sharklasers.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempmail.com',
  'tempmailo.com',
  'throwawaymail.com',
  'trashmail.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

const RESERVED_INVALID_TLDS = new Set(['local', 'internal', 'invalid', 'test', 'localhost', 'demo']);

const testOutbox = [];
let cachedTransporter = null;

export function clearTestOutbox() {
  testOutbox.length = 0;
}

export function getLatestTestOtp(email, purpose) {
  const normalized = String(email || '').trim().toLowerCase();
  for (let i = testOutbox.length - 1; i >= 0; i -= 1) {
    const entry = testOutbox[i];
    if (entry.to === normalized && (!purpose || entry.purpose === purpose)) {
      return entry;
    }
  }
  return null;
}

export function isSmtpConfigured() {
  return Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
}

function getTransporter() {
  if (cachedTransporter) {
    return cachedTransporter;
  }
  cachedTransporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.pass,
    },
  });
  return cachedTransporter;
}

export function resetEmailTransporterForTests() {
  cachedTransporter = null;
}

async function lookupMxWithTimeout(domain, timeoutMs = 6000) {
  return Promise.race([
    dns.resolveMx(domain),
    new Promise((_, reject) =>
      setTimeout(() => {
        const err = new Error('DNS MX lookup timed out');
        err.code = 'ETIMEOUT';
        reject(err);
      }, timeoutMs)
    ),
  ]);
}

/**
 * Validates email syntax, rejects disposable/temporary domains,
 * and verifies that the recipient domain has active MX records when enabled.
 */
export async function validateDeliverableEmail(rawEmail, options = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || email.length > 254 || email.includes('..') || !EMAIL_SYNTAX_REGEX.test(email)) {
    throw new ValidationError('Please enter a valid email address.');
  }

  const [, domain] = email.split('@');
  const tld = domain.split('.').pop();

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    throw new ValidationError(
      'Temporary or disposable email addresses are not allowed. Please use a real personal email address.'
    );
  }

  const shouldCheckMx =
    options.checkMx !== undefined ? Boolean(options.checkMx) : env.emailVerifyMx;

  if (!shouldCheckMx) {
    return email;
  }

  if (RESERVED_INVALID_TLDS.has(tld) || domain === 'example.com' || domain === 'example.org' || domain === 'example.net') {
    throw new ValidationError(
      'Please enter a real deliverable email domain (test/reserved domains cannot receive OTP emails).'
    );
  }

  try {
    const mxRecords = await lookupMxWithTimeout(domain);
    const validMx = Array.isArray(mxRecords) && mxRecords.some((rec) => rec.exchange && rec.exchange !== '.');
    if (!validMx) {
      throw new ValidationError(
        `The email domain "${domain}" is not configured to receive emails (no valid MX records found).`
      );
    }
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA' || err?.code === 'ESERVFAIL') {
      throw new ValidationError(
        `The email domain "${domain}" does not appear to accept emails. Please verify your email address.`
      );
    }

    // Fallback to OS DNS lookup if Node c-ares MX query hits a transient Windows timeout/refusal
    try {
      await dns.lookup(domain);
      return email;
    } catch (lookupErr) {
      if (lookupErr?.code === 'ENOTFOUND' || lookupErr?.code === 'ENODATA') {
        throw new ValidationError(
          `The email domain "${domain}" does not appear to accept emails. Please verify your email address.`
        );
      }
      throw new AppError(
        `Could not verify email domain "${domain}" right now. Please check your internet connection and try again.`,
        503,
        'EMAIL_DOMAIN_CHECK_FAILED'
      );
    }
  }

  return email;
}

export async function sendOtpEmail({ to, otp, purpose, recipientName }) {
  const email = String(to || '').trim().toLowerCase();
  const actionLabel =
    purpose === 'RESET_PASSWORD'
      ? 'Password Reset Verification'
      : 'Email Verification for Family Registration';

  if (env.isTest) {
    testOutbox.push({
      to: email,
      otp,
      purpose,
      recipientName: recipientName || null,
      sentAt: new Date().toISOString(),
    });
    return { delivered: true, transport: 'test-outbox' };
  }

  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email OTP delivery is not configured on this server. Add SMTP_USER and SMTP_PASS (such as your Gmail address and 16-character Gmail App Password) to your .env file and restart the backend.',
      503,
      'EMAIL_NOT_CONFIGURED'
    );
  }

  const greeting = recipientName ? `Hello ${recipientName},` : 'Hello,';
  const subject = `${otp} is your Parivaar Saathi verification code`;
  const text = [
    greeting,
    '',
    `Your One-Time Password (OTP) for ${actionLabel} on Parivaar Saathi is:`,
    '',
    `    ${otp}`,
    '',
    'This code expires in 10 minutes. Never share this OTP with anyone.',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="font-size: 18px; font-weight: 700; color: #1d4ed8; margin-bottom: 8px;">Parivaar Saathi</div>
      <div style="font-size: 13px; color: #475569; margin-bottom: 18px;">${actionLabel}</div>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 14px;">${greeting}</p>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 16px;">Use the verification code below to continue:</p>
      <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px; padding: 16px; text-align: center; margin: 0 0 16px;">
        <span style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #1e3a8a;">${otp}</span>
      </div>
      <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 0;">
        This OTP is valid for <strong>10 minutes</strong>. Do not share this code with anyone.
      </p>
    </div>
  `;

  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: env.smtp.from || env.smtp.user,
      to: email,
      subject,
      text,
      html,
    });
    return {
      delivered: true,
      transport: 'smtp',
      messageId: info.messageId,
    };
  } catch (err) {
    throw new AppError(
      `Failed to send verification email via SMTP (${err.message || 'SMTP error'}). Verify SMTP_HOST, SMTP_USER, and SMTP_PASS in .env.`,
      502,
      'EMAIL_DELIVERY_FAILED'
    );
  }
}
