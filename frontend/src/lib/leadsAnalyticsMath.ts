export interface LeadsSummaryData {
  total: number;
  worked: number;
  converted: number;
  interested: number;
  lost: number;
  unassigned: number;
  with_remarks: number;
  without_remarks: number;
  total_remarks_logged: number;
  min_date?: string | null;
  max_date?: string | null;
}

export interface LeadStatusBreakdownItem {
  status: string;
  total: number;
  withRemarks: number;
}

export interface LeadAgentBreakdownItem {
  id: string;
  name: string;
  total: number;
  worked: number;
  interested: number;
  converted: number;
  lost: number;
  totalRemarksLogged: number;
  statusCounts: Record<string, number>;
}

export interface LeadDimensionItem {
  name: string;
  total: number;
  worked: number;
  interested: number;
  converted: number;
  lost?: number;
}

export interface LeadPriorityItem {
  priority: string;
  total: number;
  worked: number;
  interested: number;
  converted: number;
}

export interface LeadDateItem {
  isoDate: string;
  label: string;
  total: number;
  worked: number;
  converted: number;
  interested: number;
  contacted: number;
  lost: number;
}

export interface LeadHourItem {
  hour: number;
  hourSlot: string;
  total: number;
  worked: number;
  interested: number;
  converted: number;
}

/**
 * Computes percentage rounded to 1 decimal place cleanly without floating-point noise or NaN.
 */
export function calcPct(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

export function sumDimensionTotals<T extends { total: number; worked?: number; interested?: number; converted?: number; lost?: number }>(
  rows: T[]
) {
  return rows.reduce(
    (acc, row) => ({
      total: acc.total + Number(row.total || 0),
      worked: acc.worked + Number(row.worked || 0),
      interested: acc.interested + Number(row.interested || 0),
      converted: acc.converted + Number(row.converted || 0),
      lost: acc.lost + Number(row.lost || 0),
    }),
    { total: 0, worked: 0, interested: 0, converted: 0, lost: 0 }
  );
}

export function computeAgentStatusMatrixTotals(
  agents: LeadAgentBreakdownItem[],
  statuses: string[]
) {
  const statusTotals: Record<string, number> = {};
  for (const st of statuses) {
    statusTotals[st] = 0;
  }

  let grandTotal = 0;
  let totalWorked = 0;
  let totalInterested = 0;
  let totalConverted = 0;
  let totalLost = 0;
  let totalRemarksLogged = 0;

  for (const agent of agents) {
    grandTotal += Number(agent.total || 0);
    totalWorked += Number(agent.worked || 0);
    totalInterested += Number(agent.interested || 0);
    totalConverted += Number(agent.converted || 0);
    totalLost += Number(agent.lost || 0);
    totalRemarksLogged += Number(agent.totalRemarksLogged || 0);
    for (const st of statuses) {
      statusTotals[st] += Number(agent.statusCounts?.[st] || 0);
    }
  }

  return {
    grandTotal,
    totalWorked,
    totalUnworked: Math.max(0, grandTotal - totalWorked),
    totalInterested,
    totalConverted,
    totalLost,
    totalRemarksLogged,
    statusTotals,
    workedPct: calcPct(totalWorked, grandTotal),
    convPct: calcPct(totalConverted, grandTotal),
  };
}
