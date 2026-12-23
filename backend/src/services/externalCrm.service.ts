import axios, { AxiosError } from 'axios';
import { env } from '../config/environment';
import { logger } from '../utils/logger';
import {
  AllPaymentsConfigError,
  AllPaymentsUpstreamError,
} from './allPayments.service';

function getExternalApiBase(subPath: string): { endpointBase: string; apiKey: string } {
  const rawBase = (process.env.AUTOMATIONCAFE_API_BASE_URL ?? env.AUTOMATIONCAFE_API_BASE_URL ?? '').trim();
  const apiKey = (process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY ?? env.AUTOMATIONCAFE_PAYMENTS_API_KEY ?? '').trim();

  if (!rawBase || !apiKey) {
    throw new AllPaymentsConfigError(
      'External AutomationCafe API is not configured on this server (missing AUTOMATIONCAFE_API_BASE_URL or AUTOMATIONCAFE_PAYMENTS_API_KEY).'
    );
  }

  let origin = rawBase.replace(/\/+$/, '');
  origin = origin.replace(/\/api\/v1\/external.*$/i, '');
  const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return {
    endpointBase: `${origin}/api/v1/external${cleanSub}`,
    apiKey,
  };
}

function scrubSecret(text: string, secret?: string): string {
  if (!secret || !text) return text;
  return text.split(secret).join('[REDACTED]');
}

function handleExternalError(error: unknown, operation: string, apiKey?: string): never {
  if (error instanceof AllPaymentsConfigError || error instanceof AllPaymentsUpstreamError) {
    throw error;
  }

  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<any>;
    const upstreamStatus = axiosErr.response?.status;
    let rawMsg =
      (typeof axiosErr.response?.data?.message === 'string' && axiosErr.response.data.message) ||
      (typeof axiosErr.response?.data?.error === 'string' && axiosErr.response.data.error) ||
      axiosErr.message ||
      'Upstream external CRM API request failed';

    // Handle Buffer response error payload (e.g., from binary Excel download)
    if (Buffer.isBuffer(axiosErr.response?.data)) {
      try {
        const parsed = JSON.parse(axiosErr.response.data.toString('utf8'));
        if (typeof parsed?.message === 'string') rawMsg = parsed.message;
      } catch {
        // Keep fallback
      }
    }

    const upstreamMessage = scrubSecret(rawMsg, apiKey);
    logger.error('AutomationCafe External CRM request failed', {
      operation,
      upstreamStatus: upstreamStatus ?? null,
      code: axiosErr.code ?? null,
      message: upstreamMessage,
    });

    if (upstreamStatus === 401 || upstreamStatus === 403) {
      throw new AllPaymentsUpstreamError(
        'External AutomationCafe API authentication failed on server configuration.',
        502
      );
    }
    if (upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500) {
      throw new AllPaymentsUpstreamError(upstreamMessage, upstreamStatus);
    }
    if (axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ETIMEDOUT') {
      throw new AllPaymentsUpstreamError('External AutomationCafe API request timed out.', 504);
    }
    throw new AllPaymentsUpstreamError(upstreamMessage, 502);
  }

  const msg = scrubSecret((error as Error)?.message || 'Failed to contact External AutomationCafe API', apiKey);
  logger.error('Unexpected error in ExternalCrmService', { operation, message: msg });
  throw new AllPaymentsUpstreamError(msg, 502);
}

function pickCleanParams(
  rawQuery: Record<string, any>,
  allowedKeys: string[]
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const key of allowedKeys) {
    const val = rawQuery[key];
    if (val === undefined || val === null) continue;
    const str = String(val).trim();
    if (str === '') continue;
    if (key === 'page' || key === 'pageSize') {
      const n = Number(str);
      if (Number.isFinite(n) && n >= 1) {
        out[key] = key === 'pageSize' ? Math.min(200, Math.floor(n)) : Math.floor(n);
      }
    } else {
      out[key] = str.slice(0, 150);
    }
  }
  return out;
}

function sanitizeUserPayload(user: any): any {
  if (!user || typeof user !== 'object') return user;
  const { Password: _p1, password: _p2, PasswordHash: _p3, password_hash: _p4, ...safe } = user;
  return safe;
}

export class ExternalCrmService {
  // ==========================================
  // MODULE 1: DEVICE MANAGEMENT
  // ==========================================
  async getDevices(query: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/devices');
    const params = pickCleanParams(query, [
      'page',
      'pageSize',
      'search',
      'appVersion',
      'deviceType',
      'userId',
      'dateFrom',
      'dateTo',
    ]);
    if (params.pageSize && Number(params.pageSize) > 100) params.pageSize = 100;

    try {
      const res = await axios.get(endpointBase, {
        params,
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'getDevices', apiKey);
    }
  }

  async getDeviceStats() {
    const { endpointBase, apiKey } = getExternalApiBase('/devices');
    try {
      const res = await axios.get(`${endpointBase}/stats`, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'getDeviceStats', apiKey);
    }
  }

  async getDeviceVersions(query: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/devices');
    const params = pickCleanParams(query, ['appVersion', 'search', 'dateFrom', 'fromDate', 'dateTo', 'toDate']);
    try {
      const res = await axios.get(`${endpointBase}/versions`, {
        params,
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'getDeviceVersions', apiKey);
    }
  }

  async exportDevices(query: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/devices');
    const params = pickCleanParams(query, ['search', 'appVersion', 'deviceType', 'userId', 'dateFrom', 'dateTo']);
    try {
      const res = await axios.get(`${endpointBase}/export`, {
        params,
        timeout: 60000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'exportDevices', apiKey);
    }
  }

  async updateDeviceType(deviceId: string, deviceType: 'Server' | 'Client' | 'Remote') {
    const { endpointBase, apiKey } = getExternalApiBase('/devices');
    try {
      const res = await axios.patch(
        `${endpointBase}/${encodeURIComponent(deviceId)}/type`,
        { deviceType },
        {
          timeout: 30000,
          headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        }
      );
      return res.data;
    } catch (err) {
      handleExternalError(err, 'updateDeviceType', apiKey);
    }
  }

  async deleteDevice(deviceId: string) {
    const { endpointBase, apiKey } = getExternalApiBase('/devices');
    try {
      const res = await axios.delete(`${endpointBase}/${encodeURIComponent(deviceId)}`, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'deleteDevice', apiKey);
    }
  }

  // ==========================================
  // MODULE 2: USER MANAGEMENT
  // ==========================================
  async getUsers(query: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    const params = pickCleanParams(query, [
      'page',
      'pageSize',
      'search',
      'status',
      'plan',
      'paymentType',
      'grantedBy',
      'pdfScan',
      'fromDate',
      'toDate',
    ]);
    try {
      const res = await axios.get(endpointBase, {
        params,
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      const payload = res.data || {};
      if (Array.isArray(payload.data)) {
        payload.data = payload.data.map(sanitizeUserPayload);
      }
      return payload;
    } catch (err) {
      handleExternalError(err, 'getUsers', apiKey);
    }
  }

  async getPlans() {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.get(`${endpointBase}/plans`, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'getPlans', apiKey);
    }
  }

  async exportUsersExcel(query: Record<string, any>): Promise<{
    buffer: Buffer;
    contentType: string;
    contentDisposition: string;
  }> {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    const params = pickCleanParams(query, [
      'search',
      'status',
      'plan',
      'paymentType',
      'grantedBy',
      'pdfScan',
      'fromDate',
      'toDate',
    ]);
    params.format = 'xlsx';

    try {
      const res = await axios.get(`${endpointBase}/export/excel`, {
        params,
        timeout: 90000,
        responseType: 'arraybuffer',
        headers: { 'x-api-key': apiKey },
      });
      return {
        buffer: Buffer.from(res.data),
        contentType: String(
          res.headers['content-type'] ||
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ),
        contentDisposition: String(
          res.headers['content-disposition'] ||
            'attachment; filename="automationcafe_users_export.xlsx"'
        ),
      };
    } catch (err) {
      handleExternalError(err, 'exportUsersExcel', apiKey);
    }
  }

  async getUserById(id: string) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.get(`${endpointBase}/${encodeURIComponent(id)}`, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      const payload = res.data || {};
      if (payload.data) {
        payload.data = sanitizeUserPayload(payload.data);
      }
      return payload;
    } catch (err) {
      handleExternalError(err, 'getUserById', apiKey);
    }
  }

  async createUser(body: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.post(endpointBase, body, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      const payload = res.data || {};
      if (payload.data) payload.data = sanitizeUserPayload(payload.data);
      return payload;
    } catch (err) {
      handleExternalError(err, 'createUser', apiKey);
    }
  }

  async updateUser(id: string, body: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.put(`${endpointBase}/${encodeURIComponent(id)}`, body, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      const payload = res.data || {};
      if (payload.data) payload.data = sanitizeUserPayload(payload.data);
      return payload;
    } catch (err) {
      handleExternalError(err, 'updateUser', apiKey);
    }
  }

  async toggleUserStatus(id: string) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.patch(
        `${endpointBase}/${encodeURIComponent(id)}/toggle-status`,
        {},
        {
          timeout: 30000,
          headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        }
      );
      return res.data;
    } catch (err) {
      handleExternalError(err, 'toggleUserStatus', apiKey);
    }
  }

  async toggleUserPremium(id: string) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.patch(
        `${endpointBase}/${encodeURIComponent(id)}/toggle-premium`,
        {},
        {
          timeout: 30000,
          headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        }
      );
      return res.data;
    } catch (err) {
      handleExternalError(err, 'toggleUserPremium', apiKey);
    }
  }

  async grantUserPremium(id: string, body: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.post(`${endpointBase}/${encodeURIComponent(id)}/grant-premium`, body, {
        timeout: 45000,
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'grantUserPremium', apiKey);
    }
  }

  async extendUserTrial(id: string, body: Record<string, any>) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    const newExpiryDate = body.newExpiryDate ?? body.newExpiry;
    const pdfScannedLimit = body.pdfScannedLimit ?? body.pdfLimit;
    const bankPdfScannedLimit = body.bankPdfScannedLimit ?? body.bankLimit;
    const payload = {
      newExpiryDate,
      newExpiry: newExpiryDate,
      pdfScannedLimit,
      pdfLimit: pdfScannedLimit,
      bankPdfScannedLimit,
      bankLimit: bankPdfScannedLimit,
      resetScans: Boolean(body.resetScans),
      sendEmail: body.sendEmail !== false,
    };
    try {
      const res = await axios.post(`${endpointBase}/${encodeURIComponent(id)}/extend-trial`, payload, {
        timeout: 45000,
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'extendUserTrial', apiKey);
    }
  }

  async updateUserDeviceType(
    userId: string,
    deviceId: string,
    deviceType: 'Server' | 'Client' | 'Remote'
  ) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.patch(
        `${endpointBase}/${encodeURIComponent(userId)}/devices/${encodeURIComponent(deviceId)}/type`,
        { deviceType },
        {
          timeout: 30000,
          headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        }
      );
      return res.data;
    } catch (err) {
      handleExternalError(err, 'updateUserDeviceType', apiKey);
    }
  }

  async deleteUserDevice(userId: string, deviceId: string) {
    const { endpointBase, apiKey } = getExternalApiBase('/users');
    try {
      const res = await axios.delete(
        `${endpointBase}/${encodeURIComponent(userId)}/devices/${encodeURIComponent(deviceId)}`,
        {
          timeout: 30000,
          headers: { 'x-api-key': apiKey, Accept: 'application/json' },
        }
      );
      return res.data;
    } catch (err) {
      handleExternalError(err, 'deleteUserDevice', apiKey);
    }
  }

  // ==========================================
  // MODULE 3 & 4: TALLY ENQUIRE & PARTNER ENQUIRE
  // (Strictly excludes Contact Messages)
  // ==========================================
  async getTallyInquiries() {
    const { endpointBase, apiKey } = getExternalApiBase('/inquiries/tally-partner');
    try {
      const res = await axios.get(endpointBase, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'getTallyInquiries', apiKey);
    }
  }

  async updateTallyInquiry(id: string, body: { isContacted: boolean; responseText?: string | null }) {
    const { endpointBase, apiKey } = getExternalApiBase('/inquiries/tally-partner');
    try {
      const res = await axios.patch(`${endpointBase}/${encodeURIComponent(id)}`, body, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'updateTallyInquiry', apiKey);
    }
  }

  async deleteTallyInquiry(id: string) {
    const { endpointBase, apiKey } = getExternalApiBase('/inquiries/tally-partner');
    try {
      const res = await axios.delete(`${endpointBase}/${encodeURIComponent(id)}`, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'deleteTallyInquiry', apiKey);
    }
  }

  async getPartnerInquiries() {
    const { endpointBase, apiKey } = getExternalApiBase('/inquiries/partner');
    try {
      const res = await axios.get(endpointBase, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'getPartnerInquiries', apiKey);
    }
  }

  async updatePartnerInquiry(id: string, body: { isContacted: boolean }) {
    const { endpointBase, apiKey } = getExternalApiBase('/inquiries/partner');
    try {
      const res = await axios.patch(`${endpointBase}/${encodeURIComponent(id)}`, body, {
        timeout: 30000,
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      return res.data;
    } catch (err) {
      handleExternalError(err, 'updatePartnerInquiry', apiKey);
    }
  }
}

export const externalCrmService = new ExternalCrmService();
