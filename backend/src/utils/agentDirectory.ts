export interface CanonicalAgentEntry {
  name: string;
  ext?: string;
  phone?: string;
  userId?: string;
  agentId?: string;
  email?: string;
  didNumber?: string;
  isOnline?: boolean;
}

export function getLast10Digits(val?: string | null): string {
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function normalizeAgentWhitespace(val?: string | null): string {
  return String(val || '').trim().replace(/\s+/g, ' ');
}

export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const clean = normalizeAgentWhitespace(fullName);
  if (!clean) return { firstName: '', lastName: '' };
  const parts = clean.split(' ');
  const firstName = parts[0] || '';
  const lastName = parts.slice(1).join(' ');
  return { firstName, lastName };
}

/**
 * Strip portal transfer annotations and parenthetical durations before splitting agent lists.
 * Example: "09217708811   Transferred to Isha (10 Min, 33 Secs)" -> "09217708811 Transferred to Isha"
 */
export function stripPortalDurationAndTransferNoise(raw: string): string {
  return String(raw || '')
    // Remove full "(10 Min, 33 Secs)" or "(7 Secs)" or unclosed "(10 Min" duration tails
    .replace(/\(\s*\d+\s*(?:hr|hrs|hour|hours|min|mins|minute|minutes|sec|secs|second|seconds)[^)]*\)?/gi, ' ')
    // Remove orphan closing fragment like "33 Secs)" left by prior comma splits
    .replace(/\b\d+\s*(?:hr|hrs|hour|hours|min|mins|minute|minutes|sec|secs|second|seconds)\s*\)?/gi, ' ')
    .replace(/\bTransfer\s+Missed\b/gi, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDurationGarbageToken(raw: string): boolean {
  const s = normalizeAgentWhitespace(raw).replace(/[()]/g, '');
  if (!s) return true;
  if (/^\d+\s*(?:hr|hrs|hour|hours|min|mins|minute|minutes|sec|secs|second|seconds)?$/i.test(s) && s.length < 7 && !/^\d{3,10}$/.test(s)) {
    return true;
  }
  if (/^(?:transfer\s*missed|transferred\s*to|none|null|undefined|-+)$/i.test(s)) return true;
  return false;
}

/**
 * Parse a portal agent segment such as "Chanchal Transferred to Isha (10 Min, 33 Secs)" into clean names.
 */
export function extractAgentNamesFromToken(raw: string): Array<{ name: string; transferredAway: boolean }> {
  const cleaned = stripPortalDurationAndTransferNoise(raw);
  if (!cleaned || isDurationGarbageToken(cleaned)) return [];

  if (/\btransferred\s+to\b/i.test(cleaned)) {
    const parts = cleaned
      .split(/\btransferred\s+to\b/i)
      .map((p) => normalizeAgentWhitespace(p))
      .filter((p) => p && !isDurationGarbageToken(p));
    if (parts.length === 0) return [];
    const lastIdx = parts.length - 1;
    const result: Array<{ name: string; transferredAway: boolean }> = [];
    for (let i = 0; i < parts.length; i++) {
      const partName = parts[i];
      // If self-transfer ("Chanchal Transferred to Chanchal"), collapse to final active attempt
      if (i < lastIdx && partName.toLowerCase() === parts[lastIdx].toLowerCase()) continue;
      result.push({ name: partName, transferredAway: i < lastIdx });
    }
    return result;
  }

  return [{ name: cleaned, transferredAway: false }];
}

/**
 * Resolve a raw agent name/extension/phone (including historical aliases like "Isha studycafe",
 * "09773844877", "Chanchal Transfer Missed", etc.) to a single canonical IVR/CRM directory entry.
 */
export function canonicalizeAgentCandidate<T extends CanonicalAgentEntry>(
  raw: { name?: string | null; ext?: string | null; phone?: string | null },
  directoryList: T[]
): T | null {
  if (!directoryList || directoryList.length === 0) return null;

  const rawExt = String(raw.ext || '').trim().replace(/^u/i, '');
  const rawPhone10 = getLast10Digits(raw.phone);

  // 1. Match by extension (exact or 3-digit suffix)
  if (rawExt) {
    const exactExt = directoryList.find((e) => e.ext && e.ext.trim() === rawExt);
    if (exactExt) return exactExt;
    const digitsExt = rawExt.replace(/\D/g, '');
    if (digitsExt.length >= 3) {
      const suffixMatches = directoryList.filter(
        (e) => e.ext && e.ext.replace(/\D/g, '').slice(-3) === digitsExt.slice(-3)
      );
      if (suffixMatches.length === 1) return suffixMatches[0];
    }
  }

  // 2. Match by explicit phone
  if (rawPhone10.length >= 7) {
    const phoneMatch = directoryList.find((e) => e.phone && getLast10Digits(e.phone) === rawPhone10);
    if (phoneMatch) return phoneMatch;
  }

  // 3. Extract clean agent tokens (handle "X Transferred to Y", "X Transfer Missed", durations)
  const extracted = extractAgentNamesFromToken(String(raw.name || ''));
  const candidateName = extracted.length > 0 ? extracted[extracted.length - 1].name : normalizeAgentWhitespace(raw.name);
  if (!candidateName || isDurationGarbageToken(candidateName)) return null;

  // Check if candidateName itself is a phone number or extension
  const nameDigits = candidateName.replace(/\D/g, '');
  if (/^[\d+\-\s()]{3,16}$/.test(candidateName)) {
    const byExtFromName = directoryList.find((e) => e.ext && e.ext.trim() === nameDigits);
    if (byExtFromName) return byExtFromName;
    const p10 = getLast10Digits(nameDigits);
    if (p10.length >= 7) {
      const byPhoneFromName = directoryList.find((e) => e.phone && getLast10Digits(e.phone) === p10);
      if (byPhoneFromName) return byPhoneFromName;
    }
    return null;
  }

  const lower = candidateName.toLowerCase();
  // Exact name match
  const exactName = directoryList.find((e) => normalizeAgentWhitespace(e.name).toLowerCase() === lower);
  if (exactName) return exactName;

  // Strip historical "studycafe" / "study cafe" suffix (e.g., "Isha studycafe" -> "Isha", "Siddhant studycafe" -> "Siddhant")
  const strippedBrand = lower.replace(/\s+study\s*cafe$/i, '').trim();
  if (strippedBrand && strippedBrand !== lower) {
    const brandMatch = directoryList.find((e) => normalizeAgentWhitespace(e.name).toLowerCase() === strippedBrand);
    if (brandMatch) return brandMatch;
  }

  // Match unique first-token match either way:
  // e.g. "Isha kumari" / "Chanchal Sharma" -> "Isha" / "Chanchal", AND "Rahul" -> "Rahul patel"
  const firstWord = strippedBrand.split(' ')[0];
  if (firstWord && firstWord.length >= 3) {
    const firstMatches = directoryList.filter((e) => {
      const dirFirst = normalizeAgentWhitespace(e.name).toLowerCase().split(' ')[0];
      return dirFirst === firstWord;
    });
    if (firstMatches.length === 1) return firstMatches[0];
  }

  // Unique 1-character typo match on full token (e.g., "Shiddhant" -> "Siddhant")
  if (firstWord.length >= 5 && !strippedBrand.includes(' ')) {
    const lev = (a: string, b: string): number => {
      const m = a.length;
      const n = b.length;
      const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
      for (let i = 1; i <= m; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= n; j++) {
          const tmp = dp[j];
          dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
          prev = tmp;
        }
      }
      return dp[n];
    };
    const typoMatches = directoryList.filter((e) => {
      const dirFirst = normalizeAgentWhitespace(e.name).toLowerCase().split(' ')[0];
      return Math.abs(dirFirst.length - firstWord.length) <= 1 && lev(dirFirst, firstWord) === 1;
    });
    if (typoMatches.length === 1) return typoMatches[0];
  }

  return null;
}
