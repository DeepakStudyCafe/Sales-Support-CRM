import express from 'express';
import request from 'supertest';
import teamsRoutes from '../routes/teams.routes';
import { getPool } from '../config/database';

const txBegin = jest.fn().mockResolvedValue(undefined);
const txCommit = jest.fn().mockResolvedValue(undefined);
const txRollback = jest.fn().mockResolvedValue(undefined);
const txRequests: string[] = [];
const txInputFn = jest.fn().mockReturnThis();
let txExistingFound = true;

jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    NVarChar: 'NVarChar',
    Transaction: jest.fn().mockImplementation(() => ({
      begin: txBegin,
      commit: txCommit,
      rollback: txRollback,
    })),
    Request: jest.fn().mockImplementation(() => ({
      input: txInputFn,
      query: jest.fn().mockImplementation((q: string) => {
        txRequests.push(q);
        if (q.includes('SELECT id FROM teams') || q.includes('SELECT id FROM departments')) {
          return Promise.resolve({
            recordset: txExistingFound ? [{ id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }] : [],
          });
        }
        return Promise.resolve({ recordset: [] });
      }),
    })),
  },
}));

jest.mock('../config/ivrSchema', () => ({
  ensureDefaultOrgStructure: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../middleware/permission.middleware', () => ({
  requirePermission: (_module: string, _submodule: string, action: string) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (!req.user) {
        res.status(401).json({ success: false, message: 'Authentication required' });
        return;
      }
      if (action === 'delete' && req.user.roleName !== 'Super Admin') {
        res.status(403).json({
          success: false,
          message: 'Access denied: Only Super Admin has permission to delete records.',
        });
        return;
      }
      next();
    };
  },
}));

const mockedGetPool = getPool as jest.Mock;
const TEAM_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const DEPT_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

function buildApp(roleName: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = {
      userId: '11111111-1111-1111-1111-111111111111',
      roleName,
      email: 'tester@example.com',
    };
    next();
  });
  app.use('/api/v1/teams', teamsRoutes);
  return app;
}

describe('Teams & Departments Edit & Delete API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    txRequests.length = 0;
    txExistingFound = true;
  });

  test('PUT /api/v1/teams/:id updates team fields and rejects invalid UUID', async () => {
    const queries: string[] = [];
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('SELECT id FROM teams')) {
          return Promise.resolve({ recordset: [{ id: TEAM_ID }] });
        }
        return Promise.resolve({ recordset: [] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Admin');

    const badRes = await request(app).put('/api/v1/teams/not-a-uuid').send({ name: 'Renamed' });
    expect(badRes.status).toBe(400);

    const res = await request(app).put(`/api/v1/teams/${TEAM_ID}`).send({
      name: 'Enterprise Sales Updated',
      description: 'Updated description',
      department_id: DEPT_ID,
      default_role: 'Admin',
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(queries.some((q) => q.includes('UPDATE teams SET'))).toBe(true);
  });

  test('DELETE /api/v1/teams/:id unlinks users & tickets inside transaction (Super Admin only)', async () => {
    mockedGetPool.mockReturnValue({});

    const adminRes = await request(buildApp('Admin')).delete(`/api/v1/teams/${TEAM_ID}`);
    expect(adminRes.status).toBe(403);

    const saRes = await request(buildApp('Super Admin')).delete(`/api/v1/teams/${TEAM_ID}`);
    expect(saRes.status).toBe(200);
    expect(saRes.body.success).toBe(true);
    expect(txBegin).toHaveBeenCalledTimes(1);
    expect(txCommit).toHaveBeenCalledTimes(1);
    expect(txRequests.some((q) => q.includes('UPDATE users SET team_id = NULL'))).toBe(true);
    expect(txRequests.some((q) => q.includes('UPDATE tickets SET team_id = NULL'))).toBe(true);
    expect(txRequests.some((q) => q.includes('DELETE FROM teams WHERE id = @id'))).toBe(true);
  });

  test('PUT /api/v1/teams/departments/:id updates department and returns 404 when missing', async () => {
    const queries: string[] = [];
    let found = true;
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('SELECT id FROM departments')) {
          return Promise.resolve({ recordset: found ? [{ id: DEPT_ID }] : [] });
        }
        return Promise.resolve({ recordset: [] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Admin');

    const okRes = await request(app).put(`/api/v1/teams/departments/${DEPT_ID}`).send({
      name: 'Revenue Operations',
      description: 'Unified sales & ops',
    });
    expect(okRes.status).toBe(200);
    expect(queries.some((q) => q.includes('UPDATE departments SET'))).toBe(true);

    found = false;
    const missingRes = await request(app).put(`/api/v1/teams/departments/${DEPT_ID}`).send({
      name: 'Nonexistent',
    });
    expect(missingRes.status).toBe(404);
  });

  test('DELETE /api/v1/teams/departments/:id unlinks teams & users inside transaction (Super Admin only)', async () => {
    mockedGetPool.mockReturnValue({});

    const adminRes = await request(buildApp('Admin')).delete(`/api/v1/teams/departments/${DEPT_ID}`);
    expect(adminRes.status).toBe(403);

    const saRes = await request(buildApp('Super Admin')).delete(`/api/v1/teams/departments/${DEPT_ID}`);
    expect(saRes.status).toBe(200);
    expect(saRes.body.success).toBe(true);
    expect(txBegin).toHaveBeenCalledTimes(1);
    expect(txCommit).toHaveBeenCalledTimes(1);
    expect(txRequests.some((q) => q.includes('UPDATE teams SET department_id = NULL'))).toBe(true);
    expect(txRequests.some((q) => q.includes('UPDATE users SET department_id = NULL'))).toBe(true);
    expect(txRequests.some((q) => q.includes('DELETE FROM departments WHERE id = @id'))).toBe(true);
  });
});
