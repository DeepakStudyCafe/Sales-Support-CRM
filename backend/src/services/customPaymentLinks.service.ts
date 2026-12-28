import axios, { AxiosError } from 'axios';
import { env } from '../config/environment';
import { logger } from '../utils/logger';
import {
  AllPaymentsConfigError,
  AllPaymentsUpstreamError,
} from './allPayments.service';

export const ALLOWED_FIXED_LINK_AMOUNTS = [
  1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000, 15000,
] as const;

export interface CrmActorInfo {
  id?: string | number | null;
  fullName?: string | null;
  email?: string | null;
  roleName?: string | null;
}

export interface CreateCustomPaymentLinkPayload {
  paymentType: 'FIXED' | 'CUSTOMER_ENTERED';
  baseAmountInr?: number;
  description: string;
  expiresAt: string;
}

function getUpstreamConfig(): { endpointBase: string; apiKey: string } {
  const rawBase = (
    process.env.AUTOMATIONCAFE_API_BASE_URL ??
    env.AUTOMATIONCAFE_API_BASE_URL ??
    ''
  ).trim();
  const apiKey = (
    process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY ??
    process.env.EXTERNAL_CRM_API_KEY ??
    env.AUTOMATIONCAFE_PAYMENTS_API_KEY ??
    ''
  ).trim();

  if (!rawBase || !apiKey) {
    throw new AllPaymentsConfigError(
      'External Custom Payment Links integration is not configured on this server (missing AUTOMATIONCAFE_API_BASE_URL or AUTOMATIONCAFE_PAYMENTS_API_KEY).'
    );
  }

  let origin = rawBase.replace(/\/+$/, '');
  origin = origin.replace(/\/api\/v1\/external.*$/i, '');

  return {
    endpointBase: `${origin}/api/v1/external/custom-payment-links`,
    apiKey,
  };
}

function sanitizeHeaderValue(value: unknown, maxLen = 160): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function buildUpstreamHeaders(
  apiKey: string,
  actor?: CrmActorInfo
): Record<string, string> {
  const headers: Record<string, string> = {
    'x-api-key': apiKey,
    Accept: 'application/json',
  };

  if (actor) {
    const rawId = actor.id !== undefined && actor.id !== null ? String(actor.id).trim() : '';
    if (/^\d+$/.test(rawId)) {
      headers['x-crm-actor-id'] = rawId;
    }

    const actorName = sanitizeHeaderValue(actor.fullName || actor.email || 'CRM Admin', 120);
    if (actorName) {
      headers['x-crm-actor-name'] = actorName;
    }

    const actorEmail = sanitizeHeaderValue(actor.email || '', 160);
    if (actorEmail) {
      headers['x-crm-actor-email'] = actorEmail;
    }

    const actorRole = sanitizeHeaderValue(actor.roleName || '', 80);
    if (actorRole) {
      headers['x-crm-actor-role'] = actorRole;
    }
  }

  return headers;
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
      'Upstream custom payment links service request failed';
    const upstreamMessage = scrubSecret(rawMsg, apiKey);

    logger.error('StudyCafeTools Custom Payment Links upstream request failed', {
      operation,
      upstreamStatus: upstreamStatus ?? null,
      code: axiosErr.code ?? null,
      message: upstreamMessage,
    });

    if (upstreamStatus === 401 || upstreamStatus === 403) {
      throw new AllPaymentsUpstreamError(
        'External Custom Payment Links API authentication failed on server configuration.',
        502
      );
    }
    if (upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500) {
      throw new AllPaymentsUpstreamError(upstreamMessage, upstreamStatus);
    }
    if (axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ETIMEDOUT') {
      throw new AllPaymentsUpstreamError('External Custom Payment Links API request timed out.', 504);
    }
    throw new AllPaymentsUpstreamError(upstreamMessage, 502);
  }

  const msg = scrubSecret(
    (error as Error)?.message || 'Failed to contact External Custom Payment Links API',
    apiKey
  );
  logger.error('Unexpected error in CustomPaymentLinksService', { operation, message: msg });
  throw new AllPaymentsUpstreamError(msg, 502);
}

function assertValidLinkIdentifier(idOrUuid: string): string {
  const clean = String(idOrUuid || '').trim();
  if (!clean || !/^[a-zA-Z0-9_-]{1,80}$/.test(clean)) {
    throw new AllPaymentsUpstreamError('Invalid custom payment link identifier', 400);
  }
  return clean;
}

export function buildCustomLinksListParams(query: Record<string, any>): Record<string, string | number> {
  const params: Record<string, string | number> = {};

  if (query.page !== undefined && query.page !== '') {
    const p = Number(query.page);
    if (Number.isFinite(p) && p >= 1) params.page = Math.floor(p);
  }
  if (query.limit !== undefined && query.limit !== '') {
    const l = Number(query.limit);
    if (Number.isFinite(l) && l >= 1) params.limit = Math.min(100, Math.floor(l));
  }
  if (query.search && String(query.search).trim()) {
    params.search = String(query.search).trim().slice(0, 120);
  }
  if (query.status && String(query.status).trim()) {
    params.status = String(query.status).trim().toUpperCase().slice(0, 30);
  }
  if (query.paymentType && String(query.paymentType).trim()) {
    params.paymentType = String(query.paymentType).trim().toUpperCase().slice(0, 30);
  }
  if (query.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(String(query.fromDate).trim())) {
    params.fromDate = String(query.fromDate).trim();
  }
  if (query.toDate && /^\d{4}-\d{2}-\d{2}$/.test(String(query.toDate).trim())) {
    params.toDate = String(query.toDate).trim();
  }
  if (query.createdByAdminId !== undefined && String(query.createdByAdminId).trim() !== '') {
    const cid = String(query.createdByAdminId).trim();
    if (/^\d+$/.test(cid)) {
      params.createdByAdminId = Number(cid);
    }
  }

  return params;
}

export function buildLinkCustomersParams(query: Record<string, any>): Record<string, string | number> {
  const params: Record<string, string | number> = {};

  if (query.page !== undefined && query.page !== '') {
    const p = Number(query.page);
    if (Number.isFinite(p) && p >= 1) params.page = Math.floor(p);
  }
  if (query.limit !== undefined && query.limit !== '') {
    const l = Number(query.limit);
    if (Number.isFinite(l) && l >= 1) params.limit = Math.min(100, Math.floor(l));
  }
  if (query.search && String(query.search).trim()) {
    params.search = String(query.search).trim().slice(0, 120);
  }
  if (query.status && String(query.status).trim()) {
    params.status = String(query.status).trim().toUpperCase().slice(0, 30);
  }

  return params;
}

export class CustomPaymentLinksService {
  async listLinks(query: Record<string, any>, actor?: CrmActorInfo) {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const params = buildCustomLinksListParams({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      ...query,
    });

    try {
      const res = await axios.get(`${endpointBase}`, {
        params,
        timeout: 30000,
        headers: buildUpstreamHeaders(apiKey, actor),
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'listLinks', apiKey);
    }
  }

  async createLink(payload: CreateCustomPaymentLinkPayload, actor?: CrmActorInfo) {
    const { endpointBase, apiKey } = getUpstreamConfig();

    try {
      const body: Record<string, unknown> = {
        paymentType: payload.paymentType,
        description: payload.description.trim(),
        expiresAt: payload.expiresAt,
      };
      if (payload.paymentType === 'FIXED' && payload.baseAmountInr !== undefined) {
        body.baseAmountInr = payload.baseAmountInr;
      }

      const res = await axios.post(`${endpointBase}`, body, {
        timeout: 30000,
        headers: {
          ...buildUpstreamHeaders(apiKey, actor),
          'Content-Type': 'application/json',
        },
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'createLink', apiKey);
    }
  }

  async getCreatorSummary(actor?: CrmActorInfo) {
    const { endpointBase, apiKey } = getUpstreamConfig();

    try {
      const res = await axios.get(`${endpointBase}/reports/summary`, {
        timeout: 30000,
        headers: buildUpstreamHeaders(apiKey, actor),
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'getCreatorSummary', apiKey);
    }
  }

  async getLinkById(idOrUuid: string, actor?: CrmActorInfo) {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const cleanId = assertValidLinkIdentifier(idOrUuid);

    try {
      const res = await axios.get(`${endpointBase}/${encodeURIComponent(cleanId)}`, {
        timeout: 30000,
        headers: buildUpstreamHeaders(apiKey, actor),
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'getLinkById', apiKey);
    }
  }

  async getLinkCustomers(
    idOrUuid: string,
    query: Record<string, any>,
    actor?: CrmActorInfo
  ) {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const cleanId = assertValidLinkIdentifier(idOrUuid);
    const params = buildLinkCustomersParams({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      ...query,
    });

    try {
      const res = await axios.get(`${endpointBase}/${encodeURIComponent(cleanId)}/customers`, {
        params,
        timeout: 30000,
        headers: buildUpstreamHeaders(apiKey, actor),
      });
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'getLinkCustomers', apiKey);
    }
  }

  async cancelLink(idOrUuid: string, actor?: CrmActorInfo) {
    const { endpointBase, apiKey } = getUpstreamConfig();
    const cleanId = assertValidLinkIdentifier(idOrUuid);

    try {
      const res = await axios.post(
        `${endpointBase}/${encodeURIComponent(cleanId)}/cancel`,
        {},
        {
          timeout: 30000,
          headers: {
            ...buildUpstreamHeaders(apiKey, actor),
            'Content-Type': 'application/json',
          },
        }
      );
      return res.data;
    } catch (err) {
      handleUpstreamError(err, 'cancelLink', apiKey);
    }
  }
}

export const customPaymentLinksService = new CustomPaymentLinksService();
