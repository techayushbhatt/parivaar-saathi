export function getTodayDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getRelativeDateString(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return getTodayDateString(d);
}

export function combineDateAndTime(dateStr, timeStr = '09:00') {
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '09:00';
  return new Date(`${dateStr}T${safeTime}:00`);
}

export function getTimeLabel(timeStr) {
  const hour = Number((timeStr || '09:00').split(':')[0]);
  if (hour < 12) return 'Morning Dose';
  if (hour < 16) return 'Afternoon Dose';
  if (hour < 20) return 'Evening Dose';
  return 'Night Dose';
}
