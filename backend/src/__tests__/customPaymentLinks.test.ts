import express from 'express';
import request from 'supertest';

const mockAxiosGet = jest.fn();
const mockAxiosPost = jest.fn();

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return {
    __esModule: true,
    default: {
      ...actual.default,
      get: (...args: any[]) => mockAxiosGet(...args),
      post: (...args: any[]) => mockAxiosPost(...args),
      isAxiosError: actual.default.isAxiosError,
    },
    isAxiosError: actual.default.isAxiosError,
  };
});

jest.mock('mssql', () => ({
  UniqueIdentifier: 'UniqueIdentifier',
  NVarChar: 'NVarChar',
  Int: 'Int',
}));

const mockDbQuery = jest.fn();
jest.mock('../config/database', () => ({
  getPool: jest.fn(() => ({
    request: () => {
      const r: any = {
        input: jest.fn(() => r),
        query: jest.fn((sqlText: string) => mockDbQuery(sqlText)),
      };
      return r;
    },
  })),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    NVarChar: 'NVarChar',
    Int: 'Int',
  },
}));

jest.mock('../config/redis', () => ({
  getRedis: jest.fn(() => ({
    status: 'ready',
    get: jest.fn(async () => null),
    setex: jest.fn(async () => 'OK'),
    del: jest.fn(async () => 1),
  })),
}));

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { authenticate } from '../middleware/auth.middleware';
import customPaymentLinksRoutes from '../routes/customPaymentLinks.routes';
import { errorHandler } from '../middleware/errorHandler.middleware';
import { generateAccessToken } from '../utils/jwt';
import {
  buildCustomLinksListParams,
  buildUpstreamHeaders,
  customPaymentLinksService,
} from '../services/customPaymentLinks.service';

describe('External Custom Payment Links Proxy & RBAC', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/custom-payment-links', authenticate, customPaymentLinksRoutes);
  app.use(errorHandler);

  const superAdminToken = generateAccessToken({
    userId: '11111111-1111-1111-1111-111111111111',
    email: 'super@crm.com',
    roleId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    roleName: 'Super Admin',
  });

  const salesToken = generateAccessToken({
    userId: '22222222-2222-2222-2222-222222222222',
    email: 'sales@crm.com',
    roleId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    roleName: 'Sales',
  });

  beforeEach(() => {
    mockAxiosGet.mockReset();
    mockAxiosPost.mockReset();
    mockDbQuery.mockReset();

    process.env.AUTOMATIONCAFE_API_BASE_URL = 'https://api.automationcafe.ai';
    process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY = 'custom-link-secret-key-never-leak';

    mockDbQuery.mockImplementation(async (sqlText: string) => {
      if (sqlText.includes('SELECT TOP 1 first_name, last_name FROM users')) {
        return { recordset: [{ first_name: 'Vikram', last_name: 'Joshi' }] };
      }
      return { recordset: [] };
    });
  });

  it('blocks unauthenticated and unauthorized roles cleanly via RBAC', async () => {
    const unauth = await request(app).get('/api/v1/custom-payment-links');
    expect(unauth.status).toBe(401);

    const salesGet = await request(app)
      .get('/api/v1/custom-payment-links')
      .set('Authorization', `Bearer ${salesToken}`);
    expect(salesGet.status).toBe(403);

    const salesCreate = await request(app)
      .post('/api/v1/custom-payment-links')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        paymentType: 'FIXED',
        baseAmountInr: 3000,
        description: 'Plan Upgrade',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
    expect(salesCreate.status).toBe(403);
    expect(mockAxiosPost).not.toHaveBeenCalled();
  });

  it('forwards x-api-key and sanitized CRM actor headers without UUID in x-crm-actor-id', () => {
    const headersWithUuid = buildUpstreamHeaders('secret-key', {
      id: '11111111-1111-1111-1111-111111111111',
      fullName: 'Vikram Joshi',
      email: 'super@crm.com',
      roleName: 'Super Admin',
    });
    expect(headersWithUuid['x-api-key']).toBe('secret-key');
    expect(headersWithUuid['x-crm-actor-id']).toBeUndefined();
    expect(headersWithUuid['x-crm-actor-name']).toBe('Vikram Joshi');
    expect(headersWithUuid['x-crm-actor-email']).toBe('super@crm.com');
    expect(headersWithUuid['x-crm-actor-role']).toBe('Super Admin');

    const headersWithInt = buildUpstreamHeaders('secret-key', {
      id: 42,
      fullName: 'Admin User',
      email: 'admin@crm.com',
      roleName: 'Admin',
    });
    expect(headersWithInt['x-crm-actor-id']).toBe('42');
  });

  it('validates fixed amount tiers and expiry date before calling upstream POST', async () => {
    const futureIso = new Date(Date.now() + 2 * 3600_000).toISOString();

    const invalidAmountRes = await request(app)
      .post('/api/v1/custom-payment-links')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        paymentType: 'FIXED',
        baseAmountInr: 2500,
        description: 'Invalid tier test',
        expiresAt: futureIso,
      });
    expect(invalidAmountRes.status).toBe(400);
    expect(mockAxiosPost).not.toHaveBeenCalled();

    const pastExpiryRes = await request(app)
      .post('/api/v1/custom-payment-links')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        paymentType: 'CUSTOMER_ENTERED',
        description: 'Past expiry check',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      });
    expect(pastExpiryRes.status).toBe(400);
    expect(mockAxiosPost).not.toHaveBeenCalled();

    mockAxiosPost.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 101,
          linkUuid: 'uuid-101',
          publicPaymentUrl: 'https://automationcafe.ai/pay/tok_101',
          paymentType: 'FIXED',
          baseAmountInr: 3000,
          status: 'ACTIVE',
        },
      },
    });

    const validRes = await request(app)
      .post('/api/v1/custom-payment-links')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        paymentType: 'FIXED',
        baseAmountInr: 3000,
        description: 'Pro Subscription Payment',
        expiresAt: futureIso,
      });

    expect(validRes.status).toBe(201);
    expect(validRes.body.data.publicPaymentUrl).toBe('https://automationcafe.ai/pay/tok_101');
    expect(mockAxiosPost).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/custom-payment-links',
      {
        paymentType: 'FIXED',
        baseAmountInr: 3000,
        description: 'Pro Subscription Payment',
        expiresAt: futureIso,
      },
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'custom-link-secret-key-never-leak',
          'x-crm-actor-name': 'Vikram Joshi',
          'x-crm-actor-email': 'super@crm.com',
          'x-crm-actor-role': 'Super Admin',
        }),
      })
    );
  });

  it('proxies list, creator summary, link details, customers, and cancel endpoints cleanly', async () => {
    mockAxiosGet.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ id: 101, description: 'Pro Plan', status: 'ACTIVE' }],
        summary: { totalLinks: 1, activeLinks: 1 },
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      },
    });
    const listRes = await request(app)
      .get('/api/v1/custom-payment-links?page=1&limit=20&status=ACTIVE')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);

    mockAxiosGet.mockResolvedValueOnce({
      data: { success: true, data: [{ createdByName: 'Vikram Joshi', totalLinksCreated: 3 }] },
    });
    const summaryRes = await request(app)
      .get('/api/v1/custom-payment-links/reports/summary')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(summaryRes.status).toBe(200);
    expect(mockAxiosGet).toHaveBeenLastCalledWith(
      'https://api.automationcafe.ai/api/v1/external/custom-payment-links/reports/summary',
      expect.any(Object)
    );

    mockAxiosGet.mockResolvedValueOnce({
      data: { success: true, data: { link: { id: 101 }, auditLogs: [] } },
    });
    const detailRes = await request(app)
      .get('/api/v1/custom-payment-links/101')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(detailRes.status).toBe(200);

    mockAxiosGet.mockResolvedValueOnce({
      data: { success: true, data: [], totals: { totalAttempts: 0 }, pagination: { page: 1, limit: 20 } },
    });
    const custRes = await request(app)
      .get('/api/v1/custom-payment-links/101/customers?status=PAID')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(custRes.status).toBe(200);

    mockAxiosPost.mockResolvedValueOnce({
      data: { success: true, message: 'Cancelled', data: { id: 101, status: 'CANCELLED' } },
    });
    const cancelRes = await request(app)
      .post('/api/v1/custom-payment-links/101/cancel')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
  });

  it('sanitizes list params and scrubs API key from upstream error messages', async () => {
    expect(
      buildCustomLinksListParams({
        page: 0,
        limit: 500,
        fromDate: 'bad',
        toDate: '2026-12-28',
        createdByAdminId: '15',
      })
    ).toEqual({
      limit: 100,
      toDate: '2026-12-28',
      createdByAdminId: 15,
    });

    mockAxiosGet.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Failed with custom-link-secret-key-never-leak',
      response: { status: 500, data: { message: 'Leak custom-link-secret-key-never-leak' } },
    });
    jest.spyOn(require('axios'), 'isAxiosError').mockReturnValueOnce(true);

    await expect(customPaymentLinksService.listLinks({ page: 1 })).rejects.toThrow('Leak [REDACTED]');
  });
});
