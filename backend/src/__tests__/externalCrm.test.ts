import fs from 'fs';
import path from 'path';
import express from 'express';
import request from 'supertest';

const mockAxiosGet = jest.fn();
const mockAxiosPost = jest.fn();
const mockAxiosPut = jest.fn();
const mockAxiosPatch = jest.fn();
const mockAxiosDelete = jest.fn();

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return {
    __esModule: true,
    default: {
      ...actual.default,
      get: (...args: any[]) => mockAxiosGet(...args),
      post: (...args: any[]) => mockAxiosPost(...args),
      put: (...args: any[]) => mockAxiosPut(...args),
      patch: (...args: any[]) => mockAxiosPatch(...args),
      delete: (...args: any[]) => mockAxiosDelete(...args),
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
import externalDevicesRoutes from '../routes/externalDevices.routes';
import externalUsersRoutes from '../routes/externalUsers.routes';
import externalInquiriesRoutes from '../routes/externalInquiries.routes';
import { errorHandler } from '../middleware/errorHandler.middleware';
import { generateAccessToken } from '../utils/jwt';
import { externalCrmService } from '../services/externalCrm.service';

describe('External AutomationCafe 4 Modules Integration & RBAC', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/external-devices', authenticate, externalDevicesRoutes);
  app.use('/api/v1/external-users', authenticate, externalUsersRoutes);
  app.use('/api/v1/external-inquiries', authenticate, externalInquiriesRoutes);
  app.use(errorHandler);

  const superAdminToken = generateAccessToken({
    userId: '11111111-1111-1111-1111-111111111111',
    email: 'super@crm.com',
    roleId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    roleName: 'Super Admin',
  });

  const adminToken = generateAccessToken({
    userId: '22222222-2222-2222-2222-222222222222',
    email: 'admin@crm.com',
    roleId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    roleName: 'Admin',
  });

  const salesToken = generateAccessToken({
    userId: '33333333-3333-3333-3333-333333333333',
    email: 'sales@crm.com',
    roleId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    roleName: 'Sales',
  });

  beforeEach(() => {
    mockAxiosGet.mockReset();
    mockAxiosPost.mockReset();
    mockAxiosPut.mockReset();
    mockAxiosPatch.mockReset();
    mockAxiosDelete.mockReset();
    mockDbQuery.mockReset();
    mockRedisGet.mockReset();
    mockRedisGet.mockResolvedValue(null);

    process.env.AUTOMATIONCAFE_API_BASE_URL = 'https://api.automationcafe.ai';
    process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY = 'secret-external-key-xyz';

    mockDbQuery.mockResolvedValue({ recordset: [] });
  });

  afterAll(() => {
    delete process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY;
  });

  it('registers RBAC permissions without creating any local database tables or schemas', () => {
    const permFile = path.resolve(__dirname, '../config/externalCrmPermissions.ts');
    const content = fs.readFileSync(permFile, 'utf-8');
    expect(content).not.toMatch(/CREATE\s+TABLE/i);
    expect(content).not.toMatch(/ALTER\s+TABLE/i);
    expect(content).toContain("module = 'external-devices'");
    expect(content).toContain("module = 'external-users'");
    expect(content).toContain("module = 'tally-enquire'");
    expect(content).toContain("module = 'partner-enquire'");
  });

  it('strictly excludes Contact Messages and Custom Payment Links from service and routes', () => {
    const svcContent = fs.readFileSync(path.resolve(__dirname, '../services/externalCrm.service.ts'), 'utf-8');
    expect(svcContent).not.toMatch(/contact-messages/i);
    expect(svcContent).not.toMatch(/custom-payment-link/i);
  });

  it('blocks unauthenticated (401) and unauthorized role (403) requests across all 4 modules', async () => {
    expect((await request(app).get('/api/v1/external-devices')).status).toBe(401);
    expect((await request(app).get('/api/v1/external-users')).status).toBe(401);
    expect((await request(app).get('/api/v1/external-inquiries/tally-partner')).status).toBe(401);
    expect((await request(app).get('/api/v1/external-inquiries/partner')).status).toBe(401);

    const salesDenied = await Promise.all([
      request(app).get('/api/v1/external-devices').set('Authorization', `Bearer ${salesToken}`),
      request(app).patch('/api/v1/external-devices/10/type').set('Authorization', `Bearer ${salesToken}`).send({ deviceType: 'Server' }),
      request(app).get('/api/v1/external-users').set('Authorization', `Bearer ${salesToken}`),
      request(app).post('/api/v1/external-users/5/grant-premium').set('Authorization', `Bearer ${salesToken}`).send({}),
      request(app).get('/api/v1/external-inquiries/tally-partner').set('Authorization', `Bearer ${salesToken}`),
      request(app).patch('/api/v1/external-inquiries/partner/1').set('Authorization', `Bearer ${salesToken}`).send({ isContacted: true }),
    ]);

    for (const r of salesDenied) {
      expect(r.status).toBe(403);
    }
    expect(mockAxiosGet).not.toHaveBeenCalled();
  });

  it('restricts delete endpoints strictly to Super Admin and enforces granular membership permission', async () => {
    // Non-Super Admin (Admin with view/edit only) is denied delete and denied membership when lacking membership grant
    mockDbQuery.mockResolvedValue({
      recordset: [
        { module: 'external-users', submodule: 'all', action: 'view', granted: true },
        { module: 'external-users', submodule: 'all', action: 'edit', granted: true },
        { module: 'external-devices', submodule: 'all', action: 'view', granted: true },
        { module: 'tally-enquire', submodule: 'all', action: 'view', granted: true },
      ],
    });

    const delDev = await request(app)
      .delete('/api/v1/external-devices/12')
      .set('Authorization', `Bearer ${adminToken}`);
    const delTally = await request(app)
      .delete('/api/v1/external-inquiries/tally-partner/7')
      .set('Authorization', `Bearer ${adminToken}`);
    const grantMem = await request(app)
      .post('/api/v1/external-users/5/grant-premium')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ planIds: [1], expiryDate: '2027-01-01' });

    expect(delDev.status).toBe(403);
    expect(delTally.status).toBe(403);
    expect(grantMem.status).toBe(403);
  });

  it('fails safely with 503 when server API key is missing', async () => {
    process.env.AUTOMATIONCAFE_PAYMENTS_API_KEY = '';
    const res = await request(app)
      .get('/api/v1/external-devices/stats')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(503);
    expect(mockAxiosGet).not.toHaveBeenCalled();
  });

  it('proxies Device Management endpoints with server-side x-api-key', async () => {
    mockAxiosGet.mockResolvedValueOnce({ data: { success: true, data: [{ DeviceID: 1, DeviceType: 'Server' }], pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 } } });
    const listRes = await request(app)
      .get('/api/v1/external-devices?page=1&deviceType=Server')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    expect(mockAxiosGet).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/devices',
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-api-key': 'secret-external-key-xyz' }),
        params: { page: 1, deviceType: 'Server' },
      })
    );

    mockAxiosPatch.mockResolvedValueOnce({ data: { success: true, message: 'Role updated' } });
    const patchRes = await request(app)
      .patch('/api/v1/external-devices/1/type')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ deviceType: 'Remote' });
    expect(patchRes.status).toBe(200);

    mockAxiosDelete.mockResolvedValueOnce({ data: { success: true } });
    const delRes = await request(app)
      .delete('/api/v1/external-devices/1')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(delRes.status).toBe(200);
  });

  it('proxies User Management endpoints, strips password fields, and streams binary xlsx export', async () => {
    mockAxiosGet.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ UserID: 99, Username: 'rohan', Password: 'hashed-should-strip', Email: 'rohan@test.in' }],
        pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        grantors: ['Chanchal'],
      },
    });
    const listRes = await request(app)
      .get('/api/v1/external-users?plan=trial&pdfScan=bank')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data[0].Password).toBeUndefined();

    // Excel binary stream proxy
    mockAxiosGet.mockResolvedValueOnce({
      data: Buffer.from('PK\x03\x04fake-xlsx-binary'),
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': 'attachment; filename="users.xlsx"',
      },
    });
    const expRes = await request(app)
      .get('/api/v1/external-users/export/excel?status=active')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(expRes.status).toBe(200);
    expect(expRes.headers['content-type']).toContain('spreadsheetml.sheet');

    // Grant membership & Extend trial
    mockAxiosPost.mockResolvedValueOnce({ data: { success: true } });
    const grantRes = await request(app)
      .post('/api/v1/external-users/99/grant-premium')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ planIds: [1], expiryDate: '2027-12-23' });
    expect(grantRes.status).toBe(200);

    mockAxiosPost.mockResolvedValueOnce({ data: { success: true } });
    const extRes = await request(app)
      .post('/api/v1/external-users/99/extend-trial')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ newExpiryDate: '2026-12-31', pdfScannedLimit: 100, bankPdfScannedLimit: 100, resetScans: true, sendEmail: true });
    expect(extRes.status).toBe(200);
    expect(mockAxiosPost).toHaveBeenLastCalledWith(
      'https://api.automationcafe.ai/api/v1/external/users/99/extend-trial',
      expect.objectContaining({
        newExpiryDate: '2026-12-31',
        pdfScannedLimit: 100,
        bankPdfScannedLimit: 100,
        resetScans: true,
        sendEmail: true,
      }),
      expect.any(Object)
    );
  });

  it('proxies Tally & Partner Enquire endpoints and scrubs leaked secrets in errors', async () => {
    mockAxiosGet.mockResolvedValueOnce({ data: { success: true, data: [{ InquiryID: 1, Name: 'CA Firm' }] } });
    expect((await request(app).get('/api/v1/external-inquiries/tally-partner').set('Authorization', `Bearer ${superAdminToken}`)).status).toBe(200);

    mockAxiosPatch.mockResolvedValueOnce({ data: { success: true } });
    expect((await request(app).patch('/api/v1/external-inquiries/partner/5').set('Authorization', `Bearer ${superAdminToken}`).send({ isContacted: true })).status).toBe(200);

    mockAxiosGet.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Failed with secret-external-key-xyz',
      response: { status: 500, data: { message: 'Error secret-external-key-xyz' } },
    });
    jest.spyOn(require('axios'), 'isAxiosError').mockReturnValueOnce(true);
    await expect(externalCrmService.getTallyInquiries()).rejects.toThrow('Error [REDACTED]');
  });

  it('validates and proxies Edit User, Ban/Unban, Grant Membership, and Extend Trial actions with RBAC enforcement', async () => {
    // 1. Admin granted view + edit ONLY (no membership): Edit & Ban succeed, Grant/Extend blocked (403)
    mockDbQuery.mockResolvedValue({
      recordset: [
        { module: 'external-users', submodule: 'all', action: 'view', granted: true },
        { module: 'external-users', submodule: 'all', action: 'edit', granted: true },
      ],
    });

    // Edit User without password -> strips blank password & response Password
    mockAxiosPut.mockResolvedValueOnce({
      data: { success: true, data: { UserID: 99, Username: 'rohan_updated', Password: 'secret-hash' } },
    });
    const editRes = await request(app)
      .put('/api/v1/external-users/99')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'rohan_updated',
        password: '   ',
        fullName: 'Rohan Updated',
        email: 'rohan@test.in',
        mobile: '9876543210',
        profession: 'CA',
        state: 'Delhi',
        allowedDeviceLimit: 3,
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.Password).toBeUndefined();
    const putPayload = mockAxiosPut.mock.calls[0][1];
    expect(putPayload.password).toBeUndefined();
    expect(putPayload.username).toBe('rohan_updated');
    expect(putPayload.allowedDeviceLimit).toBe(3);

    // Edit User with new password -> forwards trimmed password
    mockAxiosPut.mockResolvedValueOnce({ data: { success: true, data: { UserID: 99 } } });
    const editWithPw = await request(app)
      .put('/api/v1/external-users/99')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ username: 'rohan_updated', password: '  NewPass@123  ', fullName: 'Rohan', email: 'r@t.in' });
    expect(editWithPw.status).toBe(200);
    expect(mockAxiosPut.mock.calls[1][1].password).toBe('NewPass@123');

    // Rejects invalid edit payload (empty username) and unsafe :id
    const badEdit = await request(app)
      .put('/api/v1/external-users/99')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ username: '' });
    expect(badEdit.status).toBe(400);

    const badId = await request(app)
      .get('/api/v1/external-users/bad$id')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(badId.status).toBe(400);

    // Ban / Unban toggle-status succeeds with edit permission
    mockAxiosPatch.mockResolvedValueOnce({
      data: { success: true, isActive: false, message: 'User banned successfully' },
    });
    const banRes = await request(app)
      .patch('/api/v1/external-users/99/toggle-status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(banRes.status).toBe(200);
    expect(banRes.body.isActive).toBe(false);
    expect(mockAxiosPatch).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/users/99/toggle-status',
      {},
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-api-key': 'secret-external-key-xyz' }),
      })
    );

    // Extend Trial denied for Admin without membership permission
    const extendDenied = await request(app)
      .post('/api/v1/external-users/99/extend-trial')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newExpiryDate: '2027-01-15', pdfScannedLimit: 50, bankPdfScannedLimit: 25 });
    expect(extendDenied.status).toBe(403);

    // 2. Grant Admin membership permission -> Grant Membership (Lifetime + multi-plan + partial) & Extend Trial succeed
    mockDbQuery.mockResolvedValue({
      recordset: [
        { module: 'external-users', submodule: 'all', action: 'view', granted: true },
        { module: 'external-users', submodule: 'all', action: 'membership', granted: true },
      ],
    });

    // Rejects grant without plans or extend without expiry
    expect(
      (
        await request(app)
          .post('/api/v1/external-users/99/grant-premium')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ planIds: [], expiryDate: null })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/external-users/99/extend-trial')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ pdfScannedLimit: 50 })
      ).status
    ).toBe(400);

    // Ban/Unban denied when Admin only has view + membership (no edit)
    expect(
      (
        await request(app)
          .patch('/api/v1/external-users/99/toggle-status')
          .set('Authorization', `Bearer ${adminToken}`)
      ).status
    ).toBe(403);

    mockAxiosPost.mockResolvedValueOnce({ data: { success: true, message: 'Membership granted' } });
    const grantLifetime = await request(app)
      .post('/api/v1/external-users/99/grant-premium')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        planIds: [1, 3],
        expiryDate: null,
        razorpayPaymentId: 'pay_TEST123',
        isPartialPayment: true,
        partialPaymentDetails: 'Paid 5000, balance 4000',
        sendEmail: true,
      });
    expect(grantLifetime.status).toBe(200);
    expect(mockAxiosPost).toHaveBeenCalledWith(
      'https://api.automationcafe.ai/api/v1/external/users/99/grant-premium',
      expect.objectContaining({
        planIds: [1, 3],
        expiryDate: null,
        razorpayPaymentId: 'pay_TEST123',
        isPartialPayment: true,
        partialPaymentDetails: 'Paid 5000, balance 4000',
        sendEmail: true,
      }),
      expect.any(Object)
    );

    mockAxiosPost.mockResolvedValueOnce({ data: { success: true, message: 'Trial extended' } });
    const extendAllowed = await request(app)
      .post('/api/v1/external-users/99/extend-trial')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        newExpiryDate: '2027-02-01',
        pdfScannedLimit: 120,
        bankPdfScannedLimit: 60,
        resetScans: false,
        sendEmail: true,
      });
    expect(extendAllowed.status).toBe(200);
    expect(mockAxiosPost).toHaveBeenLastCalledWith(
      'https://api.automationcafe.ai/api/v1/external/users/99/extend-trial',
      expect.objectContaining({
        newExpiryDate: '2027-02-01',
        newExpiry: '2027-02-01',
        pdfScannedLimit: 120,
        pdfLimit: 120,
        bankPdfScannedLimit: 60,
        bankLimit: 60,
        resetScans: false,
        sendEmail: true,
      }),
      expect.any(Object)
    );
  });

  it('never leaks API keys or secret env vars into external user frontend files', () => {
    const filesToCheck = [
      path.resolve(__dirname, '../../../frontend/src/app/(crm)/ac-users/page.tsx'),
      path.resolve(__dirname, '../../../frontend/src/app/(crm)/ac-users/[id]/page.tsx'),
      path.resolve(__dirname, '../../../frontend/src/app/(crm)/ac-users/create/page.tsx'),
      path.resolve(__dirname, '../../../frontend/src/components/external/UserMembershipModals.tsx'),
    ];
    for (const filePath of filesToCheck) {
      const src = fs.readFileSync(filePath, 'utf-8');
      expect(src).not.toMatch(/AUTOMATIONCAFE_PAYMENTS_API_KEY/);
      expect(src).not.toMatch(/AUTOMATIONCAFE_API_BASE_URL/);
      expect(src).not.toMatch(/NEXT_PUBLIC_AUTOMATIONCAFE/);
      expect(src).not.toMatch(/x-api-key/i);
    }
  });
});
