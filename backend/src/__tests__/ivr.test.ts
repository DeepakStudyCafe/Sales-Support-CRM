jest.mock('../config/database', () => ({
  getPool: () => {
    throw new Error('Database not initialized in unit tests');
  },
  sql: {},
}));

import axios from 'axios';
import crypto from 'crypto';
import { IVRService } from '../integrations/ivr.service';
import { matchProviderAgentToCrmUsers } from '../routes/ivr.routes';
import {
  isDestinationAllowedByConfig,
  verifyWebhookSignatureOrSecret,
  inferWebhookCallStatus,
  buildCallsTotalDurationSql,
  buildCallHistoryFilter,
} from '../routes/calls.routes';
import { CallsColumnSupport } from '../config/ivrSchema';
import { resolveCallAgentUserId, resolveDialedAgents } from '../jobs/ivrSync.job';
import {
  isWithinCallingWindow,
  enqueueCampaignDialJob,
  verifyCampaignQueueConnectivity,
  initializeCampaignWorker,
  closeCampaignWorker,
  getCampaignWorkerStatus,
} from '../jobs/campaign.worker';
import * as redisConfig from '../config/redis';
import * as queueSetup from '../jobs/queue.setup';

describe('IVR Solutions Telephony Service', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should detect unconfigured state when environment tokens are missing', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: '',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });

    const result = await service.initiateClickToCall({
      agentExtension: '101',
      did: '01140005000',
      customerPhone: '+91 98765 43210',
    });

    expect(result.success).toBe(false);
    expect(result.message).toContain('IVR integration not configured');
  });

  it('should sanitize destination telephone numbers correctly', () => {
    const rawNumber1 = '+91 98765-43210';
    const clean1 = rawNumber1.replace(/\D/g, '').replace(/^91/, '');
    expect(clean1).toBe('9876543210');

    const rawNumber2 = '09876543210';
    const clean2 = rawNumber2.replace(/\D/g, '').replace(/^0/, '');
    expect(clean2).toBe('9876543210');
  });

  it('should reject HTTP 200 responses that contain provider-level error bodies', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });

    jest.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      data: { status: 'error', message: 'Invalid DID configuration' },
    });
    jest.spyOn(axios, 'get').mockResolvedValue({
      status: 200,
      data: { status: 400, message: 'Call rejected by carrier' },
    });

    const c2cRes = await service.initiateClickToCall({
      agentExtension: '101',
      customerPhone: '9876543210',
    });
    expect(c2cRes.success).toBe(false);

    const ccRes = await service.initiateClickConnect({
      firstPhone: '9876543210',
      secondPhone: '9811122233',
      did: '01140005000',
      mode: 'single',
    });
    expect(ccRes.success).toBe(false);
  });

  it('should detect valid connectivity quickly via lightweight GET /api/get_agents', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });

    jest.spyOn(axios, 'get').mockResolvedValue({
      status: 200,
      data: { status: 200, data: [{ agent_id: 1, ext_no: '101', name: 'Agent A' }] },
    });
    const postSpy = jest.spyOn(axios, 'post');

    const conn = await service.testConnection();
    expect(conn.connected).toBe(true);
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('should treat 405 No records found in testConnection fallback as authenticated connectivity', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });

    jest.spyOn(axios, 'get').mockRejectedValue({
      response: { status: 404, data: { message: 'Not Found' } },
    });
    jest.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      data: { status: 405, message: 'No records found' },
    });

    const conn = await service.testConnection();
    expect(conn.connected).toBe(true);
  });

  it('should report disconnected immediately when testConnection receives Token Invalid', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'invalid_tok_1234',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });

    jest.spyOn(axios, 'get').mockRejectedValue({
      response: { status: 401, data: { status: 401, message: 'Token Invalid' } },
    });
    const postSpy = jest.spyOn(axios, 'post');

    const conn = await service.testConnection();
    expect(conn.connected).toBe(false);
    expect(conn.message).toContain('Invalid IVR Solutions API Token');
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('should parse both /api/get_dids string arrays and /ivrappv2/get_dids object metadata cleanly', async () => {
    const service = new IVRService();

    const parsedStrings = service.parseDidResponse({
      status: 200,
      dids: ['+918048799844', '+918044475918'],
    });
    expect(parsedStrings).toHaveLength(2);
    expect(parsedStrings[0].did_number).toBe('+918048799844');
    expect(parsedStrings[1].did_number).toBe('+918044475918');

    const parsedV2 = service.parseDidResponse({
      status: true,
      data: {
        dids: [
          {
            did_no: '+918048799844',
            did_alias: 'Support Line',
            settings: [
              {
                working_hours_flow: '15929',
                non_working_flow: '15974',
                break_hours: '15973',
                holiday_flow: '16127',
              },
            ],
          },
        ],
      },
    });
    expect(parsedV2).toHaveLength(1);
    expect(parsedV2[0].did_number).toBe('+918048799844');
    expect(parsedV2[0].did_alias).toBe('Support Line');
    expect(parsedV2[0].working_hours_flow).toBe('15929');
    expect(parsedV2[0].non_working_flow).toBe('15974');
    expect(parsedV2[0].break_hours_flow).toBe('15973');
    expect(parsedV2[0].holiday_flow).toBe('16127');

    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });
    jest.spyOn(axios, 'post').mockImplementation(async (url: string) => {
      if (url.endsWith('/ivrappv2/get_dids')) {
        return {
          status: 200,
          data: {
            status: true,
            data: {
              dids: [
                {
                  did_no: '+918048799844',
                  did_alias: null,
                  settings: [{ working_hours_flow: '15929', non_working_flow: '15974' }],
                },
              ],
            },
          },
        };
      }
      return {
        status: 200,
        data: { status: 200, dids: ['+918048799844', '+918044475918'] },
      };
    });

    const mergedDids = await service.getDids();
    expect(mergedDids).toHaveLength(2);
    expect(mergedDids[0].did_number).toBe('+918048799844');
    expect(mergedDids[0].working_hours_flow).toBe('15929');
    expect(mergedDids[1].did_number).toBe('+918044475918');
  });

  it('should match provider agents by existing link, phone, or unique name without overwriting existing associations', () => {
    const crmUsers = [
      { id: 'u1', first_name: 'Riya', last_name: 'Sen', email: 'riya@crm.local', phone: '9876543210', ivr_agent_id: 'A1', ivr_extension: '101' },
      { id: 'u2', first_name: 'Amit', last_name: 'Patel', email: 'amit@crm.local', phone: '+91 99887-76655', ivr_agent_id: null, ivr_extension: null },
      { id: 'u3', first_name: 'Neha', last_name: 'Verma', email: 'neha@crm.local', phone: null, ivr_agent_id: null, ivr_extension: null },
    ];

    // Existing association preserved even if phone matches another field
    const existing = matchProviderAgentToCrmUsers(
      { agent_id: 'A1', ext_no: '101', name: 'Different Name', phone: '9988776655', did_num: '+918048799844' },
      crmUsers
    );
    expect(existing.user?.id).toBe('u1');
    expect(existing.preserved).toBe(true);

    // Match unlinked user by last-10 phone digits
    const byPhone = matchProviderAgentToCrmUsers(
      { agent_id: 'A2', ext_no: '102', name: 'Amit P.', phone: '09988776655', did_num: '+918048799844' },
      crmUsers
    );
    expect(byPhone.user?.id).toBe('u2');
    expect(byPhone.matchType).toBe('phone');
    expect(byPhone.preserved).toBe(false);

    // Match unlinked user by unique normalized name
    const byName = matchProviderAgentToCrmUsers(
      { agent_id: 'A3', ext_no: '103', name: 'neha   verma', phone: '9111111111', did_num: '+918048799844' },
      crmUsers
    );
    expect(byName.user?.id).toBe('u3');
    expect(byName.matchType).toBe('name');
    expect(byName.preserved).toBe(false);

    // Unmatched agent does not steal existing linked user
    const unmatched = matchProviderAgentToCrmUsers(
      { agent_id: 'A4', ext_no: '104', name: 'Riya Sen', phone: '9876543210', did_num: '+918048799844' },
      crmUsers
    );
    expect(unmatched.user).toBeNull();
    expect(unmatched.matchType).toBe('unmatched');
  });

  it('should safely return empty array for CTC logs when provider is unconfigured', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: '',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '01140005000',
    });

    const logs = await service.getCTCLogs({
      fromDate: '2026-11-01',
      toDate: '2026-11-11',
    });
    expect(Array.isArray(logs)).toBe(true);
    expect(logs.length).toBe(0);
  });

  it('should NOT fallback to GET /api/c2c_get on timeout or 5xx to prevent duplicate calls', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '+918048799844',
    });

    jest.spyOn(axios, 'post').mockRejectedValue({
      code: 'ECONNABORTED',
      message: 'timeout of 15000ms exceeded',
    });
    const getSpy = jest.spyOn(axios, 'get');

    const res = await service.initiateClickToCall({
      agentExtension: '1989101',
      did: '+918048799844',
      customerPhone: '9798217532',
    });

    expect(res.success).toBe(false);
    expect(res.message).toContain('aborted without retry');
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('should reject missing agentExtension or missing DID in initiateClickToCall', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '',
    });
    const postSpy = jest.spyOn(axios, 'post');

    const noExt = await service.initiateClickToCall({
      agentExtension: '',
      did: '+918048799844',
      customerPhone: '9798217532',
    });
    expect(noExt.success).toBe(false);

    const noDid = await service.initiateClickToCall({
      agentExtension: '1989101',
      did: '',
      customerPhone: '9798217532',
    });
    expect(noDid.success).toBe(false);
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('should enforce destination allowlist in controlled testing mode', () => {
    expect(
      isDestinationAllowedByConfig('+91 9798217532', {
        controlledMode: true,
        allowedNumbersRaw: '9798217532',
      }).allowed
    ).toBe(true);

    expect(
      isDestinationAllowedByConfig('9876543210', {
        controlledMode: true,
        allowedNumbersRaw: '9798217532',
      }).allowed
    ).toBe(false);

    expect(
      isDestinationAllowedByConfig('9798217532', {
        controlledMode: true,
        allowedNumbersRaw: '',
      }).allowed
    ).toBe(false);
  });

  it('should enforce HMAC webhook verification and fail closed on missing/invalid secrets', () => {
    const rawBody = JSON.stringify({ call_id: 'c_1', status: 'answered' });
    const secret = 'super_secret_webhook_key_123';
    const validSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    expect(
      verifyWebhookSignatureOrSecret({ rawBody, body: JSON.parse(rawBody), headers: { 'x-ivr-signature': validSig } }, []).status
    ).toBe(401);

    expect(
      verifyWebhookSignatureOrSecret({ rawBody, body: JSON.parse(rawBody), headers: {} }, [secret]).status
    ).toBe(401);

    expect(
      verifyWebhookSignatureOrSecret({ rawBody, body: JSON.parse(rawBody), headers: { 'x-ivr-signature': 'deadbeef' } }, [secret]).status
    ).toBe(403);

    const okRes = verifyWebhookSignatureOrSecret(
      { rawBody, body: JSON.parse(rawBody), headers: { 'x-ivr-signature': `sha256=${validSig}` } },
      [secret]
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.method).toBe('hmac');
  });

  it('should evaluate IST campaign calling windows accurately', () => {
    // 06:00 UTC == 11:30 IST
    const midDayUtc = new Date('2026-12-02T06:00:00Z');
    // 20:00 UTC == 01:30 IST
    const nightUtc = new Date('2026-12-02T20:00:00Z');
    expect(isWithinCallingWindow('09:00', '18:00', midDayUtc)).toBe(true);
    expect(isWithinCallingWindow('09:00', '18:00', nightUtc)).toBe(false);
  });

  it('should block campaign queueing and report redis-unavailable when Redis is offline', async () => {
    jest.spyOn(redisConfig, 'isRedisReady').mockReturnValue(false);
    jest.spyOn(queueSetup, 'isCampaignQueueAvailable').mockReturnValue(false);

    const connCheck = await verifyCampaignQueueConnectivity();
    expect(connCheck.available).toBe(false);

    const enqRes = await enqueueCampaignDialJob({
      campaignId: '11111111-1111-4111-8111-111111111111',
      contactId: '22222222-2222-4222-8222-222222222222',
      agentUserId: '33333333-3333-4333-8333-333333333333',
      customerPhone: '9798217532',
      attempt: 1,
      dryRun: true,
    });

    expect(enqRes.queued).toBe(false);
    expect(enqRes.mode).toBe('redis-unavailable');
    expect(enqRes.workerAttached).toBe(false);
  });

  it('should defer BullMQ worker startup gracefully when Redis is unreachable without crashing', async () => {
    await closeCampaignWorker();
    jest.spyOn(queueSetup, 'initializeQueues').mockImplementation(() => {});
    jest.spyOn(redisConfig, 'waitForRedisReady').mockResolvedValue(false);

    const worker = await initializeCampaignWorker({ timeoutMs: 50 });
    expect(worker).toBeNull();
    expect(getCampaignWorkerStatus().initialized).toBe(false);
  });

  it('should prevent duplicate BullMQ workers on concurrent startup and handle disconnect/shutdown cleanly', async () => {
    await closeCampaignWorker();
    jest.spyOn(queueSetup, 'initializeQueues').mockImplementation(() => {});
    jest.spyOn(redisConfig, 'waitForRedisReady').mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(true), 40))
    );

    const listeners: Record<string, Function[]> = {};
    const closeSpy = jest.fn().mockResolvedValue(undefined);
    const waitReadySpy = jest.fn().mockResolvedValue(undefined);
    const fakeWorker = {
      closing: false,
      on: jest.fn((evt: string, fn: Function) => {
        if (!listeners[evt]) listeners[evt] = [];
        listeners[evt].push(fn);
      }),
      waitUntilReady: waitReadySpy,
      close: closeSpy,
    } as any;
    const workerFactory = jest.fn(() => fakeWorker);

    const [w1, w2, w3] = await Promise.all([
      initializeCampaignWorker({ timeoutMs: 200, workerFactory }),
      initializeCampaignWorker({ timeoutMs: 200, workerFactory }),
      initializeCampaignWorker({ timeoutMs: 200, workerFactory }),
    ]);

    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(waitReadySpy).toHaveBeenCalledTimes(1);
    expect(w1).toBe(fakeWorker);
    expect(w2).toBe(fakeWorker);
    expect(w3).toBe(fakeWorker);
    expect(getCampaignWorkerStatus()).toEqual({ initialized: true, running: true });

    // Simulate unexpected disconnect/close, then verify state resets cleanly for reconnect recovery
    for (const fn of listeners['closed'] || []) fn();
    expect(getCampaignWorkerStatus()).toEqual({ initialized: false, running: false });

    // Re-attach cleanly once Redis recovers
    const w4 = await initializeCampaignWorker({ timeoutMs: 200, workerFactory });
    expect(workerFactory).toHaveBeenCalledTimes(2);
    expect(w4).toBe(fakeWorker);

    await closeCampaignWorker();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(getCampaignWorkerStatus()).toEqual({ initialized: false, running: false });
  });

  it('should resolve synced calls to exact agent by ext, 3-digit suffix, attendedBy phone/name, or return null when missed/unmatched', () => {
    const users = [
      { id: 'u-super', first_name: 'Deepak', last_name: 'studycafe', phone: '8860779306', ivr_agent_id: '7029', ivr_extension: '1989101' },
      { id: 'u-rahul', first_name: 'Rahul', last_name: 'patel', phone: '9958890577', ivr_agent_id: '7030', ivr_extension: '1989102' },
      { id: 'u-priya', first_name: 'Priya', last_name: 'studycafe', phone: '9773844877', ivr_agent_id: '7031', ivr_extension: '1989103' },
      { id: 'u-isha', first_name: 'Isha', last_name: 'studycafe', phone: '9218192466', ivr_agent_id: '7032', ivr_extension: '1989104' },
    ];

    expect(resolveCallAgentUserId({ agentExtension: '102', agentNumber: '', attendedBy: '' }, users)).toBe('u-rahul');
    expect(resolveCallAgentUserId({ agentExtension: '', agentNumber: '', attendedBy: '09773844877' }, users)).toBe('u-priya');
    expect(resolveCallAgentUserId({ agentExtension: '', agentNumber: '', attendedBy: 'Isha' }, users)).toBe('u-isha');
    expect(resolveCallAgentUserId({ agentExtension: '', agentNumber: '9958890577', attendedBy: '' }, users)).toBe('u-rahul');
    expect(resolveCallAgentUserId({ agentExtension: '', agentNumber: '', attendedBy: '' }, users)).toBeNull();
  });

  it('should filter out disposition status dictionaries from getLiveCallStatus and clean bare /monitor/ URLs in getCallLogs', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_looking_token_123456',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '+918048799844',
    });

    jest.spyOn(axios, 'get').mockResolvedValue({
      status: 200,
      data: [
        { id: '158', name: 'Demo' },
        { id: '159', name: 'Intetrested' },
      ],
    });
    const live = await service.getLiveCallStatus();
    expect(live).toEqual([]);

    jest.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      data: [
        {
          recordid: '20229989',
          client_no: '+916309631666',
          did_no: '+918048799844',
          outgoing_ext: '102',
          recording_url: 'https://calls2.ivrsolutions.in/monitor/',
          call_type: 'incoming',
          call_status: 'missed',
          call_duration: '0',
        },
      ],
    });
    const logs = await service.getCallLogs({ fromDate: '2026-12-01', toDate: '2026-12-07' });
    expect(logs).toHaveLength(1);
    expect(logs[0].agentExtension).toBe('102');
    expect(logs[0].recordingUrl).toBe('');
  });

  it('should infer missed/completed/ringing webhook call status accurately when call_status is omitted', () => {
    expect(inferWebhookCallStatus({ call_status: 'Ringing' }, 0)).toBe('ringing');
    expect(inferWebhookCallStatus({ call_duration: '360', attended_by: '09773844877' }, 360)).toBe('completed');
    expect(
      inferWebhookCallStatus(
        { call_duration: '0', attended_by: '', recording_url: 'https://calls2.ivrsolutions.in/monitor/x.wav', call_time: '2026-12-07T17:06:35+05:30' },
        0
      )
    ).toBe('missed');
    expect(inferWebhookCallStatus({ recordid: '123', client_no: '+919876543210' }, 0)).toBe('ringing');
  });

  it('should extract full IVR duration breakdown, flow, diversion, transcript, and missed fallback from getCallLogs', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_token_123',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '+918048799844',
    });

    jest.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      data: [
        {
          recordid: '20238777',
          call_type: 'incoming',
          did_no: '+918048799844',
          client_no: '+919657181808',
          ivr_duration: '12',
          ring_duration: '8',
          call_duration: '360',
          last_flow: 'Sales Queue',
          disconnected_by: 'customer',
          diversion_number: '9625080264',
          call_tag: 'Priority',
          note_status: 'Interested',
          notes: 'Follow up tomorrow',
          transcript: 'Customer inquired about pricing.',
          attended_by: '09773844877',
        },
        {
          recordid: '20236598',
          call_type: 'incoming',
          did_no: '+918048799844',
          client_no: '+919322860051',
          call_duration: '0',
          attended_by: '',
        },
        {
          recordid: '20239999',
          call_type: 'outgoing',
          did_no: '+918048799844',
          client_no: '+919988776655',
          call_duration: '45',
          call_status: 'answered',
        },
      ],
    });

    const logs = await service.getCallLogs({ fromDate: '2026-12-01', toDate: '2026-12-07' });
    expect(logs).toHaveLength(3);
    expect(logs[0]).toMatchObject({
      ivrDuration: 12,
      ringDuration: 8,
      duration: 360,
      totalDuration: 380,
      callFlowName: 'Sales Queue',
      disconnectedBy: 'customer',
      diversionNumber: '9625080264',
      callTag: 'Priority',
      noteStatus: 'Interested',
      notes: 'Follow up tomorrow',
      transcript: 'Customer inquired about pricing.',
      status: 'completed',
    });
    expect(logs[1].status).toBe('missed');
    expect(logs[2].direction).toBe('outbound');
    expect(logs[2].status).toBe('answered');
  });

  it('should resolve dialed agents with answered vs missed flags accurately', () => {
    const ivrAgents = [
      { agent_id: 7032, ext_no: '1989104', name: 'Isha', phone: '9218192466' },
      { agent_id: 7030, ext_no: '1989102', name: 'Rahul patel', phone: '9958890577' },
      { agent_id: 7031, ext_no: '1989103', name: 'Siddhant', phone: '9773844877' },
    ];
    const answeredList = resolveDialedAgents(
      { dialedExtensions: ['09218192466', '09958890577', '09773844877'], attendedBy: '09773844877', status: 'answered' },
      [],
      ivrAgents
    );
    expect(answeredList).toEqual([
      { name: 'Isha', phone: '9218192466', ext: '1989104', answered: false },
      { name: 'Rahul patel', phone: '9958890577', ext: '1989102', answered: false },
      { name: 'Siddhant', phone: '9773844877', ext: '1989103', answered: true },
    ]);

    const ivrManagedList = resolveDialedAgents({ dialedExtensions: [], attendedBy: '', status: 'missed' }, [], ivrAgents);
    expect(ivrManagedList).toEqual([]);
  });

  it('should swap u-prefixed SIP extension and outgoing destination phone on outbound CDRs', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_token_123',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '+918044475918',
    });

    jest.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      data: [
        {
          recordid: '20571300',
          call_type: 'outgoing',
          did_no: '+918044475918',
          client_no: 'u1989104',
          outgoing_ext: '08800881571',
          attended_by: '08800881571',
          call_status: 'answered',
          call_duration: '6',
        },
      ],
    });

    const logs = await service.getCallLogs({ fromDate: '2026-12-14', toDate: '2026-12-14' });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      direction: 'outbound',
      callerNumber: '1989104',
      customerNumber: '08800881571',
      agentExtension: '1989104',
      attendedBy: '1989104',
      dialedExtensions: ['1989104'],
    });
  });

  it('should build schema-adaptive SQL when optional calls columns are missing or present', () => {
    const legacySchemaCols: CallsColumnSupport = {
      did_number: true,
      call_type: true,
      ivr_duration: false,
      ring_duration: false,
      total_duration: false,
      disconnected_by: false,
      dtmf_input: false,
      call_flow_name: false,
      call_tag: false,
      transcript: false,
      analysis_json: false,
      dialed_agents_json: false,
      diversion_number: false,
      followup_at: false,
    };

    const legacyDurationSql = buildCallsTotalDurationSql(legacySchemaCols);
    expect(legacyDurationSql).toBe('(ISNULL(c.duration, 0))');
    expect(legacyDurationSql).not.toContain('total_duration');

    const legacyFilter = buildCallHistoryFilter(
      { query: { search: 'Priya', direction: 'outbound' } } as any,
      true,
      legacySchemaCols
    );
    expect(legacyFilter.whereClause).not.toContain('dialed_agents_json');
    expect(legacyFilter.whereClause).not.toContain('call_flow_name');
    expect(legacyFilter.whereClause).not.toContain('transcript');
    expect(legacyFilter.whereClause).toContain('c.customer_number LIKE @search');

    const fullSchemaCols: CallsColumnSupport = {
      did_number: true,
      call_type: true,
      ivr_duration: true,
      ring_duration: true,
      total_duration: true,
      disconnected_by: true,
      dtmf_input: true,
      call_flow_name: true,
      call_tag: true,
      transcript: true,
      analysis_json: true,
      dialed_agents_json: true,
      diversion_number: true,
      followup_at: true,
    };

    const fullDurationSql = buildCallsTotalDurationSql(fullSchemaCols);
    expect(fullDurationSql).toBe(
      'ISNULL(NULLIF(c.total_duration, 0), ISNULL(c.ivr_duration, 0) + ISNULL(c.ring_duration, 0) + ISNULL(c.duration, 0))'
    );

    const fullFilter = buildCallHistoryFilter(
      { query: { search: 'Priya', direction: 'outbound' } } as any,
      true,
      fullSchemaCols
    );
    expect(fullFilter.whereClause).toContain('c.dialed_agents_json LIKE @search');
    expect(fullFilter.whereClause).toContain('c.call_flow_name LIKE @search');
    expect(fullFilter.whereClause).toContain('c.transcript LIKE @search');
  });

  it('should preserve Click2Call dual agent/customer attendance flags in resolveDialedAgents', () => {
    const ivrAgents = [{ agent_id: 7434, ext_no: '1989105', name: 'Chanchal', phone: '9217708811' }];
    const c2cList = resolveDialedAgents(
      {
        dialedExtensions: ['09217708811'],
        agentNumber: '09217708811',
        callType: 'Click2Call',
        status: 'missed',
        agentAttended: true,
        customerAttended: false,
      },
      [],
      ivrAgents
    );
    expect(c2cList).toEqual([
      {
        name: 'Chanchal',
        phone: '9217708811',
        ext: '1989105',
        answered: true,
        customerAnswered: false,
        isClick2Call: true,
      },
    ]);
  });

  it('should extract call_logs when falling back to /v1/all_call_logs snapshot format', async () => {
    const service = new IVRService();
    jest.spyOn(service, 'getCredentials').mockResolvedValue({
      token: 'valid_token_123',
      baseUrl: 'https://api.ivrsolutions.in',
      did: '+918048799844',
    });

    const postSpy = jest.spyOn(axios, 'post');
    postSpy.mockRejectedValueOnce(new Error('timeout of 35000ms exceeded'));
    postSpy.mockResolvedValueOnce({
      status: 200,
      data: {
        status: 200,
        call_logs: [
          {
            recordid: '20592149',
            call_type: 'incoming',
            did_no: '+918048799844',
            client_no: '+919995342722',
            extn_1_phone: '09217708811',
            attended_by: '09217708811',
            call_duration: '36',
          },
        ],
      },
    });

    const logs = await service.getCallLogs({ fromDate: '2026-12-14', toDate: '2026-12-14' });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      callId: '20592149',
      direction: 'inbound',
      attendedBy: '09217708811',
      duration: 36,
    });
  });
});
