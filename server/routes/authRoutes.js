import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { env } from '../config/env.js';
import { requireAuth, sanitizeUser } from '../middleware/auth.js';
import { logActivity } from '../services/activityService.js';
import {
  generateInviteCode,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../utils/crypto.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  asyncHandler,
} from '../utils/errors.js';

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 200 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please try again in 15 minutes.',
    },
  },
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  role: z.string().optional(),
  familyName: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().max(80).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const acceptInviteSchema = z.object({
  code: z.string().trim().min(4, 'Invitation code is required'),
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  qualification: z.string().trim().max(120).optional(),
  specialization: z.string().trim().max(120).optional(),
  licenseNumber: z.string().trim().max(60).optional(),
});

function setSessionCookie(res, rawToken, expiresAt) {
  res.cookie(env.sessionCookieName, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    path: '/',
    expires: expiresAt,
  });
}

async function createSessionForUser(res, userId) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
    },
  });

  setSessionCookie(res, rawToken, expiresAt);
}

async function loadFullUser(userId) {
  return prisma.user.findUnique({
    where: { id: userId },
    include: {
      nurseProfile: true,
      familyProfile: true,
      patientProfile: true,
    },
  });
}

// POST /api/auth/register — Family Member self-registration only
router.post(
  '/auth/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const parsed = registerSchema.parse(req.body);

    if (parsed.role && parsed.role !== 'FAMILY_MEMBER') {
      if (parsed.role === 'NURSE') {
        throw new ForbiddenError(
          'Nurse accounts cannot be publicly self-registered. Request an authorized invitation.'
        );
      }
      throw new ForbiddenError(
        'Only Family Member accounts can self-register. Patients must accept a family invitation.'
      );
    }

    const existing = await prisma.user.findUnique({ where: { email: parsed.email } });
    if (existing) {
      throw new ConflictError('An account with this email already exists.');
    }

    const passwordHash = await hashPassword(parsed.password);
    const familyCode = generateInviteCode('FAM');
    const derivedFamilyName =
      parsed.familyName || `${parsed.name.split(' ')[0]}'s Family Circle`;

    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: parsed.name,
          email: parsed.email,
          passwordHash,
          role: 'FAMILY_MEMBER',
          phone: parsed.phone || null,
        },
      });

      const family = await tx.familyProfile.create({
        data: {
          userId: user.id,
          familyName: derivedFamilyName,
          familyCode,
          city: parsed.city || null,
        },
      });

      await logActivity(
        {
          userId: user.id,
          familyId: family.id,
          actionType: 'FAMILY_REGISTERED',
          entityType: 'FamilyProfile',
          entityId: family.id,
          summary: `${user.name} registered and created ${family.familyName}.`,
        },
        tx
      );

      return user;
    });

    await createSessionForUser(res, createdUser.id);
    const fullUser = await loadFullUser(createdUser.id);

    res.status(201).json({
      success: true,
      data: {
        user: sanitizeUser(fullUser),
      },
    });
  })
);

// POST /api/auth/login
router.post(
  '/auth/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        nurseProfile: true,
        familyProfile: true,
        patientProfile: true,
      },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    if (!user.isActive) {
      throw new ForbiddenError('This account has been deactivated. Contact support.');
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    await createSessionForUser(res, user.id);

    res.json({
      success: true,
      data: {
        user: sanitizeUser(user),
      },
    });
  })
);

// POST /api/auth/logout
router.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[env.sessionCookieName];
    if (rawToken) {
      const tokenHash = hashToken(rawToken);
      await prisma.session.deleteMany({ where: { tokenHash } });
    }
    res.clearCookie(env.sessionCookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProd,
      path: '/',
    });
    res.json({ success: true, message: 'Signed out successfully.' });
  })
);

// POST /api/auth/invitations — Create invitation for Patient or Nurse (Family Member only)
router.post(
  '/auth/invitations',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user.role !== 'FAMILY_MEMBER') {
      throw new ForbiddenError('Only Family Members can send care invitations.');
    }

    const schema = z.object({
      email: z.string().trim().email('Valid email required').toLowerCase(),
      role: z.enum(['PATIENT', 'NURSE']),
      patientId: z.string().optional(),
    });

    const parsed = schema.parse(req.body);
    const familyId = req.user.familyProfile?.id;
    if (!familyId) {
      throw new ValidationError('No family profile associated with your account.');
    }

    const existingUser = await prisma.user.findUnique({ where: { email: parsed.email } });
    if (existingUser) {
      throw new ConflictError('A user with this email already exists.');
    }

    if (parsed.role === 'PATIENT') {
      if (!parsed.patientId) {
        throw new ValidationError('Patient ID is required when inviting a patient.');
      }
      const link = await prisma.familyPatient.findUnique({
        where: { familyId_patientId: { familyId, patientId: parsed.patientId } },
        include: { patient: true },
      });
      if (!link || !link.isActive) {
        throw new ForbiddenError('Patient does not belong to your family.');
      }
      if (link.patient.userId) {
        throw new ConflictError('This patient already has an active user account.');
      }
    }

    const rawToken = generateOpaqueToken(16);
    const code = generateInviteCode(parsed.role === 'NURSE' ? 'NUR' : 'PAT');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invitation = await prisma.invitation.create({
      data: {
        email: parsed.email,
        role: parsed.role,
        familyId,
        patientId: parsed.patientId || null,
        tokenHash: hashToken(rawToken),
        code,
        invitedByUserId: req.user.id,
        expiresAt,
      },
    });

    await logActivity({
      userId: req.user.id,
      familyId,
      patientId: parsed.patientId || null,
      actionType: 'INVITATION_CREATED',
      entityType: 'Invitation',
      entityId: invitation.id,
      summary: `Created ${parsed.role.toLowerCase()} invitation for ${parsed.email}.`,
    });

    res.status(201).json({
      success: true,
      data: {
        invitation: {
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          code: invitation.code,
          expiresAt: invitation.expiresAt,
        },
      },
    });
  })
);

// GET /api/auth/invitations/:code — Check invite validity before accepting
router.get(
  '/auth/invitations/:code',
  asyncHandler(async (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const invitation = await prisma.invitation.findUnique({
      where: { code },
    });

    if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date()) {
      throw new NotFoundError('Invitation code is invalid, already used, or expired.');
    }

    const family = invitation.familyId
      ? await prisma.familyProfile.findUnique({
          where: { id: invitation.familyId },
          select: { familyName: true },
        })
      : null;

    res.json({
      success: true,
      data: {
        email: invitation.email,
        role: invitation.role,
        familyName: family?.familyName || null,
        expiresAt: invitation.expiresAt,
      },
    });
  })
);

// POST /api/auth/accept-invite — Patient or Nurse completes invited account setup
router.post(
  '/auth/accept-invite',
  authLimiter,
  asyncHandler(async (req, res) => {
    const parsed = acceptInviteSchema.parse(req.body);
    const code = parsed.code.toUpperCase();

    const invitation = await prisma.invitation.findUnique({ where: { code } });
    if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date()) {
      throw new ValidationError('Invitation code is invalid, already used, or expired.');
    }

    const existing = await prisma.user.findUnique({ where: { email: invitation.email } });
    if (existing) {
      throw new ConflictError('An account with this email already exists.');
    }

    const passwordHash = await hashPassword(parsed.password);

    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: parsed.name,
          email: invitation.email,
          passwordHash,
          role: invitation.role,
          phone: parsed.phone || null,
        },
      });

      if (invitation.role === 'PATIENT' && invitation.patientId) {
        await tx.patientProfile.update({
          where: { id: invitation.patientId },
          data: { userId: user.id },
        });
      }

      if (invitation.role === 'NURSE') {
        const nurseProfile = await tx.nurseProfile.create({
          data: {
            userId: user.id,
            qualification: parsed.qualification || 'Registered Nurse (RN)',
            specialization: parsed.specialization || 'Home & Geriatric Care',
            licenseNumber: parsed.licenseNumber || null,
          },
        });
        if (invitation.familyId) {
          await tx.nurseAssignment.create({
            data: {
              nurseId: nurseProfile.id,
              familyId: invitation.familyId,
              assignedByUserId: invitation.invitedByUserId,
              status: 'ACTIVE',
              shiftLabel: 'Day Shift',
            },
          });
        }
      }

      await tx.invitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      });

      await logActivity(
        {
          userId: user.id,
          familyId: invitation.familyId,
          patientId: invitation.patientId,
          actionType: 'INVITATION_ACCEPTED',
          entityType: 'User',
          entityId: user.id,
          summary: `${user.name} accepted ${invitation.role.toLowerCase()} invitation.`,
        },
        tx
      );

      return user;
    });

    await createSessionForUser(res, createdUser.id);
    const fullUser = await loadFullUser(createdUser.id);

    res.status(201).json({
      success: true,
      data: {
        user: sanitizeUser(fullUser),
      },
    });
  })
);

// GET /api/users/me
router.get(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const fullUser = await loadFullUser(req.user.id);
    res.json({
      success: true,
      data: {
        user: sanitizeUser(fullUser),
      },
    });
  })
);

// PATCH /api/users/me — Update user profile, settings & preferences
router.patch(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      phone: z.string().trim().max(30).optional().nullable(),
      preferences: z.record(z.any()).optional(),
      nurseProfile: z
        .object({
          qualification: z.string().max(120).optional(),
          specialization: z.string().max(120).optional(),
          shiftPreference: z.string().max(60).optional(),
          licenseNumber: z.string().max(60).optional(),
          bio: z.string().max(500).optional(),
          isAvailable: z.boolean().optional(),
        })
        .optional(),
      familyProfile: z
        .object({
          familyName: z.string().min(2).max(120).optional(),
          address: z.string().max(250).optional(),
          city: z.string().max(80).optional(),
          emergencyNotes: z.string().max(500).optional(),
        })
        .optional(),
      patientEmergencyContact: z
        .object({
          emergencyContactName: z.string().max(100).optional(),
          emergencyContactRelation: z.string().max(60).optional(),
          emergencyContactPhone: z.string().max(30).optional(),
        })
        .optional(),
    });

    const parsed = schema.parse(req.body);

    const existingUser = await prisma.user.findUnique({ where: { id: req.user.id } });
    let mergedPrefs = {};
    try {
      mergedPrefs = JSON.parse(existingUser.preferences || '{}');
    } catch {
      mergedPrefs = {};
    }
    if (parsed.preferences) {
      mergedPrefs = { ...mergedPrefs, ...parsed.preferences };
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user.id },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.preferences !== undefined
            ? { preferences: JSON.stringify(mergedPrefs) }
            : {}),
        },
      });

      if (req.user.role === 'NURSE' && parsed.nurseProfile && req.user.nurseProfile) {
        await tx.nurseProfile.update({
          where: { id: req.user.nurseProfile.id },
          data: parsed.nurseProfile,
        });
      }

      if (
        req.user.role === 'FAMILY_MEMBER' &&
        parsed.familyProfile &&
        req.user.familyProfile
      ) {
        await tx.familyProfile.update({
          where: { id: req.user.familyProfile.id },
          data: parsed.familyProfile,
        });
      }

      if (
        req.user.role === 'PATIENT' &&
        parsed.patientEmergencyContact &&
        req.user.patientProfile
      ) {
        await tx.patientProfile.update({
          where: { id: req.user.patientProfile.id },
          data: parsed.patientEmergencyContact,
        });
      }
    });

    const updated = await loadFullUser(req.user.id);
    res.json({
      success: true,
      data: {
        user: sanitizeUser(updated),
      },
    });
  })
);

// POST /api/users/me/password — Change password securely
router.post(
  '/users/me/password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1, 'Current password is required'),
      newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
    });
    const { currentPassword, newPassword } = schema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const valid = await verifyPassword(currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    const passwordHash = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: req.user.id },
      data: { passwordHash },
    });

    res.json({ success: true, message: 'Password updated successfully.' });
  })
);

export default router;
