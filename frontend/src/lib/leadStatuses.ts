import api from '@/services/api';

export const DEFAULT_LEAD_STATUSES = [
  'New',
  'Assigned',
  'Contacted',
  'Interested',
  'Not connected',
  'Not interested',
  'Follow-up',
  'Wrong/invalid number',
  'Converted',
  'Lost',
] as const;

let cachedStatuses: string[] | null = null;
let inflightPromise: Promise<string[]> | null = null;

export async function fetchLeadStatuses(forceRefresh = false): Promise<string[]> {
  if (!forceRefresh && cachedStatuses && cachedStatuses.length > 0) {
    return cachedStatuses;
  }
  if (!forceRefresh && inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = api
    .get('/leads/statuses')
    .then((res) => {
      const list = Array.isArray(res.data?.data)
        ? res.data.data.map((s: any) => String(s?.name || '').trim()).filter(Boolean)
        : [];
      const resolved = list.length > 0 ? list : [...DEFAULT_LEAD_STATUSES];
      cachedStatuses = resolved;
      return resolved;
    })
    .catch(() => [...DEFAULT_LEAD_STATUSES])
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}
