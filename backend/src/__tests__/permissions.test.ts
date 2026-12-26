import { Request, Response, NextFunction } from 'express';

jest.mock('../config/redis', () => ({
  getRedis: () => ({
    get: jest.fn().mockResolvedValue(null),
    setex: jest.fn().mockResolvedValue('OK'),
  }),
}));

jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: { UniqueIdentifier: 'UniqueIdentifier' },
}));

import { requirePermission } from '../middleware/permission.middleware';
import { getPool } from '../config/database';

function mockReqRes(user?: { userId: string; email: string; roleId: string; roleName: string }) {
  const req = { user } as unknown as Request;
  const resState = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      resState.statusCode = code;
      return resState;
    },
    json(payload: unknown) {
      resState.body = payload;
      return resState;
    },
  };
  const res = resState as unknown as Response & { statusCode: number; body: unknown };
  const next = jest.fn() as NextFunction;
  return { req, res, next };
}

describe('requirePermission middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks delete action for non-Super Admin regardless of DB grants', async () => {
    const { req, res, next } = mockReqRes({
      userId: 'u1',
      email: 'agent@studycafe.in',
      roleId: 'r1',
      roleName: 'Admin',
    });

    await requirePermission('leads', 'all', 'delete')(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it('allows Super Admin to perform any action including delete', async () => {
    const { req, res, next } = mockReqRes({
      userId: 'sa1',
      email: 'super@studycafe.in',
      roleId: 'r0',
      roleName: 'Super Admin',
    });

    await requirePermission('leads', 'all', 'delete')(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('prefers exact (module, submodule, action) override over module-wide all grant', async () => {
    (getPool as jest.Mock).mockReturnValue({
      request: () => ({
        input: () => ({
          query: jest.fn().mockResolvedValue({
            recordset: [
              { module: 'calling', submodule: 'all', action: 'view', granted: true },
              { module: 'calling', submodule: 'recordings', action: 'view', granted: false },
            ],
          }),
        }),
      }),
    });

    // Exact deny on calling:recordings:view overrides calling:all:view
    const denied = mockReqRes({
      userId: 'u-sales',
      email: 'sales1@studycafe.in',
      roleId: 'r-sales',
      roleName: 'Sales',
    });
    await requirePermission('calling', 'recordings', 'view')(denied.req, denied.res, denied.next);
    expect(denied.next).not.toHaveBeenCalled();
    expect(denied.res.statusCode).toBe(403);

    // Other calling submodule falls back to calling:all:view grant
    const allowed = mockReqRes({
      userId: 'u-sales-2',
      email: 'sales2@studycafe.in',
      roleId: 'r-sales',
      roleName: 'Sales',
    });
    await requirePermission('calling', 'history', 'view')(allowed.req, allowed.res, allowed.next);
    expect(allowed.next).toHaveBeenCalledTimes(1);
  });
});
