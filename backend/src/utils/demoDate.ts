/**
 * Shared Demo Date & Time parsing helper for single entry and bulk Excel imports.
 * Handles Excel serial dates, "10 Dec (4:30 - 5:30 pm)", "9 Dec", "16/12/26", and "YYYY-MM-DD".
 */

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface ParsedDemoDateTime {
  demoDateText: string;
  demoDate: Date | null;
  demoTimeSlot: string | null;
}

export function formatDemoDisplayDate(isoOrDate: Date | string, timeSlot?: string | null): string {
  const isoStr = typeof isoOrDate === 'string' ? isoOrDate.trim() : '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(isoStr)
    ? new Date(`${isoStr}T00:00:00.000Z`)
    : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) {
    return [String(isoOrDate || '').trim(), timeSlot ? `(${timeSlot.trim()})` : ''].filter(Boolean).join(' ');
  }
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(d);
  const cleanSlot = (timeSlot || '').trim();
  return cleanSlot ? `${datePart} (${cleanSlot})` : datePart;
}

function makeUtcDate(year: number, monthIndexZeroBased: number, day: number): Date | null {
  if (monthIndexZeroBased < 0 || monthIndexZeroBased > 11 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, monthIndexZeroBased, day));
  if (
    Number.isNaN(d.getTime()) ||
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== monthIndexZeroBased ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

export function parseDemoDateTime(rawInput: unknown, explicitTimeSlot?: unknown): ParsedDemoDateTime {
  const slotOverride = explicitTimeSlot !== undefined && explicitTimeSlot !== null
    ? String(explicitTimeSlot).trim()
    : '';

  // Handle numeric Excel serial date (e.g. 46366)
  if (typeof rawInput === 'number' && Number.isFinite(rawInput) && rawInput > 20000 && rawInput < 90000) {
    const utcMs = Math.round((rawInput - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      const parsedDate = makeUtcDate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const text = `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
      return {
        demoDateText: slotOverride ? `${text} (${slotOverride})` : text,
        demoDate: parsedDate,
        demoTimeSlot: slotOverride || null,
      };
    }
  }

  if (rawInput instanceof Date && !Number.isNaN(rawInput.getTime())) {
    // Normalize to pure UTC calendar date so sql.Date never shifts by timezone
    const utcDate = makeUtcDate(rawInput.getFullYear(), rawInput.getMonth(), rawInput.getDate());
    return {
      demoDateText: utcDate ? formatDemoDisplayDate(utcDate, slotOverride) : '',
      demoDate: utcDate,
      demoTimeSlot: slotOverride || null,
    };
  }

  const rawText = String(rawInput ?? '').trim();
  if (!rawText) {
    return { demoDateText: '', demoDate: null, demoTimeSlot: slotOverride || null };
  }

  // Extract parenthesized time slot if present, e.g. "10 Dec (4:30 - 5:30 pm)"
  let extractedSlot = slotOverride;
  let datePart = rawText;
  const parenMatch = rawText.match(/^(.*?)\(([^)]+)\)\s*$/);
  if (parenMatch) {
    datePart = parenMatch[1].trim();
    if (!extractedSlot) extractedSlot = parenMatch[2].trim();
  }

  let demoDate: Date | null = null;
  const nowYear = new Date().getFullYear();

  // 1. YYYY-MM-DD
  const ymdMatch = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const d = makeUtcDate(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]));
    if (d) {
      return {
        demoDateText: slotOverride || extractedSlot
          ? formatDemoDisplayDate(d, extractedSlot)
          : formatDemoDisplayDate(d, null),
        demoDate: d,
        demoTimeSlot: extractedSlot || null,
      };
    }
  }

  // 2. DD/MM/YYYY or DD/MM/YY or DD-MM-YYYY or DD-MM-YY
  const dmyMatch = datePart.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    demoDate = makeUtcDate(year, month - 1, day);
  }

  // 3. "10 Dec", "10 Dec 2026", "10-Dec-26", "09-Dec", "Dec 10"
  if (!demoDate) {
    const dayFirst = datePart.match(/^(\d{1,2})[\s\-,]+([A-Za-z]{3,9})(?:[\s\-,]+(\d{2,4}))?/);
    if (dayFirst) {
      const day = Number(dayFirst[1]);
      const mon = MONTH_MAP[dayFirst[2].toLowerCase()];
      let year = dayFirst[3] ? Number(dayFirst[3]) : nowYear;
      if (year < 100) year += 2000;
      if (mon !== undefined) {
        demoDate = makeUtcDate(year, mon, day);
      }
    }
  }

  if (!demoDate) {
    const monFirst = datePart.match(/^([A-Za-z]{3,9})[\s\-,]+(\d{1,2})(?:[\s\-,]+(\d{2,4}))?/);
    if (monFirst) {
      const mon = MONTH_MAP[monFirst[1].toLowerCase()];
      const day = Number(monFirst[2]);
      let year = monFirst[3] ? Number(monFirst[3]) : nowYear;
      if (year < 100) year += 2000;
      if (mon !== undefined) {
        demoDate = makeUtcDate(year, mon, day);
      }
    }
  }

  return {
    demoDateText: rawText,
    demoDate,
    demoTimeSlot: extractedSlot || null,
  };
}
