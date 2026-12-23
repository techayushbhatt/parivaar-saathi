export const DEFAULT_CARE_TIMEZONE = 'Asia/Kolkata';

export function resolveCareTimezone(userOrFamily) {
  return (
    userOrFamily?.preferences?.timezone ||
    userOrFamily?.careTimezone ||
    DEFAULT_CARE_TIMEZONE
  );
}

export function formatCareDateTime(value, timeZone = DEFAULT_CARE_TIMEZONE) {
  if (!value) return 'N/A';
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return 'N/A';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    }).format(dt);
  } catch {
    return dt.toLocaleString();
  }
}

export function formatCareDate(value, timeZone = DEFAULT_CARE_TIMEZONE) {
  if (!value) return 'N/A';
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }).format(dt);
  } catch {
    return dt.toLocaleDateString();
  }
}

export function getTodayCareDateString(timeZone = DEFAULT_CARE_TIMEZONE, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return date.toISOString().split('T')[0];
  }
}

export function formatDurationShort(ms) {
  if (!ms || ms <= 0) return 'Available now';
  const totalSec = Math.ceil(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `Opens in ${days}d ${hours}h`;
  if (hours > 0) return `Opens in ${hours}h ${mins}m`;
  if (mins > 0) return `Opens in ${mins}m ${secs}s`;
  return `Opens in ${secs}s`;
}
