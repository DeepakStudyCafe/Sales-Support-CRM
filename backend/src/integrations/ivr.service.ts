import axios, { AxiosInstance } from 'axios';
import crypto from 'crypto';
import { env } from '../config/environment';
import { logger } from '../utils/logger';
import { getPool, sql } from '../config/database';

export interface ClickToCallResult {
  success: boolean;
  callId?: string;
  message?: string;
  rawResponse?: unknown;
}

export interface CallLogEntry {
  callId: string;
  callerNumber: string;
  customerNumber: string;
  agentExtension: string;
  agentNumber?: string;
  attendedBy?: string;
  did: string;
  duration?: number;
  ivrDuration?: number;
  ringDuration?: number;
  totalDuration?: number;
  status?: string;
  startTime?: string;
  endTime?: string;
  recordingUrl?: string;
  direction: 'inbound' | 'outbound';
  callType?: string;
  dtmfInput?: string;
  callFlowName?: string;
  disconnectedBy?: string;
  diversionNumber?: string;
  callTag?: string;
  noteStatus?: string;
  notes?: string;
  followupAt?: string;
  transcript?: string;
  dialedExtensions?: string[];
  portalDialedAgents?: Array<{ agentName: string; answered: boolean }>;
  isClick2Call?: boolean;
  agentAttended?: boolean;
  customerAttended?: boolean;
}

export interface DialerStatusChangeResult {
  success: boolean;
  message?: string;
}

export interface ClickConnectResult {
  success: boolean;
  logId?: string;
  message?: string;
  rawResponse?: unknown;
}

export class IVRService {
  private client: AxiosInstance;
  private token: string;
  private baseUrl: string;
  private did: string;

  constructor() {
    this.token = env.IVR_API_TOKEN ?? '';
    this.baseUrl = (env.IVR_API_BASE_URL ?? 'https://api.ivrsolutions.in').replace(/\/+$/, '');
    this.did = env.IVR_DID_NUMBER ?? '';

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' },
    });

    this.client.interceptors.response.use(
      (response) => {
        logger.debug('IVR Solutions API response', {
          url: response.config.url,
          status: response.status,
          data: response.data,
        });
        return response;
      },
      (error) => {
        logger.warn('IVR Solutions API warning/error', {
          url: error.config?.url,
          status: error.response?.status,
          data: error.response?.data,
          message: error.message,
        });
        return Promise.reject(error);
      }
    );
  }

  /**
   * Dynamically fetch latest credentials from environment or DB settings table.
   */
  async getCredentials(): Promise<{ token: string; baseUrl: string; did: string }> {
    let token = env.IVR_API_TOKEN || this.token || '';
    let baseUrl = env.IVR_API_BASE_URL || this.baseUrl || 'https://api.ivrsolutions.in';
    let did = env.IVR_DID_NUMBER || this.did || '';

    try {
      const pool = getPool();
      const res = await pool.request().query<{ key: string; value: string }>(`
        SELECT [key], [value] FROM settings WHERE [key] IN ('ivr_token', 'ivr_base_url', 'ivr_did_number')
      `);
      res.recordset.forEach((row) => {
        if (row.key === 'ivr_token' && row.value && row.value !== '••••••••••••••••' && row.value.trim().length > 5) {
          token = row.value.trim();
        }
        if (row.key === 'ivr_base_url' && row.value && row.value.trim().startsWith('http')) {
          baseUrl = row.value.trim().replace(/\/+$/, '');
        }
        if (row.key === 'ivr_did_number' && row.value && row.value.trim()) {
          did = row.value.trim();
        }
      });
    } catch {
      // Fall back to environment variables
    }

    if (token) this.token = token;
    if (baseUrl) this.baseUrl = baseUrl;
    if (did) this.did = did;

    return { token, baseUrl, did };
  }

  get isConfigured(): boolean {
    return !!(this.token && this.token.length > 5);
  }

  private isProviderSuccess(data: any, httpStatus: number): boolean {
    if (httpStatus < 200 || httpStatus >= 300) return false;
    if (!data || typeof data !== 'object') return true;
    const rawStatus = data.status;
    if (rawStatus === false || rawStatus === 'false' || rawStatus === 'error' || rawStatus === 'failed') return false;
    if (data.Success === false || data.success === false) return false;
    if (typeof rawStatus === 'number' && rawStatus >= 400) return false;
    if (typeof data.code === 'number' && data.code >= 400) return false;
    if (data.error && !rawStatus) return false;
    if (String(data.message || '').toLowerCase().includes('token invalid')) return false;
    return true;
  }

  private getHeaders(token: string) {
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  private sanitizePhone(phone: string): string {
    let cleanPhone = (phone || '').replace(/\D/g, '');
    if (cleanPhone.length > 10 && cleanPhone.startsWith('91')) {
      cleanPhone = cleanPhone.slice(2);
    } else if (cleanPhone.length > 10 && cleanPhone.startsWith('0')) {
      cleanPhone = cleanPhone.slice(1);
    }
    return cleanPhone;
  }

  private async logApiExecution(
    logType: string,
    endpoint: string,
    method: string,
    requestPayload: unknown,
    responsePayload: unknown,
    statusCode: number
  ): Promise<void> {
    try {
      const pool = getPool();
      const maskedReq = JSON.stringify(requestPayload ?? {}, (k, v) => (k === 'token' ? '***' : v));
      await pool
        .request()
        .input('log_type', sql.NVarChar, logType)
        .input('endpoint', sql.NVarChar, endpoint)
        .input('method', sql.NVarChar, method)
        .input('request_payload', sql.NVarChar, maskedReq.slice(0, 4000))
        .input('response_payload', sql.NVarChar, JSON.stringify(responsePayload ?? {}).slice(0, 4000))
        .input('status_code', sql.Int, statusCode)
        .query(`
          INSERT INTO ivr_api_logs (log_type, endpoint, method, request_payload, response_payload, status_code)
          VALUES (@log_type, @endpoint, @method, @request_payload, @response_payload, @status_code)
        `);
    } catch {
      // Never block main flow on audit logging
    }
  }

  private parseIntNonNeg(val: unknown): number {
    if (typeof val === 'number') return Number.isFinite(val) && val >= 0 ? Math.trunc(val) : 0;
    const parsed = parseInt(String(val ?? '0'), 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  private mapRawLog(log: Record<string, any>, fallbackDirection: 'inbound' | 'outbound' = 'outbound'): CallLogEntry {
    const rawType = String(log.call_type || log.type || log.direction || fallbackDirection).toLowerCase();
    const isOutboundType =
      rawType.includes('out') || rawType.includes('ctc') || rawType.includes('click') || rawType.includes('dial');
    const isInboundType = !isOutboundType && (rawType === 'inbound' || rawType === 'incoming' || rawType.startsWith('in'));
    const direction: 'inbound' | 'outbound' = isOutboundType ? 'outbound' : isInboundType ? 'inbound' : fallbackDirection;
    const answerDur = this.parseIntNonNeg(log.answer_duration ?? log.call_duration ?? log.duration ?? 0);
    const ivrDur = this.parseIntNonNeg(log.ivr_duration ?? log.ivr_dur ?? log.ivr_time ?? 0);
    const ringDur = this.parseIntNonNeg(log.ring_duration ?? log.ring_dur ?? log.ring_time ?? 0);
    const rawTotalDur = this.parseIntNonNeg(log.total_duration ?? 0);
    const totalDur = rawTotalDur > 0 ? rawTotalDur : answerDur + ivrDur + ringDur;

    const rawClient = String(log.client_no || log.customer_no || log.phone || log.to || '').trim();
    const rawOutgoingExt = String(log.outgoing_ext || '').trim();
    const sipUserMatch = rawClient.match(/^u(\d{3,10})$/i);
    const isSipOutboundSwap =
      direction === 'outbound' && Boolean(sipUserMatch) && rawOutgoingExt.replace(/\D/g, '').length >= 7;

    const sipExt = isSipOutboundSwap && sipUserMatch ? sipUserMatch[1] : '';
    const attendedBy = isSipOutboundSwap ? sipExt : String(log.attended_by || log.agent_name || '').trim();
    const rawRec = String(log.recording_url || log.recording || log.record_file || '').trim();
    const recordingUrl = rawRec && !/\/$/i.test(rawRec) ? rawRec : '';

    const rawStatus = String(
      log.call_status || log.status || log.disposition || log.customer_call_status || log.agent_call_status || ''
    )
      .trim()
      .toLowerCase();
    let status = rawStatus;
    if (!status) {
      status = answerDur > 0 || attendedBy ? 'completed' : 'missed';
    } else if (['no answer', 'no-answer', 'no_answer', 'unanswered'].includes(status)) {
      status = 'missed';
    }

    const dialedSet: string[] = [];
    const pushDialed = (val: unknown) => {
      const s = String(val || '').trim();
      if (!s) return;
      const d = s.replace(/\D/g, '');
      const key = d.length >= 10 ? d.slice(-10) : s.toLowerCase();
      if (!dialedSet.some((existing) => {
        const ed = existing.replace(/\D/g, '');
        return (ed.length >= 10 ? ed.slice(-10) : existing.toLowerCase()) === key;
      })) {
        dialedSet.push(s);
      }
    };
    if (isSipOutboundSwap) {
      pushDialed(sipExt);
    } else {
      for (let i = 1; i <= 5; i++) {
        pushDialed(log[`extn_${i}_phone`] || log[`extn_${i}`]);
      }
      pushDialed(log.agent_no || log.agent_phone || log.outgoing_ext || log.ext_no || log.agent_ext);
    }

    const agentAttendedRaw = log.agent_attended;
    const customerAttendedRaw = log.customer_attended;
    const agentCallStatusLower = String(log.agent_call_status || '').trim().toLowerCase();
    const customerCallStatusLower = String(log.customer_call_status || '').trim().toLowerCase();
    const agentAttended =
      agentAttendedRaw !== undefined
        ? String(agentAttendedRaw) === '1' || agentAttendedRaw === true
        : agentCallStatusLower
          ? ['answered', 'completed'].includes(agentCallStatusLower)
          : undefined;
    const customerAttended =
      customerAttendedRaw !== undefined
        ? String(customerAttendedRaw) === '1' || customerAttendedRaw === true
        : customerCallStatusLower
          ? ['answered', 'completed'].includes(customerCallStatusLower)
          : undefined;

    return {
      callId: String(log.recordid || log.call_id || log.logid || log.unique_id || log.id || ''),
      callerNumber: isSipOutboundSwap
        ? sipExt
        : String(log.caller_no || log.client_no || log.from || log.caller || log.agent_no || '').trim(),
      customerNumber: isSipOutboundSwap ? rawOutgoingExt : rawClient,
      agentExtension: isSipOutboundSwap ? sipExt : String(log.ext_no || log.agent_ext || rawOutgoingExt || '').trim(),
      agentNumber: String(log.agent_no || log.agent_phone || '').trim(),
      attendedBy,
      did: String(log.did_no || log.did || '').trim(),
      duration: answerDur,
      ivrDuration: ivrDur,
      ringDuration: ringDur,
      totalDuration: totalDur,
      status,
      startTime: String(log.call_time || log.start_time || log.created_at || ''),
      endTime: String(log.end_time || ''),
      recordingUrl,
      direction,
      callType: String(log.call_type || ''),
      dtmfInput: log.dtmf_input ? String(log.dtmf_input) : undefined,
      callFlowName: String(log.last_flow || log.call_flow || log.call_flow_name || log.flow_name || log.route_name || log.ivr_flow || '').trim() || undefined,
      disconnectedBy: String(log.disconnected_by || log.hangup_by || log.disconnect_by || log.terminated_by || log.ended_by || '').trim() || undefined,
      diversionNumber: String(log.diversion_number || log.diversion_no || log.diversion || log.forwarded_to || '').trim() || undefined,
      callTag: String(log.call_tag || log.tag || '').trim() || undefined,
      noteStatus: String(log.note_status || log.outcome || log.disposition_status || '').trim() || undefined,
      notes: String(log.notes || log.note || log.comment || log.remarks || '').trim() || undefined,
      transcript: String(log.transcript || log.call_transcript || log.transcript_text || '').trim() || undefined,
      dialedExtensions: dialedSet,
      agentAttended,
      customerAttended,
    };
  }

  private extractArray(data: any): any[] {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.data)) return data.data;
    if (Array.isArray(data?.call_logs)) return data.call_logs;
    if (Array.isArray(data?.data?.dids)) return data.data.dids;
    if (Array.isArray(data?.records)) return data.records;
    if (Array.isArray(data?.agents)) return data.agents;
    if (Array.isArray(data?.dids)) return data.dids;
    if (Array.isArray(data?.flows)) return data.flows;
    if (Array.isArray(data?.audios)) return data.audios;
    if (Array.isArray(data?.dialers)) return data.dialers;
    if (Array.isArray(data?.templates)) return data.templates;
    if (Array.isArray(data?.click_to_call_logs)) return data.click_to_call_logs;
    if (Array.isArray(data?.dialer_logs)) return data.dialer_logs;
    return [];
  }

  /**
   * Normalize DID responses from both:
   * - POST /api/get_dids ({ status: 200, dids: ["+91..."] })
   * - POST /ivrappv2/get_dids ({ status: true, data: { dids: [{ did_no, did_alias, settings }] } })
   */
  parseDidResponse(payload: any): Array<{
    did_number: string;
    did_no: string;
    did: string;
    did_alias: string | null;
    label: string | null;
    region: string | null;
    working_hours_flow: string | null;
    non_working_flow: string | null;
    break_hours_flow: string | null;
    holiday_flow: string | null;
    settings: any[];
  }> {
    const rawList: any[] = Array.isArray(payload?.data?.dids)
      ? payload.data.dids
      : Array.isArray(payload?.dids)
        ? payload.dids
        : this.extractArray(payload);

    const results: Array<{
      did_number: string;
      did_no: string;
      did: string;
      did_alias: string | null;
      label: string | null;
      region: string | null;
      working_hours_flow: string | null;
      non_working_flow: string | null;
      break_hours_flow: string | null;
      holiday_flow: string | null;
      settings: any[];
    }> = [];

    for (const item of rawList) {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (!clean) continue;
        results.push({
          did_number: clean,
          did_no: clean,
          did: clean,
          did_alias: null,
          label: null,
          region: null,
          working_hours_flow: null,
          non_working_flow: null,
          break_hours_flow: null,
          holiday_flow: null,
          settings: [],
        });
        continue;
      }

      if (item && typeof item === 'object') {
        const didNum = String(item.did_no ?? item.did_number ?? item.did ?? item.number ?? '').trim();
        if (!didNum) continue;
        const settingsArr = Array.isArray(item.settings) ? item.settings : item.settings ? [item.settings] : [];
        const firstSetting = settingsArr[0] || {};
        const alias = item.did_alias ?? item.label ?? item.name ?? item.title ?? null;

        results.push({
          ...item,
          did_number: didNum,
          did_no: didNum,
          did: didNum,
          did_alias: alias ? String(alias) : null,
          label: alias ? String(alias) : null,
          region: item.region ?? item.circle ?? null,
          working_hours_flow: firstSetting.working_hours_flow ? String(firstSetting.working_hours_flow) : (item.working_hours_flow ? String(item.working_hours_flow) : null),
          non_working_flow: firstSetting.non_working_flow ? String(firstSetting.non_working_flow) : (item.non_working_flow ? String(item.non_working_flow) : null),
          break_hours_flow: firstSetting.break_hours ? String(firstSetting.break_hours) : (firstSetting.break_hours_flow ? String(firstSetting.break_hours_flow) : null),
          holiday_flow: firstSetting.holiday_flow ? String(firstSetting.holiday_flow) : (item.holiday_flow ? String(item.holiday_flow) : null),
          settings: settingsArr,
        });
      }
    }

    return results;
  }

  /**
   * Click-to-Call (C2C): POST /api/c2c_post
   * Never auto-retries on timeout/5xx/network error to prevent duplicate live calls.
   */
  async initiateClickToCall(params: {
    agentExtension: string;
    did?: string;
    customerPhone: string;
    customId?: string;
  }): Promise<ClickToCallResult> {
    const creds = await this.getCredentials();
    if (!creds.token) {
      return {
        success: false,
        message: 'IVR integration not configured. Please set IVR_API_TOKEN in backend/.env or Settings -> Calling.',
      };
    }

    const cleanPhone = this.sanitizePhone(params.customerPhone);
    const did = (params.did || creds.did || '').trim();
    const extNo = (params.agentExtension || '').trim();
    if (!extNo) {
      return { success: false, message: 'Agent IVR extension is required.' };
    }
    if (!did) {
      return { success: false, message: 'Caller DID number is required.' };
    }
    if (!cleanPhone || cleanPhone.length < 10) {
      return { success: false, message: 'Valid customer phone number (at least 10 digits) is required.' };
    }

    const payload = {
      token: creds.token,
      did,
      ext_no: extNo,
      phone: cleanPhone,
      custom_id: params.customId || undefined,
    };

    const headers = this.getHeaders(creds.token);

    try {
      const response = await axios.post(`${creds.baseUrl}/api/c2c_post`, payload, {
        headers,
        timeout: 15000,
      });

      const data = response.data;
      await this.logApiExecution('api', '/api/c2c_post', 'POST', payload, data, response.status);

      if (this.isProviderSuccess(data, response.status)) {
        return {
          success: true,
          callId: String(data?.logid ?? data?.call_id ?? data?.CallId ?? data?.unique_id ?? data?.data?.call_id ?? ''),
          message: data?.message ?? 'Call initiated successfully via IVR Solutions bridge',
          rawResponse: data,
        };
      }
      if (data?.message === 'Token Invalid' || data?.status === 401) {
        return {
          success: false,
          message: 'Invalid IVR Solutions API Token. Please update your token in Settings -> Calling.',
          rawResponse: data,
        };
      }
      // Provider rejected POST explicitly without throwing -> do NOT retry via GET (avoids duplicate call)
      return {
        success: false,
        message: data?.message ?? data?.error ?? 'Call initiation rejected by IVR Solutions',
        rawResponse: data,
      };
    } catch (postErr: any) {
      const httpStatus = postErr.response?.status;
      const postResp = postErr.response?.data;
      if (postResp?.message === 'Token Invalid' || httpStatus === 401) {
        await this.logApiExecution('api', '/api/c2c_post', 'POST', payload, postResp, 401);
        return {
          success: false,
          message: 'Invalid IVR Solutions API Token. Please update your token in Settings -> Calling.',
          rawResponse: postResp,
        };
      }

      // Only fall back to GET /api/c2c_get when POST endpoint itself is unsupported (404 / 405).
      // Timeouts (ECONNABORTED), connection drops, and 5xx MUST NOT trigger a second call attempt.
      if (httpStatus !== 404 && httpStatus !== 405) {
        const msg = postResp?.message || postResp?.error || postErr.message || 'Provider request failed or timed out';
        await this.logApiExecution('api', '/api/c2c_post', 'POST', payload, postResp || { error: msg }, httpStatus || 504);
        return {
          success: false,
          message: `IVR Solutions call aborted without retry (${httpStatus || postErr.code || 'timeout'}): ${msg}`,
          rawResponse: postResp,
        };
      }
    }

    // Fallback to GET /api/c2c_get ONLY on explicit 404/405 for POST /api/c2c_post
    try {
      const response = await axios.get(`${creds.baseUrl}/api/c2c_get`, {
        params: payload,
        headers,
        timeout: 15000,
      });
      const data = response.data;
      await this.logApiExecution('api', '/api/c2c_get', 'GET', payload, data, response.status);

      if (this.isProviderSuccess(data, response.status)) {
        return {
          success: true,
          callId: String(data?.logid ?? data?.call_id ?? data?.CallId ?? data?.unique_id ?? data?.data?.call_id ?? ''),
          message: data?.message ?? 'Call initiated successfully via IVR Solutions bridge',
          rawResponse: data,
        };
      }

      return {
        success: false,
        message: data?.message ?? data?.error ?? 'Call initiation failed from IVR Solutions',
        rawResponse: data,
      };
    } catch (getErr: any) {
      const msg = getErr.response?.data?.message || getErr.response?.data?.error || getErr.message;
      await this.logApiExecution('api', '/api/c2c_get', 'GET', payload, getErr.response?.data || { error: msg }, getErr.response?.status || 500);
      return { success: false, message: `IVR Solutions call error: ${msg}` };
    }
  }

  /**
   * Number Masking (Click-Connect): POST /api/click_connect
   */
  async initiateClickConnect(params: {
    firstPhone: string;
    secondPhone: string;
    did?: string;
    didToBeUsed?: string;
    timeout?: number;
    mode?: 'single' | 'persistent';
    expiry?: number;
  }): Promise<ClickConnectResult> {
    const creds = await this.getCredentials();
    if (!creds.token) {
      return { success: false, message: 'IVR integration not configured.' };
    }

    const payload = {
      first_phone: this.sanitizePhone(params.firstPhone),
      second_phone: this.sanitizePhone(params.secondPhone),
      did: params.did || creds.did,
      did_to_be_used: params.didToBeUsed || undefined,
      timeout: params.timeout ?? 60,
      mode: params.mode ?? 'single',
      expiry: params.expiry ?? 3600,
    };

    try {
      const response = await axios.post(`${creds.baseUrl}/api/click_connect`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      const data = response.data;
      await this.logApiExecution('Api', '/api/click_connect', 'POST', payload, data, response.status);

      const ok = this.isProviderSuccess(data, response.status);
      return {
        success: ok,
        logId: ok ? String(data?.logid || data?.id || '') : undefined,
        message: data?.message || (ok ? 'Masked bridge call initiated' : 'Provider rejected Click-Connect request'),
        rawResponse: data,
      };
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message;
      await this.logApiExecution('api', '/api/click_connect', 'POST', payload, err.response?.data || { error: msg }, err.response?.status || 500);
      return { success: false, message: `Click-Connect failed: ${msg}` };
    }
  }

  async updateClickConnect(payload: Record<string, any>): Promise<{ success: boolean; message: string; data?: any }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };

    try {
      const response = await axios.post(`${creds.baseUrl}/api/click_connect_update`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return { success: true, message: response.data?.message || 'Updated', data: response.data };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  async getClickConnectLogs(params: { fromDate: string; toDate: string }): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/click_connect_logs`,
        { from_date: params.fromDate, to_date: params.toDate },
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  /**
   * Fetch fast multi-channel snapshot from POST /v1/all_call_logs (returns latest CDR, Click2Call, Dialer in ~1s).
   */
  async getAllCallLogsSnapshot(params: {
    fromDate: string;
    toDate: string;
  }): Promise<{ cdr: CallLogEntry[]; ctc: CallLogEntry[]; dialer: CallLogEntry[] }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { cdr: [], ctc: [], dialer: [] };
    try {
      const response = await axios.post(
        `${creds.baseUrl}/v1/all_call_logs`,
        {
          token: creds.token,
          from_date: params.fromDate,
          to_date: params.toDate,
        },
        { headers: this.getHeaders(creds.token), timeout: 25000 }
      );
      const d = response.data || {};
      const cdrRaw = Array.isArray(d.call_logs) ? d.call_logs : [];
      const ctcRaw = Array.isArray(d.click_to_call_logs) ? d.click_to_call_logs : [];
      const dialerRaw = Array.isArray(d.dialer_logs) ? d.dialer_logs : [];
      return {
        cdr: cdrRaw.map((log: any) => this.mapRawLog(log, 'inbound')),
        ctc: ctcRaw.map((log: any) => ({ ...this.mapRawLog(log, 'outbound'), callType: 'Click2Call' })),
        dialer: dialerRaw.map((log: any) => ({ ...this.mapRawLog(log, 'outbound'), callType: 'Dialer' })),
      };
    } catch (err: any) {
      logger.debug('Snapshot all_call_logs warning', { error: err.message });
      return { cdr: [], ctc: [], dialer: [] };
    }
  }

  /**
   * Fetch Call Logs & Recordings (CDR)
   * Endpoint: POST /api/call_logs (and fallback /v1/all_call_logs)
   */
  async getCallLogs(params: {
    fromDate: string;
    toDate: string;
    phone?: string;
    direction?: 'inbound' | 'outbound';
  }): Promise<CallLogEntry[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];

    const requestData = {
      token: creds.token,
      from_date: params.fromDate,
      to_date: params.toDate,
      phone: params.phone,
      type: params.direction,
      orderby: 'desc',
    };
    const headers = this.getHeaders(creds.token);
    let rawLogs: any[] = [];

    try {
      const response = await axios.post(`${creds.baseUrl}/api/call_logs`, requestData, { headers, timeout: 35000 });
      rawLogs = this.extractArray(response.data);
    } catch {
      try {
        const response = await axios.post(`${creds.baseUrl}/v1/all_call_logs`, requestData, { headers, timeout: 25000 });
        rawLogs = this.extractArray(response.data);
      } catch (err: any) {
        logger.debug('Call logs fetch warning', { error: err.message });
        return [];
      }
    }

    return rawLogs.map((log) => this.mapRawLog(log, params.direction || 'inbound'));
  }

  /**
   * Fetch Click-to-Call Logs (/api/click_to_call_log + fallback /api/ctc_logs)
   */
  async getCTCLogs(params: {
    fromDate: string;
    toDate: string;
    phone?: string;
    agentExtension?: string;
  }): Promise<CallLogEntry[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];

    const requestData = {
      token: creds.token,
      from_date: params.fromDate,
      to_date: params.toDate,
      phone: params.phone,
      ext_no: params.agentExtension,
    };
    const headers = this.getHeaders(creds.token);
    let rawLogs: any[] = [];

    try {
      const response = await axios.post(`${creds.baseUrl}/api/click_to_call_log`, requestData, { headers, timeout: 15000 });
      rawLogs = this.extractArray(response.data);
    } catch {
      try {
        const response = await axios.get(`${creds.baseUrl}/api/ctc_logs`, { params: requestData, headers, timeout: 15000 });
        rawLogs = this.extractArray(response.data);
      } catch (err: any) {
        logger.debug('CTC logs fetch warning', { error: err.message });
        return [];
      }
    }

    return rawLogs.map((log) => ({ ...this.mapRawLog(log, 'outbound'), callType: 'Click2Call' }));
  }

  /**
   * Fetch Dialer Logs (POST /api/dialer_logs)
   */
  async getDialerLogs(params: { fromDate: string; toDate: string; dialerId?: string }): Promise<CallLogEntry[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/dialer_logs`,
        { from_date: params.fromDate, to_date: params.toDate, dialer_id: params.dialerId },
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );
      return this.extractArray(response.data).map((log) => ({ ...this.mapRawLog(log, 'outbound'), callType: 'Dialer' }));
    } catch {
      return [];
    }
  }

  async getLiveCallStatus(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_call_status`, {
        headers: this.getHeaders(creds.token),
        timeout: 10000,
      });
      return this.extractArray(response.data).filter((item) => {
        if (!item || typeof item !== 'object') return false;
        return Boolean(
          item.client_no ||
          item.caller_number ||
          item.from ||
          item.customer_number ||
          item.to ||
          item.did_no ||
          item.ext_no ||
          item.agent_ext ||
          item.call_status ||
          item.call_type ||
          item.call_time ||
          item.start_time
        );
      });
    } catch {
      return [];
    }
  }

  /** Fetch real IVR disposition / call note statuses configured on IVR Solutions (GET /api/get_call_status). */
  async getNoteStatuses(): Promise<Array<{ id: string; name: string }>> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_call_status`, {
        headers: this.getHeaders(creds.token),
        timeout: 12000,
      });
      return this.extractArray(response.data)
        .filter((item) => item && typeof item === 'object' && item.name && !item.client_no && !item.call_time)
        .map((item) => ({ id: String(item.id || ''), name: String(item.name).trim() }));
    } catch {
      return [];
    }
  }

  /** Fetch registered AI Voicebots from IVR Solutions (GET /v1/get_voicebots). */
  async getVoicebots(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/v1/get_voicebots`, {
        headers: this.getHeaders(creds.token),
        timeout: 12000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  /** Fetch extension -> agent name lookup map (GET /api/get_extension). */
  async getExtensionMap(): Promise<Record<string, string>> {
    const creds = await this.getCredentials();
    if (!creds.token) return {};
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_extension`, {
        headers: this.getHeaders(creds.token),
        timeout: 10000,
      });
      return response.data?.exts && typeof response.data.exts === 'object' ? response.data.exts : {};
    } catch {
      return {};
    }
  }

  async updateCallNote(params: { recordId: string; noteStatus?: string; notes: string }): Promise<boolean> {
    const creds = await this.getCredentials();
    if (!creds.token || !params.recordId) return false;
    try {
      await axios.post(
        `${creds.baseUrl}/api/update_call_note`,
        {
          recordid: params.recordId,
          note_status: params.noteStatus,
          notes: params.notes,
        },
        { headers: this.getHeaders(creds.token), timeout: 10000 }
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Agents & Extensions API
   */
  async getAgents(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_agents`, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  async addAgent(payload: Record<string, any>): Promise<{ success: boolean; message: string; data?: any }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(`${creds.baseUrl}/ivrappv2/addagent`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      await this.logApiExecution('Api', '/ivrappv2/addagent', 'POST', payload, response.data, response.status);
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, message: response.data?.message || (ok ? 'Agent added on IVR' : 'Provider rejected agent creation'), data: response.data };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  async editAgent(payload: Record<string, any>): Promise<{ success: boolean; message: string; data?: any }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(`${creds.baseUrl}/ivrappv2/edit_agent`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, message: response.data?.message || (ok ? 'Agent updated on IVR' : 'Provider rejected agent update'), data: response.data };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  async toggleAgentStatus(agentId: string, status: 'active' | 'inactive'): Promise<boolean> {
    const creds = await this.getCredentials();
    if (!creds.token) return false;
    const headers = this.getHeaders(creds.token);
    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/enable_disable_users`,
        {
          token: creds.token,
          agent_id: agentId,
          status: status === 'active' ? 1 : 0,
        },
        { headers, timeout: 15000 }
      );
      return response.data?.status === 'success' || response.data?.status === 200 || response.status === 200;
    } catch {
      try {
        const response = await axios.post(
          `${creds.baseUrl}/api/toggle_agent_status`,
          { token: creds.token, agent_id: agentId, status },
          { headers, timeout: 15000 }
        );
        return response.data?.status === 'success' || response.status === 200;
      } catch {
        return false;
      }
    }
  }

  async updateAgentDid(payload: { agent_id: string; did: string }): Promise<boolean> {
    const creds = await this.getCredentials();
    if (!creds.token) return false;
    try {
      const response = await axios.post(`${creds.baseUrl}/ivrappv2/update_agent_did`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  /**
   * DIDs & Call Flows API
   */
  async getDids(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    const headers = this.getHeaders(creds.token);
    const byDid = new Map<string, any>();

    // Prefer /ivrappv2/get_dids because it includes DID metadata (did_alias, settings/flows)
    try {
      const response = await axios.post(`${creds.baseUrl}/ivrappv2/get_dids`, { token: creds.token }, { headers, timeout: 15000 });
      for (const didObj of this.parseDidResponse(response.data)) {
        byDid.set(didObj.did_number, didObj);
      }
    } catch {}

    // Fallback/augment from /api/get_dids (returns array of DID strings)
    try {
      const response = await axios.post(`${creds.baseUrl}/api/get_dids`, { token: creds.token }, { headers, timeout: 15000 });
      for (const didObj of this.parseDidResponse(response.data)) {
        if (!byDid.has(didObj.did_number)) {
          byDid.set(didObj.did_number, didObj);
        }
      }
    } catch {}

    return Array.from(byDid.values());
  }

  async getCallFlows(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_callflow`, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  async createCallFlow(payload: Record<string, any>): Promise<{ success: boolean; data?: any; message?: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(`${creds.baseUrl}/api/create_callflow`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      await this.logApiExecution('CallFlow', '/api/create_callflow', 'POST', payload, response.data, response.status);
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, data: response.data, message: response.data?.message || (ok ? 'Call flow created on provider' : 'Provider callflow rejected') };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  /**
   * Audio Library API
   */
  async getAudios(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.post(`${creds.baseUrl}/api/get_audios`, { token: creds.token }, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  async removeAudio(audioId: string): Promise<boolean> {
    const creds = await this.getCredentials();
    if (!creds.token) return false;
    try {
      await axios.post(`${creds.baseUrl}/api/remove_audio`, { id: audioId }, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Dialers, Customer Lists & Text Templates API
   */
  async getDialersList(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_dialers_list`, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  async getCustomerLists(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/customerlist`, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  async createCustomerList(payload: { name: string; description?: string }): Promise<{ success: boolean; data?: any; message?: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(`${creds.baseUrl}/api/create_customerlist`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      await this.logApiExecution('Api', '/api/create_customerlist', 'POST', payload, response.data, response.status);
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, data: response.data, message: response.data?.message };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  async getTextTemplates(): Promise<any[]> {
    const creds = await this.getCredentials();
    if (!creds.token) return [];
    try {
      const response = await axios.get(`${creds.baseUrl}/api/get_text_template_list`, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      return this.extractArray(response.data);
    } catch {
      return [];
    }
  }

  async createTextTemplate(payload: { name: string; text: string; type?: string }): Promise<{ success: boolean; data?: any; message?: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(`${creds.baseUrl}/api/create_text_template`, payload, {
        headers: this.getHeaders(creds.token),
        timeout: 15000,
      });
      await this.logApiExecution('Api', '/api/create_text_template', 'POST', payload, response.data, response.status);
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, data: response.data, message: response.data?.message };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  async dialByFlow(payload: { did: string; flow_id: string; phone: string }): Promise<{ success: boolean; data?: any; message?: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/dial_by_flow`,
        { ...payload, phone: this.sanitizePhone(payload.phone) },
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );
      await this.logApiExecution('CallFlow', '/api/dial_by_flow', 'POST', payload, response.data, response.status);
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, data: response.data, message: response.data?.message };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  async dialByText(payload: { did: string; template_id: string; phone: string }): Promise<{ success: boolean; data?: any; message?: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) return { success: false, message: 'IVR integration not configured' };
    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/dial_by_text`,
        { ...payload, phone: this.sanitizePhone(payload.phone) },
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );
      await this.logApiExecution('Api', '/api/dial_by_text', 'POST', payload, response.data, response.status);
      const ok = this.isProviderSuccess(response.data, response.status);
      return { success: ok, data: response.data, message: response.data?.message };
    } catch (err: any) {
      return { success: false, message: err.response?.data?.message || err.message };
    }
  }

  /**
   * Register Webhook URL with IVR Solutions
   * Endpoint: POST /api/add_webhook_url
   */
  async registerWebhook(webhookUrl: string, secretKey?: string): Promise<{ success: boolean; message: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) {
      return { success: false, message: 'IVR API Token is not configured.' };
    }

    const resolvedSecret = (secretKey || process.env.IVR_WEBHOOK_SECRET || env.IVR_WEBHOOK_SECRET || '').trim();
    if (!resolvedSecret) {
      return { success: false, message: 'IVR_WEBHOOK_SECRET is required before registering a webhook.' };
    }

    try {
      const payload = {
        token: creds.token,
        webhookurl: webhookUrl,
        secret_key: resolvedSecret,
      };
      const response = await axios.post(
        `${creds.baseUrl}/api/add_webhook_url`,
        payload,
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );

      const data = response.data;
      await this.logApiExecution('Api', '/api/add_webhook_url', 'POST', payload, data, response.status);
      const ok = this.isProviderSuccess(data, response.status);
      return {
        success: ok,
        message: data?.message || (ok ? 'Webhook successfully registered with IVR Solutions' : 'Provider rejected webhook registration'),
      };
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message;
      return { success: false, message: `Webhook registration failed: ${msg}` };
    }
  }

  /**
   * Change dialer campaign status (start/pause/stop)
   */
  async changeDialerStatus(dialerId: string, status: 'start' | 'pause' | 'stop'): Promise<DialerStatusChangeResult> {
    const creds = await this.getCredentials();
    if (!creds.token) {
      return { success: false, message: 'IVR API Token not configured' };
    }

    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/change_dialer_status`,
        {
          token: creds.token,
          dialer_id: dialerId,
          status,
        },
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );

      const data = response.data;
      const ok = this.isProviderSuccess(data, response.status);
      return {
        success: ok,
        message: data?.message || (ok ? `Dialer campaign status changed to ${status}` : 'Dialer status update rejected'),
      };
    } catch (error) {
      return { success: false, message: (error as Error).message };
    }
  }

  /**
   * Add phone numbers to an active dialer campaign
   */
  async addToDialer(dialerId: string, phones: string[]): Promise<boolean> {
    const creds = await this.getCredentials();
    if (!creds.token) return false;

    try {
      const response = await axios.post(
        `${creds.baseUrl}/api/add_to_dialer`,
        {
          token: creds.token,
          dialer_id: dialerId,
          phones: phones.map((p) => this.sanitizePhone(p)).join(','),
        },
        { headers: this.getHeaders(creds.token), timeout: 15000 }
      );

      return this.isProviderSuccess(response.data, response.status);
    } catch (error) {
      logger.error('Failed to add contacts to IVR dialer', { error: (error as Error).message, dialerId });
      return false;
    }
  }

  /**
   * Dispatch registered outgoing CRM webhooks asynchronously with HMAC signature & retry-once backoff
   */
  async dispatchOutgoingWebhooks(eventName: string, eventPayload: Record<string, unknown>): Promise<void> {
    try {
      const pool = getPool();
      const hooksRes = await pool.request().query<{ id: string; url: string; secret_key: string; events_json: string }>(
        'SELECT id, url, secret_key, events_json FROM ivr_webhooks WHERE is_active = 1'
      );
      if (!hooksRes.recordset.length) return;

      const body = { event: eventName, timestamp: new Date().toISOString(), data: eventPayload };
      const bodyStr = JSON.stringify(body);

      for (const hook of hooksRes.recordset) {
        if (!hook.url || !hook.url.startsWith('http')) continue;
        try {
          if (hook.events_json) {
            const subscribed = JSON.parse(hook.events_json);
            if (Array.isArray(subscribed) && subscribed.length > 0) {
              const matches = subscribed.some((e: string) => {
                const norm = String(e).toLowerCase();
                return norm === '*' || norm === 'all' || norm === eventName.toLowerCase() || norm === 'call_logs' || norm === 'live_events';
              });
              if (!matches) continue;
            }
          }
        } catch {}

        const sig = hook.secret_key
          ? crypto.createHmac('sha256', hook.secret_key).update(bodyStr).digest('hex')
          : '';

        let statusCode = 0;
        let respData: unknown = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const resp = await axios.post(hook.url, body, {
              headers: {
                'Content-Type': 'application/json',
                ...(sig ? { 'X-IVR-Signature': sig } : {}),
                'X-IVR-Event': eventName,
              },
              timeout: 5000,
            });
            statusCode = resp.status;
            respData = resp.data;
            break;
          } catch (err: any) {
            statusCode = err.response?.status || 500;
            respData = err.response?.data || { error: err.message };
          }
        }
        await this.logApiExecution('After Call', hook.url, 'POST', body, respData, statusCode);
      }
    } catch {
      // Never block call flow on webhook forwarding
    }
  }

  private isAuthFailure(httpStatus?: number, data?: any): boolean {
    const msg = String(data?.message || '').toLowerCase();
    return (
      httpStatus === 401 ||
      httpStatus === 403 ||
      data?.status === 401 ||
      data?.status === 403 ||
      msg.includes('token invalid') ||
      msg.includes('invalid token') ||
      (msg.includes('token') && (data?.status === false || data?.success === false))
    );
  }

  /**
   * Test IVR API connection using lightweight read-only endpoints.
   */
  async testConnection(): Promise<{ connected: boolean; message: string; baseUrl: string }> {
    const creds = await this.getCredentials();
    if (!creds.token) {
      return {
        connected: false,
        message: 'IVR API Token is not configured. Please add IVR_API_TOKEN to backend/.env or under Settings -> Calling.',
        baseUrl: creds.baseUrl,
      };
    }

    const headers = this.getHeaders(creds.token);

    // 1. Primary lightweight read-only check: GET /api/get_agents
    try {
      const agentResp = await axios.get(`${creds.baseUrl}/api/get_agents`, {
        headers,
        timeout: 15000,
      });

      if (this.isAuthFailure(agentResp.status, agentResp.data)) {
        return {
          connected: false,
          message: 'Invalid IVR Solutions API Token. Please check and copy your valid token.',
          baseUrl: creds.baseUrl,
        };
      }

      if (agentResp.status === 200 && this.isProviderSuccess(agentResp.data, agentResp.status)) {
        return {
          connected: true,
          message: 'IVR Solutions API gateway is reachable and token is authenticated successfully.',
          baseUrl: creds.baseUrl,
        };
      }
    } catch (agentErr: any) {
      if (this.isAuthFailure(agentErr.response?.status, agentErr.response?.data)) {
        return {
          connected: false,
          message: 'Invalid IVR Solutions API Token. Please check and copy your valid token.',
          baseUrl: creds.baseUrl,
        };
      }
      // Non-auth error on get_agents -> verify via documented call_logs fallback below
    }

    // 2. Fallback read-only check: POST /api/call_logs (limited to today with orderby + 20s timeout)
    try {
      const today = new Date().toISOString().split('T')[0];
      const response = await axios.post(
        `${creds.baseUrl}/api/call_logs`,
        { token: creds.token, from_date: today, to_date: today, orderby: 'desc' },
        { headers, timeout: 20000 }
      );

      if (this.isAuthFailure(response.status, response.data)) {
        return {
          connected: false,
          message: 'Invalid IVR Solutions API Token. Please check and copy your valid token.',
          baseUrl: creds.baseUrl,
        };
      }

      if (response.status === 200 || response.data?.status === 405) {
        return {
          connected: true,
          message: 'IVR Solutions API gateway is reachable and token is authenticated successfully.',
          baseUrl: creds.baseUrl,
        };
      }
      return {
        connected: false,
        message: `IVR API returned status code ${response.status}`,
        baseUrl: creds.baseUrl,
      };
    } catch (error: any) {
      const respData = error.response?.data;
      // api.ivrsolutions.in returns HTTP 405 or {status: 405, message: "No records found"} when authenticated with 0 calls today
      if (respData?.status === 405 || String(respData?.message).toLowerCase().includes('no records')) {
        return {
          connected: true,
          message: 'IVR Solutions API gateway is reachable and token is authenticated successfully.',
          baseUrl: creds.baseUrl,
        };
      }
      if (this.isAuthFailure(error.response?.status, respData)) {
        return {
          connected: false,
          message: 'Invalid IVR Solutions API Token. Please check and copy your valid token.',
          baseUrl: creds.baseUrl,
        };
      }
      return {
        connected: false,
        message: respData?.message || error.message || 'Connection to https://api.ivrsolutions.in timed out',
        baseUrl: creds.baseUrl,
      };
    }
  }
}

export const ivrService = new IVRService();
