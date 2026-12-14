jest.mock('../config/database', () => ({
  getPool: () => {
    throw new Error('Database not initialized in unit tests');
  },
  sql: {},
}));

import {
  decodeHtmlEntities,
  parseDurationTextToSeconds,
  parseStatusHtml,
  parsePortalCallTime,
  extractCallStatusBadgeText,
} from '../integrations/ivrPortalSync.service';

describe('ivrPortalSync parsers', () => {
  it('decodes HTML entities in remarks and flow names', () => {
    expect(decodeHtmlEntities('installation &amp; course-related queries')).toBe(
      'installation & course-related queries'
    );
    expect(decodeHtmlEntities('tally on cloud &gt; guide him')).toBe('tally on cloud > guide him');
  });

  it('parses human duration strings into exact seconds', () => {
    expect(parseDurationTextToSeconds('27 Secs')).toBe(27);
    expect(parseDurationTextToSeconds('1 Min, 32 Secs')).toBe(92);
    expect(parseDurationTextToSeconds('2 Min, 3 Secs')).toBe(123);
    expect(parseDurationTextToSeconds('0 Secs')).toBe(0);
    expect(parseDurationTextToSeconds('')).toBeNull();
  });

  it('parses multi-agent HTML status preserving <del> missed agents in exact ring order', () => {
    const res1 = parseStatusHtml(
      'Call <span style="color:green;">ANSWERED</span>  by <a href="javascript:void(0)"><del>Isha</del>, Rahul patel</a>',
      'inbound'
    );
    expect(res1.outcome).toBe('answered');
    expect(res1.dialedAgents).toEqual([
      { agentName: 'Isha', answered: false },
      { agentName: 'Rahul patel', answered: true },
    ]);

    const res2 = parseStatusHtml(
      'Call <span style="color:red;">Missed</span> by <a href="javascript:void(0)"><del>Isha</del>, <del>Rahul patel</del></a>',
      'inbound'
    );
    expect(res2.outcome).toBe('missed');
    expect(res2.dialedAgents).toEqual([
      { agentName: 'Isha', answered: false },
      { agentName: 'Rahul patel', answered: false },
    ]);

    const res3 = parseStatusHtml(
      'Call <span style="color:orange;">Managed by IVR</span>',
      'inbound'
    );
    expect(res3.outcome).toBe('managedbyivr');
    expect(res3.dialedAgents).toEqual([]);
  });

  it('parses portal IST call time string into valid ISO timestamp', () => {
    const iso = parsePortalCallTime('05:58pm 14 December');
    expect(iso).toBeTruthy();
    const dt = new Date(iso!);
    expect(Number.isNaN(dt.getTime())).toBe(false);
  });

  it('extracts note status badge cleanly even when data-remark contains raw > characters', () => {
    const html =
      '<span class="badge badge-pill badge-warning callstatus" data-id="20602251" data-remark="tally on cloud > guide him to install">Technical enquiry</span><small class="callremarktext">tally on cloud > guide</small>';
    expect(extractCallStatusBadgeText(html)).toBe('Technical enquiry');
    expect(extractCallStatusBadgeText('<span class="badge callstatus" data-id="1">New</span>')).toBeNull();
  });
});
