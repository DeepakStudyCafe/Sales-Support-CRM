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
import { canonicalizeAgentCandidate } from '../utils/agentDirectory';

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
    expect(extractCallStatusBadgeText('<span class="badge callstatus" data-id="1">New</span>')).toBe('New');
  });

  it('uses fast unfiltered portal pagination when date range exceeds 4 days or searchByDate times out', async () => {
    const axios = require('axios');
    const { ivrPortalSyncService } = require('../integrations/ivrPortalSync.service');
    const credsSpy = jest.spyOn(ivrPortalSyncService, 'getCredentials').mockResolvedValue({
      url: 'https://ivr.example.test',
      email: 'ops@example.test',
      password: 'secret',
      configured: true,
    });
    const authSpy = jest.spyOn(ivrPortalSyncService, 'authenticate').mockResolvedValue({
      url: 'https://ivr.example.test',
      cookieHeader: 'ci_session=abc',
    });

    const postMock = jest.spyOn(axios, 'post').mockImplementation(async (url: unknown, body: unknown) => {
      const u = String(url);
      const b = String(body || '');
      if (u.endsWith('/call_logs/ajaxdata')) {
        expect(b).not.toContain('searchByDate=');
        return {
          status: 200,
          data: {
            iTotalDisplayRecords: 1,
            aaData: [
              {
                caller_id: '<a data-caller="+919876543210">+919876543210</a>',
                last_flow_name: 'Technical queries <span class="showFlowDetails"></span>',
                status: 'Call <span style="color:green;">ANSWERED</span> by Chanchal',
                call_time: '05:58pm 05 December 2026',
                call_status: '<span class="badge callstatus" data-id="20200001" data-remark="ok">GST Enquiry</span>',
                call_duration: '45 Secs',
                total_ivr_duration: '12 Secs',
                total_ringing_duration: '8 Secs',
                total_call_duration: '65 Secs',
                disconnected_by: 'customer',
                recording: '<audio src="https://calls2.ivrsolutions.in/monitor/test.wav"></audio>',
              },
            ],
          },
        };
      }
      if (u.endsWith('/call_logs/ajaxdata_outgoing')) {
        expect(b).not.toContain('searchByDate=');
        return {
          status: 200,
          data: {
            iTotalDisplayRecords: 1,
            aaData: [
              {
                caller_id: 'Isha',
                outgoing_ext: '<a data-caller="09718790509">09718790509</a>',
                status: '<span style="color:red;">Missed</span>',
                call_time: '02:36pm 05 December 2026',
                call_status: '<span class="badge callstatus" data-id="20200002" data-remark="retry later">Demo</span>',
                call_duration: '0 Secs',
                ring_duration: '5 Secs',
                disconnected_by: 'agent',
                recording: '<audio src="https://calls2.ivrsolutions.in/monitor/out.wav"></audio>',
              },
            ],
          },
        };
      }
      if (u.endsWith('/call_logs/c2cexport_logs')) {
        expect(b).toBe('');
        return {
          status: 200,
          data: [
            {
              caller_id: '08900059691',
              agent: 'Chanchal',
              agent_status: 'Answered',
              client_status: 'Answered',
              call_time: '05-12-2026 18:50',
              call_status: '<span class="badge callstatus" data-id="1400001" data-remark="c2c note">Sales enquiry</span>',
              customer_ring_duration_sec: 11,
              customer_call_duration_sec: 41,
              total_duration_sec: 52,
              disconnected_by: 'customer',
            },
            {
              caller_id: '09320956419',
              agent: 'Isha',
              agent_status: 'Missed',
              client_status: '',
              call_time: '14-12-2026 22:18',
              call_status: '<span class="badge callstatus" data-id="1346045" data-remark="">New</span>',
              customer_ring_duration_sec: 0,
              customer_call_duration_sec: 0,
              total_duration_sec: 0,
              disconnected_by: '-',
            },
          ],
        };
      }
      return { status: 200, data: {} };
    });

    const map = await ivrPortalSyncService.fetchPortalCallLogs({
      fromDate: '2026-12-01',
      toDate: '2026-12-14',
      maxRows: 500,
    });

    expect(map.get('20200001')).toMatchObject({
      callFlowName: 'Technical queries',
      noteStatus: 'GST Enquiry',
      ivrDuration: 12,
      ringDuration: 8,
      answerDuration: 45,
      disconnectedBy: 'customer',
      recordingUrl: 'https://calls2.ivrsolutions.in/monitor/test.wav',
    });
    expect(map.get('20200002')).toMatchObject({
      direction: 'outbound',
      noteStatus: 'Demo',
      remark: 'retry later',
      ringDuration: 5,
      recordingUrl: 'https://calls2.ivrsolutions.in/monitor/out.wav',
    });
    expect(map.get('1400001')).toMatchObject({
      isClick2Call: true,
      noteStatus: 'Sales enquiry',
      ringDuration: 11,
      answerDuration: 41,
      disconnectedBy: 'customer',
    });
    expect(map.get('1346045')?.callTimeIso).toBeNull();
    expect(map.get('1346045')?.disconnectedBy).toBeNull();

    postMock.mockRestore();
    authSpy.mockRestore();
    credsSpy.mockRestore();
  });

  it('strips portal transfer suffixes and duration clauses without splitting (10 Min, 33 Secs)', () => {
    const t1 = parseStatusHtml(
      'Call <span style="color:green;">ANSWERED</span> by Chanchal   Transfer Missed',
      'inbound'
    );
    expect(t1.dialedAgents).toEqual([{ agentName: 'Chanchal', answered: true }]);

    const t2 = parseStatusHtml(
      'Call <span style="color:green;">ANSWERED</span> by Chanchal   Transferred to Chanchal   (7 Secs)',
      'inbound'
    );
    expect(t2.dialedAgents).toEqual([{ agentName: 'Chanchal', answered: true }]);

    const t3 = parseStatusHtml(
      'Call <span style="color:green;">ANSWERED</span> by 09217708811   Transferred to Isha (10 Min, 33 Secs)',
      'inbound'
    );
    expect(t3.dialedAgents).toEqual([
      { agentName: '09217708811', answered: false },
      { agentName: 'Isha', answered: true },
    ]);
  });

  it('canonicalizes legacy agent names, extensions, and phone numbers against the live IVR directory', () => {
    const dir = [
      { name: 'Study Cafe', ext: '1989101', phone: '8860779306' },
      { name: 'Rahul patel', ext: '1989102', phone: '9958890577' },
      { name: 'Siddhant', ext: '1989103', phone: '9773844877' },
      { name: 'Isha', ext: '1989104', phone: '9218192466' },
      { name: 'Chanchal', ext: '1989105', phone: '9217700443' },
    ];

    expect(canonicalizeAgentCandidate({ name: 'Isha studycafe' }, dir)?.name).toBe('Isha');
    expect(canonicalizeAgentCandidate({ name: 'Isha kumari' }, dir)?.name).toBe('Isha');
    expect(canonicalizeAgentCandidate({ name: 'Siddhant studycafe' }, dir)?.name).toBe('Siddhant');
    expect(canonicalizeAgentCandidate({ name: 'Shiddhant' }, dir)?.name).toBe('Siddhant');
    expect(canonicalizeAgentCandidate({ name: 'Chanchal Sharma' }, dir)?.name).toBe('Chanchal');
    expect(canonicalizeAgentCandidate({ name: 'Rahul' }, dir)?.name).toBe('Rahul patel');
    expect(canonicalizeAgentCandidate({ name: '09773844877' }, dir)?.name).toBe('Siddhant');
    expect(canonicalizeAgentCandidate({ name: '09218192466' }, dir)?.name).toBe('Isha');
    expect(canonicalizeAgentCandidate({ name: 'Chanchal   Transfer Missed' }, dir)?.name).toBe('Chanchal');
    expect(canonicalizeAgentCandidate({ name: '33 Secs)' }, dir)).toBeNull();
    expect(canonicalizeAgentCandidate({ name: '09217708811' }, dir)).toBeNull();
    expect(canonicalizeAgentCandidate({ name: 'Deepak studycafe' }, dir)).toBeNull();
  });
});
