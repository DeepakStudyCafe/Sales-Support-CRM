import fs from 'fs';
import path from 'path';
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
  Decimal: jest.fn(() => 'Decimal'),
  Bit: 'Bit',
  Date: 'Date',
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

const mockRedisGet = jest.fn(async () => null);
const mockRedisSetex = jest.fn(async () => 'OK');
const mockRedisDel = jest.fn(async () => 1);
jest.mock('../config/redis', () => ({
  getRedis: jest.fn(() => ({
    status: 'ready',
    get: mockRedisGet,
    setex: mockRedisSetex,
    del: mockRedisDel,
  })),
}));

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { authenticate } from '../middleware/auth.middleware';
import allPaymentsRoutes from '../routes/allPayments.routes';
import { errorHandler } from '../middleware/errorHandler.middleware';
import { generateAccessToken } from '../utils/jwt';
import { allPaymentsService, buildAllPaymentsFilterParams } from '../services/allPayments.service';

describe('External All Payments Logs Integration & RBAC', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/all-payments', authenticate, allPaymentsRoutes);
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

  const viewOnlyToken = generateAccessToken({
    userId: '33333333-3333-3333-3333-333333333333',
    email: 'viewer@crm.com',
    roleId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    roleName: 'Support',
  });

  beforeEach(() => {
    mockAxiosGet.mockReset();
    mockAxiosPost.mockReset();
    mockDbQuery.mockReset();
    mockRedisGet.mockReset();
    mockRedisGet.mockResolvedValue(null);

    process.env.AUTOMATIONCAFE_API_BASE_URL = 'https://api.automationcafe.ai';
    process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY = 'test-secret-api-key-never-leak';

    mockDbQuery.mockImplementation(async (sqlText: string) => {
      if (sqlText.includes('FROM users u')) {
        // Default DB permission query mock returns empty for Sales (no access)
        return { recordset: [] };
      }
      return { recordset: [] };
    });
  });

  afterAll(() => {
    delete process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY;
  });

  it('registers RBAC permissions without creating any local payment tables or schemas', () => {
    const permFilePath = path.resolve(__dirname, '../config/allPaymentsPermissions.ts');
    const content = fs.readFileSync(permFilePath, 'utf-8');
    expect(content).not.toMatch(/CREATE\s+TABLE/i);
    expect(content).not.toMatch(/ALTER\s+TABLE/i);
    expect(content).toContain("module = 'all-payments-logs'");
  });

  it('fails safely with HTTP 503 when AUTOMATIONCAFE_PAYMENTS_API_KEY is missing', async () => {
    process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY = '';

    const res = await request(app)
      .get('/api/v1/all-payments')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('not configured');
    expect(mockAxiosGet).not.toHaveBeenCalled();
  });

  it('blocks unauthenticated requests with HTTP 401', async () => {
    const res = await request(app).get('/api/v1/all-payments');
    expect(res.status).toBe(401);
    expect(mockAxiosGet).not.toHaveBeenCalled();
  });

  it('blocks unauthorized roles (403) across list, summary, export, gateways, and sync', async () => {
    const endpoints = [
      request(app).get('/api/v1/all-payments').set('Authorization', `Bearer ${salesToken}`),
      request(app).get('/api/v1/all-payments/summary').set('Authorization', `Bearer ${salesToken}`),
      request(app).get('/api/v1/all-payments/export?format=json').set('Authorization', `Bearer ${salesToken}`),
      request(app).get('/api/v1/all-payments/gateways').set('Authorization', `Bearer ${salesToken}`),
      request(app).post('/api/v1/all-payments/sync').set('Authorization', `Bearer ${salesToken}`).send({}),
    ];

    const results = await Promise.all(endpoints);
    for (const r of results) {
      expect(r.status).toBe(403);
    }
    expect(mockAxiosGet).not.toHaveBeenCalled();
    expect(mockAxiosPost).not.toHaveBeenCalled();
  });

  it('strips financial summary when user has view permission without summary permission', async () => {
    mockDbQuery.mockImplementation(async (sqlText: string) => {
      if (sqlText.includes('FROM users u')) {
        return {
          recordset: [
            { module: 'all-payments-logs', submodule: 'all', action: 'view', granted: true },
          ],
        };
      }
      return { recordset: [] };
    });

    mockAxiosGet.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ Id: 1, Gateway: 'AutomationCafe', Amount: 11800, Status: 'captured' }],
        pagination: { page: 1, limit: 20, totalPages: 1, totalRecords: 1 },
        summary: {
          TotalTransactions: 1,
          TotalRevenue: 11800,
          TotalSuccess: 1,
          TotalFailed: 0,
          TotalRefunded: 0,
          RefundedAmount: 0,
          TotalCreated: 0,
        },
      },
    });

    const listRes = await request(app)
      .get('/api/v1/all-payments')
      .set('Authorization', `Bearer ${viewOnlyToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.summary).toBeNull();

    const summaryRes = await request(app)
      .get('/api/v1/all-payments/summary')
      .set('Authorization', `Bearer ${viewOnlyToken}`);

    expect(summaryRes.status).toBe(403);
  });

  it('proxies GET /all-payments with server-side x-api-key and forwards all filters cleanly', async () => {
    const upstreamPayload = {
      success: true,
      data: [
        {
          Id: 57687,
          Gateway: 'AutomationCafe',
          CustomerName: 'R C KESHARI',
          PaymentId: 'pay_UEbiqQZjcB51Al',
          OrderId: 'order_UEbghnyWOd2Lmj',
          Amount: 11800,
          Currency: 'INR',
          Status: 'captured',
          PaymentDate: '2026-12-21T07:03:25.000Z',
          CustomerEmail: 'gstonline180@gmail.com',
          CustomerContact: '+919415873744',
          Method: 'upi',
          RawData: '{"notes":{"name":"R C KESHARI"}}',
          CreatedAt: '2026-12-21T07:03:27.913Z',
        },
      ],
      pagination: { page: 2, limit: 50, totalPages: 4, totalRecords: 180 },
      summary: {
        TotalTransactions: 180,
        TotalRevenue: 540000,
        TotalSuccess: 150,
        TotalFailed: 20,
        TotalRefunded: 5,
        RefundedAmount: 12000,
        TotalCreated: 5,
      },
    };
    mockAxiosGet.mockResolvedValueOnce({ data: upstreamPayload });

    const res = await request(app)
      .get('/api/v1/all-payments?page=2&limit=50&gateway=AutomationCafe&status=captured&search=pay_UEbiq&fromDate=2026-12-01&toDate=2026-12-21&minAmount=1000&maxAmount=20000')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(upstreamPayload);
    expect(JSON.stringify(res.body)).not.toContain('test-secret-api-key-never-leak');

    expect(mockAxiosGet).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/all-payments/',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'test-secret-api-key-never-leak',
        }),
        params: {
          page: 2,
          limit: 50,
          gateway: 'AutomationCafe',
          status: 'captured',
          search: 'pay_UEbiq',
          fromDate: '2026-12-01',
          toDate: '2026-12-21',
          minAmount: 1000,
          maxAmount: 20000,
        },
      })
    );
  });

  it('sanitizes gateway options and strips any upstream secret fields', async () => {
    mockAxiosGet.mockResolvedValueOnce({
      data: {
        success: true,
        gateways: [
          { id: 'AutomationCafe', configured: true, keySecret: 'should-never-appear' },
          { id: 'StudyCafe', configured: false, webhookSecret: 'secret' },
        ],
      },
    });

    const res = await request(app)
      .get('/api/v1/all-payments/gateways')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.gateways).toEqual([
      { id: 'AutomationCafe', configured: true },
      { id: 'StudyCafe', configured: false },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('should-never-appear');
  });

  it('proxies export (json/ids) and POST /sync cleanly without leaking API keys', async () => {
    mockAxiosGet.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ Id: 57687, Gateway: 'AutomationCafe', Amount: 11800, Status: 'captured' }],
      },
    });

    const exportRes = await request(app)
      .get('/api/v1/all-payments/export?format=json&ids=57687&gateway=AutomationCafe')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(exportRes.status).toBe(200);
    expect(exportRes.body.data).toHaveLength(1);
    expect(mockAxiosGet).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/all-payments/export',
      expect.objectContaining({
        params: { format: 'json', ids: '57687', gateway: 'AutomationCafe' },
      })
    );

    const syncUpstream = {
      success: true,
      message: 'Synced 12 payments',
      totalSynced: 12,
      totalNew: 4,
      totalUpdated: 8,
      skippedAccounts: [],
      failedAccounts: [],
      summary: {
        TotalTransactions: 2004,
        TotalRevenue: 1520000,
        TotalSuccess: 1504,
        TotalFailed: 400,
        TotalRefunded: 25,
        RefundedAmount: 50000,
        TotalCreated: 75,
      },
    };
    mockAxiosPost.mockResolvedValueOnce({ data: syncUpstream });

    const syncRes = await request(app)
      .post('/api/v1/all-payments/sync')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ gateway: 'ALL', mode: 'incremental' });

    expect(syncRes.status).toBe(200);
    expect(syncRes.body).toEqual(syncUpstream);
    expect(mockAxiosPost).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/all-payments/sync',
      { gateway: 'ALL', mode: 'incremental' },
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'test-secret-api-key-never-leak',
        }),
      })
    );
  });

  it('clamps export limit, sanitizes numeric ids, and ignores malformed numeric/date query params safely', () => {
    const params = buildAllPaymentsFilterParams({
      page: 0,
      limit: 9999,
      fromDate: 'not-a-date',
      toDate: '2026-12-21',
      minAmount: -5,
      maxAmount: '5000',
      ids: '12,notanid,34,56;DROP TABLE',
    });

    expect(params).toEqual({
      limit: 200,
      toDate: '2026-12-21',
      maxAmount: 5000,
      ids: '12,34',
    });
  });

  it('never leaks API key on upstream 401/500 failure or echoed error bodies', async () => {
    mockAxiosGet.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Request failed with status code 401',
      response: { status: 401, data: { message: 'Invalid x-api-key' } },
      config: { headers: { 'x-api-key': 'test-secret-api-key-never-leak' } },
    });
    jest.spyOn(require('axios'), 'isAxiosError').mockReturnValueOnce(true);

    await expect(allPaymentsService.getPayments({ page: 1 })).rejects.toThrow(
      'External Payments API authentication failed on server configuration.'
    );

    mockAxiosGet.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Upstream failed with test-secret-api-key-never-leak',
      response: { status: 500, data: { message: 'Bad key test-secret-api-key-never-leak' } },
    });
    jest.spyOn(require('axios'), 'isAxiosError').mockReturnValueOnce(true);

    await expect(allPaymentsService.getPayments({ page: 1 })).rejects.toThrow(
      'Bad key [REDACTED]'
    );
  });
});
