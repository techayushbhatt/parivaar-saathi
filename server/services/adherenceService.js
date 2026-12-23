import prisma from '../db/prisma.js';
import { getRelativeDateString, getTodayDateString, resolveValidTimeZone, zonedDateTimeToUtc } from '../utils/dates.js';

export const REPORTING_PERIODS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  all: null,
};

/**
 * Resolves the authoritative effective outcome of a MedicationRecord without modifying
 * the preserved original record fields.
 */
export function getEffectiveRecordOutcome(record) {
  if (!record) return null;
  if (record.effectiveStatus) {
    return record.effectiveStatus;
  }
  const corrections = (record.audits || []).filter(
    (a) => a.actionType === 'CORRECTION' && a.correctedStatus
  );
  if (corrections.length > 0) {
    return corrections[corrections.length - 1].correctedStatus;
  }
  return record.administrationStatus;
}

/**
 * Computes full adherence statistics over an explicit reporting period using complete DB queries
 * (never truncated to 25 preview rows):
 * - Excludes future PENDING doses (not yet due) and CANCELLED doses from the denominator.
 * - Includes GIVEN, NOT_GIVEN (using authoritative effectiveStatus after corrections), and
 *   unresolved OVERDUE / MISSED doses.
 * - Returns adherenceRate = null ('N/A') when applicable denominator is 0.
 */
export async function computePatientAdherence(
  patientId,
  { period = '30d', timeZone = 'Asia/Kolkata', now = new Date() } = {}
) {
  const tz = resolveValidTimeZone(timeZone);
  const days = REPORTING_PERIODS[period] !== undefined ? REPORTING_PERIODS[period] : 30;
  const todayStr = getTodayDateString(now, tz);
  const periodStartStr = days ? getRelativeDateString(-(days - 1), now, tz) : null;

  const scheduleWhere = {
    patientId,
    ...(periodStartStr ? { scheduledDate: { gte: periodStartStr, lte: todayStr } } : { scheduledDate: { lte: todayStr } }),
  };

  const [schedules, unscheduledRecords] = await Promise.all([
    prisma.medicationSchedule.findMany({
      where: scheduleWhere,
      include: {
        record: {
          include: {
            audits: { orderBy: { createdAt: 'asc' } },
          },
        },
        medication: { select: { isActive: true } },
      },
    }),
    prisma.medicationRecord.findMany({
      where: {
        patientId,
        scheduleId: null,
        ...(days
          ? {
              scheduledAt: {
                gte: zonedDateTimeToUtc(periodStartStr, '00:00', tz),
                lte: now,
              },
            }
          : {}),
      },
      include: {
        audits: { orderBy: { createdAt: 'asc' } },
      },
    }),
  ]);

  let givenCount = 0;
  let notGivenCount = 0;
  let unresolvedOverdueCount = 0;
  let pendingUpcomingCount = 0;
  let cancelledCount = 0;

  for (const s of schedules) {
    if (s.status === 'CANCELLED' || !s.isActive) {
      cancelledCount += 1;
      continue;
    }

    if (s.record) {
      const effective = getEffectiveRecordOutcome(s.record);
      if (effective === 'GIVEN') givenCount += 1;
      else notGivenCount += 1;
      continue;
    }

    const schedUtc = s.scheduledAtUtc
      ? new Date(s.scheduledAtUtc)
      : zonedDateTimeToUtc(s.scheduledDate, s.scheduledTime, tz);

    if (s.status === 'MISSED' || (s.status === 'PENDING' && now.getTime() > schedUtc.getTime())) {
      unresolvedOverdueCount += 1;
    } else if (s.status === 'PENDING') {
      pendingUpcomingCount += 1;
    }
  }

  for (const rec of unscheduledRecords) {
    const effective = getEffectiveRecordOutcome(rec);
    if (effective === 'GIVEN') givenCount += 1;
    else notGivenCount += 1;
  }

  const numerator = givenCount;
  const denominator = givenCount + notGivenCount + unresolvedOverdueCount;
  const adherenceRate = denominator > 0 ? Math.round((numerator / denominator) * 100) : null;

  return {
    period: days ? `Last ${days} days` : 'All time',
    periodKey: period,
    periodStartDate: periodStartStr,
    periodEndDate: todayStr,
    numerator,
    denominator,
    adherenceRate,
    adherenceDisplay: adherenceRate === null ? 'N/A' : `${adherenceRate}%`,
    breakdown: {
      givenCount,
      notGivenCount,
      unresolvedOverdueCount,
      pendingUpcomingCount,
      cancelledCount,
    },
  };
}
