import { env } from '../config/env.js';

export const DEFAULT_CARE_TIMEZONE = env.careTimezone || 'Asia/Kolkata';

const formatterCache = new Map();

function getFormatter(timeZone) {
  const tz = resolveValidTimeZone(timeZone);
  if (!formatterCache.has(tz)) {
    formatterCache.set(
      tz,
      new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        hourCycle: 'h23',
      })
    );
  }
  return formatterCache.get(tz);
}

export function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() });
    return true;
  } catch {
    return false;
  }
}

export function resolveValidTimeZone(timeZone) {
  if (isValidTimeZone(timeZone)) return timeZone.trim();
  if (isValidTimeZone(DEFAULT_CARE_TIMEZONE)) return DEFAULT_CARE_TIMEZONE;
  return 'Asia/Kolkata';
}

export function isValidDateString(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function isValidTimeString(timeStr) {
  if (typeof timeStr !== 'string' || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return false;
  }
  const [hh, mm] = timeStr.split(':').map(Number);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

export function normalizeAndValidateScheduledTimes(rawTimes) {
  if (!Array.isArray(rawTimes) || rawTimes.length === 0) {
    return { valid: false, error: 'At least one scheduled time is required.' };
  }
  const cleaned = [];
  const seen = new Set();
  for (const item of rawTimes) {
    const t = String(item || '').trim();
    if (!isValidTimeString(t)) {
      return {
        valid: false,
        error: `Invalid scheduled time "${t}". Use valid 24-hour HH:mm values (00:00 to 23:59).`,
      };
    }
    if (seen.has(t)) {
      return {
        valid: false,
        error: `Duplicate scheduled time "${t}" is not permitted.`,
      };
    }
    seen.add(t);
    cleaned.push(t);
  }
  cleaned.sort();
  return { valid: true, times: cleaned };
}

export function getZonedParts(date = new Date(), timeZone = DEFAULT_CARE_TIMEZONE) {
  const safeDate = date instanceof Date ? date : new Date(date);
  const parts = getFormatter(timeZone).formatToParts(safeDate);
  const lookup = {};
  for (const p of parts) {
    if (p.type !== 'literal') lookup[p.type] = p.value;
  }
  const hourNum = Number(lookup.hour) === 24 ? 0 : Number(lookup.hour);
  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    hour: hourNum,
    minute: Number(lookup.minute),
    second: Number(lookup.second),
    dateStr: `${lookup.year}-${lookup.month}-${lookup.day}`,
    timeStr: `${String(hourNum).padStart(2, '0')}:${lookup.minute}`,
  };
}

export function getTodayDateString(date = new Date(), timeZone = DEFAULT_CARE_TIMEZONE) {
  return getZonedParts(date, timeZone).dateStr;
}

export function getCurrentTimeString(date = new Date(), timeZone = DEFAULT_CARE_TIMEZONE) {
  return getZonedParts(date, timeZone).timeStr;
}

export function addDaysToDateString(dateStr, offsetDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getRelativeDateString(
  offsetDays,
  baseDate = new Date(),
  timeZone = DEFAULT_CARE_TIMEZONE
) {
  const baseStr = getTodayDateString(baseDate, timeZone);
  return addDaysToDateString(baseStr, offsetDays);
}

/**
 * Converts a local calendar date (YYYY-MM-DD) + wall time (HH:mm) in a named IANA timezone
 * into an authoritative UTC Date instant, handling midnight boundaries and DST transitions.
 */
export function zonedDateTimeToUtc(
  dateStr,
  timeStr = '09:00',
  timeZone = DEFAULT_CARE_TIMEZONE
) {
  const tz = resolveValidTimeZone(timeZone);
  const safeDate = isValidDateString(dateStr) ? dateStr : getTodayDateString(new Date(), tz);
  const safeTime = isValidTimeString(timeStr) ? timeStr : '09:00';

  const [y, m, d] = safeDate.split('-').map(Number);
  const [hh, mm] = safeTime.split(':').map(Number);

  const desiredWallAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  let candidateUtcMs = desiredWallAsUtc;

  for (let i = 0; i < 3; i += 1) {
    const zoned = getZonedParts(new Date(candidateUtcMs), tz);
    const actualWallAsUtc = Date.UTC(
      zoned.year,
      zoned.month - 1,
      zoned.day,
      zoned.hour,
      zoned.minute,
      0,
      0
    );
    const diffMs = desiredWallAsUtc - actualWallAsUtc;
    if (diffMs === 0) break;
    candidateUtcMs += diffMs;
  }

  return new Date(candidateUtcMs);
}

// Backward-compatible alias that now respects careTimezone instead of host OS timezone
export function combineDateAndTime(
  dateStr,
  timeStr = '09:00',
  timeZone = DEFAULT_CARE_TIMEZONE
) {
  return zonedDateTimeToUtc(dateStr, timeStr, timeZone);
}

export function formatDateTimeInZone(
  dateOrIso,
  timeZone = DEFAULT_CARE_TIMEZONE
) {
  if (!dateOrIso) return 'N/A';
  const dt = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(dt.getTime())) return 'N/A';
  const tz = resolveValidTimeZone(timeZone);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(dt);
}

export function getTimeLabel(timeStr) {
  const hour = Number((timeStr || '09:00').split(':')[0]);
  if (hour < 12) return 'Morning Dose';
  if (hour < 16) return 'Afternoon Dose';
  if (hour < 20) return 'Evening Dose';
  return 'Night Dose';
}

/**
 * Evaluates authoritative schedule eligibility using server UTC time vs scheduledAtUtc.
 */
export function evaluateScheduleState(
  schedule,
  now = new Date(),
  earlyWindowMinutes = env.earlyRecordingWindowMinutes
) {
  const tz = resolveValidTimeZone(schedule.careTimezone);
  const scheduledAtUtc = schedule.scheduledAtUtc
    ? new Date(schedule.scheduledAtUtc)
    : zonedDateTimeToUtc(schedule.scheduledDate, schedule.scheduledTime, tz);

  const nowMs = now.getTime();
  const scheduledMs = scheduledAtUtc.getTime();
  const availableFromMs = scheduledMs - earlyWindowMinutes * 60 * 1000;
  const overdueFromMs = scheduledMs + 5 * 60 * 1000;

  if (!schedule.isActive || schedule.status === 'CANCELLED') {
    return {
      scheduledAtUtc,
      availableFrom: new Date(availableFromMs),
      displayStatus: 'CANCELLED',
      canRecord: false,
      isOverdue: false,
      isUpcoming: false,
      msUntilAvailable: 0,
      reasonUnavailable: 'This scheduled dose has been cancelled.',
    };
  }

  if (schedule.status === 'GIVEN' || schedule.status === 'NOT_GIVEN') {
    return {
      scheduledAtUtc,
      availableFrom: new Date(availableFromMs),
      displayStatus: schedule.status,
      canRecord: false,
      isOverdue: false,
      isUpcoming: false,
      msUntilAvailable: 0,
      reasonUnavailable: 'This scheduled dose has already been recorded.',
    };
  }

  if (schedule.medication && schedule.medication.isActive === false) {
    return {
      scheduledAtUtc,
      availableFrom: new Date(availableFromMs),
      displayStatus: 'CANCELLED',
      canRecord: false,
      isOverdue: false,
      isUpcoming: false,
      msUntilAvailable: 0,
      reasonUnavailable: 'This medication prescription is discontinued.',
    };
  }

  if (nowMs < availableFromMs) {
    return {
      scheduledAtUtc,
      availableFrom: new Date(availableFromMs),
      displayStatus: 'UPCOMING',
      canRecord: false,
      isOverdue: false,
      isUpcoming: true,
      msUntilAvailable: availableFromMs - nowMs,
      reasonUnavailable: `Recording opens ${earlyWindowMinutes} minutes before scheduled dose (${formatDateTimeInZone(new Date(availableFromMs), tz)}).`,
    };
  }

  if (nowMs < scheduledMs) {
    return {
      scheduledAtUtc,
      availableFrom: new Date(availableFromMs),
      displayStatus: 'AVAILABLE',
      canRecord: true,
      isOverdue: false,
      isUpcoming: false,
      msUntilAvailable: 0,
      reasonUnavailable: null,
    };
  }

  if (nowMs < overdueFromMs) {
    return {
      scheduledAtUtc,
      availableFrom: new Date(availableFromMs),
      displayStatus: 'DUE',
      canRecord: true,
      isOverdue: false,
      isUpcoming: false,
      msUntilAvailable: 0,
      reasonUnavailable: null,
    };
  }

  return {
    scheduledAtUtc,
    availableFrom: new Date(availableFromMs),
    displayStatus: 'OVERDUE',
    canRecord: true,
    isOverdue: true,
    isUpcoming: false,
    msUntilAvailable: 0,
    reasonUnavailable: null,
  };
}
