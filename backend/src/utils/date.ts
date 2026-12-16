/**
 * Date utility helpers for safe SQL query parameter binding (IST +05:30 aware for bare dates).
 */

export function parseDateFrom(dateStr: unknown, defaultDaysAgo = 30): Date {
  if (!dateStr || typeof dateStr !== 'string') {
    return new Date(Date.now() - defaultDaysAgo * 24 * 60 * 60 * 1000);
  }
  const s = dateStr.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000+05:30`) : new Date(s);
  return Number.isNaN(d.getTime()) ? new Date(Date.now() - defaultDaysAgo * 24 * 60 * 60 * 1000) : d;
}

export function parseDateTo(dateStr: unknown): Date {
  if (!dateStr || typeof dateStr !== 'string') {
    return new Date();
  }
  const s = dateStr.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T23:59:59.999+05:30`) : new Date(s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
