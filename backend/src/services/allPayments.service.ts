import axios, { AxiosError } from 'axios';
import { env } from '../config/environment';
import { logger } from '../utils/logger';

export class AllPaymentsConfigError extends Error {
  public readonly statusCode = 503;
  constructor(message = 'External All Payments Logs API is not configured on this server.') {
    super(message);
    this.name = 'AllPaymentsConfigError';
  }
}

export class AllPaymentsUpstreamError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'AllPaymentsUpstreamError';
    this.statusCode = statusCode;
  }
}

export interface AllPaymentsQuery {
  page?: number | string;
  limit?: number | string;
  gateway?: string;
  status?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
  minAmount?: number | string;
  maxAmount?: number | string;
  format?: string;
  ids?: string;
}

export interface AllPaymentsSummary {
  TotalTransactions: number;
  TotalRevenue: number;
  TotalSuccess: number;
  TotalFailed: number;
  TotalRefunded: number;
  RefundedAmount: number;
  TotalCreated: number;
}

export interface AllPaymentRecord {
  Id: number;
  Gateway: string;
  CustomerName?: string | null;
  PaymentId?: string | null;
  OrderId?: string | null;
  Amount: number;
  Currency?: string | null;
  Status: string;
  PaymentDate?: string | null;
  CustomerEmail?: string | null;
  CustomerContact?: string | null;
  Method?: string | null;
  RawData?: string | Record<string, unknown> | null;
  CreatedAt?: string | null;
}

export interface SafeGatewayOption {
  id: string;
  configured: boolean;
}

function getUpstreamConfig(): { endpointBase: string; apiKey: string } {
  const rawBase = (process.env.AUTOMATIONCAFE_API_BASE_URL ?? env.AUTOMATIONCAFE_API_BASE_URL ?? '').trim();
  const apiKey = (process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY ?? env.AUTOMATIONCAFE_PAYMENTS_API_KEY ?? '').trim();

  if (!rawBase || !apiKey) {
    throw new AllPaymentsConfigError(
      'External All Payments Logs integration is not configured on the server (missing AUTOMATIONCAFE_API_BASE_URL or AUTOMATIONCAFE_PAYMENTS_API_KEY).'
    );
  }

  let normalizedBase = rawBase.replace(/\/+$/, '');
  if (!normalizedBase.endsWith('/api/v1/external/all-payments')) {
    normalizedBase = `${normalizedBase}/api/v1/external/all-payments`;
  }

  return { endpointBase: normalizedBase, apiKey };
}

export function buildAllPaymentsFilterParams(query: AllPaymentsQuery): Record<string, string | number> {
  const params: Record<string, string | number> = {};

  if (query.page !== undefined && query.page !== '') {
    const p = Number(query.page);
    if (Number.isFinite(p) && p >= 1) params.page = Math.floor(p);
  }
  if (query.limit !== undefined && query.limit !== '') {
    const l = Number(query.limit);
    if (Number.isFinite(l) && l >= 1) params.limit = Math.min(200, Math.floor(l));
  }
  if (query.gateway && String(query.gateway).trim()) {
    params.gateway = String(query.gateway).trim().slice(0, 60);
  }
  if (query.status && String(query.status).trim()) {
    params.status = String(query.status).trim().slice(0, 40);
  }
  if (query.search && String(query.search).trim()) {
    params.search = String(query.search).trim().slice(0, 120);
  }
  if (query.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(String(query.fromDate).trim())) {
    params.fromDate = String(query.fromDate).trim();
  }
  if (query.toDate && /^\d{4}-\d{2}-\d{2}$/.test(String(query.toDate).trim())) {
    params.toDate = String(query.toDate).trim();
  }
  if (query.minAmount !== undefined && String(query.minAmount).trim() !== '') {
    const min = Number(query.minAmount);
    if (Number.isFinite(min) && min >= 0) params.minAmount = min;
  }
  if (query.maxAmount !== undefined && String(query.maxAmount).trim() !== '') {
    const max = Number(query.maxAmount);
    if (Number.isFinite(max) && max >= 0) params.maxAmount = max;
  }
  if (query.format && String(query.format).trim()) {
    params.format = String(query.format).trim().toLowerCase() === 'csv' ? 'csv' : 'json';
  }
  if (query.ids && String(query.ids).trim()) {
    const safeIds = String(query.ids)
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s));
    if (safeIds.length > 0) {
      params.ids = safeIds.join(',');
    }
  }

  return params;
}

function scrubSecret(text: string, secret?: string): string {
  if (!secret || !text) return text;
  return text.split(secret).join('[REDACTED]');
}

function handleUpstreamError(error: unknown, operation: string, apiKey?: string): never {
  if (error instanceof AllPaymentsConfigError || error instanceof AllPaymentsUpstreamError) {
    throw error;
  }

  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<any>;
    const upstreamStatus = axiosErr.response?.status;
    const rawMsg =
      (typeof axiosErr.response?.data?.message === 'string' && axiosErr.response.data.message) ||
      (typeof axiosErr.response?.data?.error === 'string' && axiosErr.response.data.error) ||
      axiosErr.message ||
      'Upstream payment logs service request failed';
    const upstreamMessage = scrubSecret(rawMsg, apiKey);

    logger.error('AutomationCafe All Payments upstream request failed', {
      operation,
      upstreamStatus: upstreamStatus ?? null,
      code: axiosErr.code ?? null,
      message: upstreamMessage,
    });

    if (upstreamStatus === 401 || upstreamStatus === 403) {
      throw new AllPaymentsUpstreamError(
        'External Payments API authentication failed on server configuration.',
        502
      );
    }
    if (upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500) {
      throw new AllPaymentsUpstreamError(upstreamMessage, upstreamStatus);
    }
    if (axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ETIMEDOUT') {
      throw new AllPaymentsUpstreamError('External Payments API request timed out.', 504);
    }
    throw new AllPaymentsUpstreamError(upstreamMessage, 502);
  }

  const msg = scrubSecret((error as Error)?.message || 'Failed to contact External Payments API', apiKey);
  logger.error('Unexpected error in AllPaymentsService', { operation, message: msg });
  throw new AllPaymentsUpstreamError(msg, 502);
}

export class AllPaymentsService {
  async getPayments(query: AllPaymentsQuery): Promise<{
    success: boolean;
    data: AllPaymentRecord[];
    pagination: {
      page: number;
      limit: number;
      totalPages: number;
      totalRecords: number;
    };
    summary: AllPaymentsSummary;
  }> {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const params = buildAllPaymentsFilterParams({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      gateway: query.gateway,
      status: query.status,
      search: query.search,
      fromDate: query.fromDate,
      toDate: query.toDate,
      minAmount: query.minAmount,
      maxAmount: query.maxAmount,
    });

    try {
      const res = await axios.get(`${endpointBase}/`, {
        params,
        timeout: 30000,
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'getPayments', apiKey);
    }
  }

  async getSummary(query: AllPaymentsQuery): Promise<{
    success: boolean;
    summary: AllPaymentsSummary;
  }> {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const params = buildAllPaymentsFilterParams({
      gateway: query.gateway,
      status: query.status,
      search: query.search,
      fromDate: query.fromDate,
      toDate: query.toDate,
      minAmount: query.minAmount,
      maxAmount: query.maxAmount,
    });

    try {
      const res = await axios.get(`${endpointBase}/summary`, {
        params,
        timeout: 30000,
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'getSummary', apiKey);
    }
  }

  async exportPayments(query: AllPaymentsQuery): Promise<{
    format: 'json' | 'csv';
    payload: any;
  }> {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const format = String(query.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
    const params = buildAllPaymentsFilterParams({
      format,
      ids: query.ids,
      gateway: query.gateway,
      status: query.status,
      search: query.search,
      fromDate: query.fromDate,
      toDate: query.toDate,
      minAmount: query.minAmount,
      maxAmount: query.maxAmount,
    });

    try {
      const res = await axios.get(`${endpointBase}/export`, {
        params,
        timeout: 60000,
        responseType: format === 'csv' ? 'text' : 'json',
        headers: {
          'x-api-key': apiKey,
          Accept: format === 'csv' ? 'text/csv' : 'application/json',
        },
      });
      return { format, payload: res.data };
    } catch (err) {
      handleUpstreamError(err, 'exportPayments', apiKey);
    }
  }

  async syncPayments(input?: { gateway?: string; mode?: string }): Promise<{
    success: boolean;
    message?: string;
    totalSynced?: number;
    totalNew?: number;
    totalUpdated?: number;
    skippedAccounts?: Array<{ gateway?: string; reason?: string } | string>;
    failedAccounts?: Array<{ gateway?: string; error?: string; reason?: string } | string>;
    summary?: AllPaymentsSummary;
  }> {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const body = {
      gateway: input?.gateway && String(input.gateway).trim() ? String(input.gateway).trim() : 'ALL',
      mode: input?.mode && String(input.mode).trim() ? String(input.mode).trim() : 'incremental',
    };

    try {
      const res = await axios.post(`${endpointBase}/sync`, body, {
        timeout: 120000,
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'syncPayments', apiKey);
    }
  }

  async getGateways(): Promise<SafeGatewayOption[]> {
    const { endpointBase, apiKey } = getUpstreamConfig();

    try {
      const res = await axios.get(`${endpointBase}/gateways`, {
        timeout: 15000,
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
      });

      const rawList = Array.isArray(res.data?.gateways)
        ? res.data.gateways
        : Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data)
            ? res.data
            : [];

      return rawList
        .map((item: any) => ({
          id: String(item?.id ?? item?.name ?? '').trim(),
          configured: Boolean(item?.configured),
        }))
        .filter((item: SafeGatewayOption) => item.id.length > 0);
    } catch (err) {
      handleUpstreamError(err, 'getGateways', apiKey);
    }
  }
}

export const allPaymentsService = new AllPaymentsService();
