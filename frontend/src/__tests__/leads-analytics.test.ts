import {
  calcPct,
  sumDimensionTotals,
  computeAgentStatusMatrixTotals,
  type LeadAgentBreakdownItem,
} from '../lib/leadsAnalyticsMath';

describe('Leads Analytics Calculation Helpers', () => {
  it('computes percentages cleanly and handles zero or invalid denominators safely', () => {
    expect(calcPct(0, 0)).toBe(0);
    expect(calcPct(5, 0)).toBe(0);
    expect(calcPct(1, 3)).toBe(33.3);
    expect(calcPct(2, 3)).toBe(66.7);
    expect(calcPct(25, 100)).toBe(25);
    expect(calcPct(NaN, 10)).toBe(0);
  });

  it('aggregates agent & status matrix column totals identically to grandTotal', () => {
    const statuses = ['New', 'Contacted', 'Interested', 'Converted', 'Lost'];
    const agents: LeadAgentBreakdownItem[] = [
      {
        id: 'u1',
        name: 'Mahima Gupta',
        total: 12,
        worked: 9,
        interested: 4,
        converted: 3,
        lost: 2,
        totalRemarksLogged: 18,
        statusCounts: { New: 3, Contacted: 2, Interested: 4, Converted: 3, Lost: 0 },
      },
      {
        id: 'u2',
        name: 'Sunita Kumari',
        total: 8,
        worked: 6,
        interested: 2,
        converted: 1,
        lost: 1,
        totalRemarksLogged: 11,
        statusCounts: { New: 2, Contacted: 2, Interested: 2, Converted: 1, Lost: 1 },
      },
      {
        id: 'unassigned',
        name: 'Unassigned',
        total: 5,
        worked: 0,
        interested: 0,
        converted: 0,
        lost: 0,
        totalRemarksLogged: 0,
        statusCounts: { New: 5 },
      },
    ];

    const totals = computeAgentStatusMatrixTotals(agents, statuses);
    expect(totals.grandTotal).toBe(25);
    expect(totals.totalWorked).toBe(15);
    expect(totals.totalUnworked).toBe(10);
    expect(totals.totalInterested).toBe(6);
    expect(totals.totalConverted).toBe(4);
    expect(totals.totalLost).toBe(3);
    expect(totals.totalRemarksLogged).toBe(29);
    expect(totals.workedPct).toBe(60);
    expect(totals.convPct).toBe(16);
    expect(totals.statusTotals).toEqual({
      New: 10,
      Contacted: 4,
      Interested: 6,
      Converted: 4,
      Lost: 1,
    });

    const sumStatusColumns = Object.values(totals.statusTotals).reduce((a, b) => a + b, 0);
    expect(sumStatusColumns).toBe(totals.grandTotal);
  });

  it('aggregates batch, source, and date totals accurately', () => {
    const batches = [
      { name: 'Batch A', total: 14, worked: 10, interested: 4, converted: 2, lost: 1 },
      { name: 'Batch B', total: 6, worked: 5, interested: 2, converted: 2, lost: 0 },
    ];
    expect(sumDimensionTotals(batches)).toEqual({
      total: 20,
      worked: 15,
      interested: 6,
      converted: 4,
      lost: 1,
    });
  });
});
