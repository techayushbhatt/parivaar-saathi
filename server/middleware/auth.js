import prisma from '../db/prisma.js';
import { env } from '../config/env.js';
import { hashToken } from '../utils/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, familyMemberships, ...safe } = user;
  let parsedPrefs = {};
  try {
    parsedPrefs = typeof safe.preferences === 'string' ? JSON.parse(safe.preferences || '{}') : safe.preferences || {};
  } catch {
    parsedPrefs = {};
  }
  const resolvedFamilyProfile =
    safe.familyProfile || familyMemberships?.[0]?.family || null;

  return {
    ...safe,
    familyProfile: resolvedFamilyProfile,
    preferences: parsedPrefs,
  };
}

export async function requireAuth(req, res, next) {
  try {
    const rawToken = req.cookies?.[env.sessionCookieName];
    if (!rawToken) {
      throw new UnauthorizedError('Authentication required. Please sign in.');
    }

    const tokenHash = hashToken(rawToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            nurseProfile: true,
            familyProfile: true,
            patientProfile: true,
            familyMemberships: {
              where: { isActive: true },
              include: { family: true },
            },
          },
        },
      },
    });

    if (!session || session.expiresAt <= new Date()) {
      if (session) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
      }
      res.clearCookie(env.sessionCookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.isProd,
        path: '/',
      });
      throw new UnauthorizedError('Your session has expired. Please sign in again.');
    }

    if (!session.user || !session.user.isActive) {
      throw new UnauthorizedError('User account is inactive or unavailable.');
    }

    req.user = sanitizeUser(session.user);
    req.sessionId = session.id;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required.'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(`Access denied. Required role: ${allowedRoles.join(' or ')}.`)
      );
    }
    return next();
  };
}
