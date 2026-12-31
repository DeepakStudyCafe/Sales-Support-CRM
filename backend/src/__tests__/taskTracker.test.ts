import express from 'express';
import request from 'supertest';
import taskTrackerRoutes from '../routes/taskTracker.routes';
import { getPool } from '../config/database';
import { ensureTaskTrackerSchema } from '../config/taskTrackerSchema';
import { notificationService } from '../services/notification.service';

jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    NVarChar: 'NVarChar',
    DateTime2: 'DateTime2',
    Int: 'Int',
  },
}));

jest.mock('../config/taskTrackerSchema', () => ({
  ensureTaskTrackerSchema: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../services/notification.service', () => ({
  notificationService: {
    create: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../middleware/permission.middleware', () => ({
  requirePermission: (_module: string, _submodule: string, action: string) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (!req.user) {
        res.status(401).json({ success: false, message: 'Authentication required' });
        return;
      }
      if (action === 'delete' && req.user.roleName !== 'Super Admin') {
        res.status(403).json({ success: false, message: 'Only Super Admin can delete records' });
        return;
      }
      next();
    };
  },
}));

const mockedGetPool = getPool as jest.Mock;
const mockedEnsureSchema = ensureTaskTrackerSchema as jest.Mock;

const TEST_USER_ID = '11111111-1111-1111-1111-111111111111';
const OTHER_USER_ID = '22222222-2222-2222-2222-222222222222';
const TASK_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function buildApp(roleName: string, userId = TEST_USER_ID) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { userId, id: userId, roleName, email: 'tester@example.com' };
    next();
  });
  app.use('/api/v1/task-tracker', taskTrackerRoutes);
  return app;
}

describe('Task Tracker Module API (Isolated from Sales Management)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('GET /api/v1/task-tracker queries only crm_tasks and isolates non-admin users', async () => {
    const executedSql: string[] = [];
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        executedSql.push(q);
        if (q.includes('COUNT(*)')) {
          return Promise.resolve({ recordset: [{ total: 1 }] });
        }
        return Promise.resolve({
          recordset: [
            {
              id: TASK_ID,
              title: 'Audit Office Network',
              category: 'IT & Systems',
              priority: 'High',
              status: 'Pending',
              due_at: '2026-12-29T10:00:00.000Z',
              assigned_to: TEST_USER_ID,
              assigned_to_name: 'Deepak Sharma',
              assigned_to_team: 'IT Infrastructure & Networking',
            },
          ],
        });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Support', TEST_USER_ID);
    const res = await request(app).get('/api/v1/task-tracker?filter=all&page=1&limit=20');

    expect(res.status).toBe(200);
    expect(mockedEnsureSchema).toHaveBeenCalled();
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].title).toBe('Audit Office Network');

    for (const q of executedSql) {
      expect(q).toContain('FROM crm_tasks');
      expect(q).not.toMatch(/\bleads\b/i);
      expect(q).not.toMatch(/\bfollow_ups\b/i);
      expect(q).toContain('t.assigned_to = @scopeUserId');
    }
  });

  test('GET /api/v1/task-tracker shows all agents tasks for Super Admin and Admin', async () => {
    const executedSql: string[] = [];
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        executedSql.push(q);
        if (q.includes('COUNT(*)')) return Promise.resolve({ recordset: [{ total: 2 }] });
        return Promise.resolve({
          recordset: [
            { id: TASK_ID, title: 'Agent A Task', assigned_to: TEST_USER_ID },
            { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', title: 'Agent B Task', assigned_to: OTHER_USER_ID },
          ],
        });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    for (const role of ['Super Admin', 'Admin']) {
      executedSql.length = 0;
      const res = await request(buildApp(role)).get('/api/v1/task-tracker?filter=all');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(executedSql[0]).not.toContain('t.assigned_to = @scopeUserId');
    }
  });

  test('GET /api/v1/task-tracker/stats returns category counts without touching Sales tables', async () => {
    const executedSql: string[] = [];
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        executedSql.push(q);
        return Promise.resolve({
          recordset: [
            {
              all_count: 5,
              today_count: 2,
              upcoming_count: 1,
              overdue_count: 1,
              completed_count: 1,
              in_progress_count: 2,
            },
          ],
        });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Super Admin');
    const res = await request(app).get('/api/v1/task-tracker/stats');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      all: 5,
      today: 2,
      upcoming: 1,
      overdue: 1,
      completed: 1,
      inProgress: 2,
    });
    expect(executedSql[0]).not.toMatch(/\bleads\b/i);
    expect(executedSql[0]).not.toMatch(/\bfollow_ups\b/i);
  });

  test('POST /api/v1/task-tracker creates an internal task and validates required fields', async () => {
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockResolvedValue({
        recordset: [
          {
            id: TASK_ID,
            title: 'Monthly Hardware Inventory',
            category: 'IT & Systems',
            priority: 'High',
            status: 'Pending',
            assigned_to: OTHER_USER_ID,
          },
        ],
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Admin');

    const badRes = await request(app).post('/api/v1/task-tracker').send({ title: '' });
    expect(badRes.status).toBe(400);

    const okRes = await request(app).post('/api/v1/task-tracker').send({
      title: 'Monthly Hardware Inventory',
      category: 'IT & Systems',
      priority: 'High',
      dueAt: '2026-12-30T11:30:00.000Z',
      assignedTo: OTHER_USER_ID,
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.title).toBe('Monthly Hardware Inventory');
  });

  test('PATCH /api/v1/task-tracker/:id/complete blocks updating another agent task for non-admins', async () => {
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockResolvedValueOnce({
        recordset: [{ id: TASK_ID, assigned_to: OTHER_USER_ID, created_by: OTHER_USER_ID }],
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Sales', TEST_USER_ID);
    const res = await request(app).patch(`/api/v1/task-tracker/${TASK_ID}/complete`).send({});
    expect(res.status).toBe(403);
  });

  test('PUT /:id and DELETE /:id are allowed for Super Admin and Admin, blocked for other agents', async () => {
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockResolvedValue({
        recordset: [{ id: TASK_ID, assigned_to: OTHER_USER_ID, created_by: OTHER_USER_ID }],
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const supportApp = buildApp('Support', TEST_USER_ID);
    expect((await request(supportApp).put(`/api/v1/task-tracker/${TASK_ID}`).send({ title: 'Edited' })).status).toBe(403);
    expect((await request(supportApp).delete(`/api/v1/task-tracker/${TASK_ID}`)).status).toBe(403);

    const salesApp = buildApp('Sales', TEST_USER_ID);
    expect((await request(salesApp).put(`/api/v1/task-tracker/${TASK_ID}`).send({ title: 'Edited' })).status).toBe(403);
    expect((await request(salesApp).delete(`/api/v1/task-tracker/${TASK_ID}`)).status).toBe(403);

    for (const role of ['Admin', 'Super Admin']) {
      const app = buildApp(role);
      const putRes = await request(app).put(`/api/v1/task-tracker/${TASK_ID}`).send({ title: 'Admin Updated' });
      expect(putRes.status).toBe(200);
      const delRes = await request(app).delete(`/api/v1/task-tracker/${TASK_ID}`);
      expect(delRes.status).toBe(200);
    }
  });

  test('PATCH /api/v1/task-tracker/:id/progress allows assigned agent to update Progress Note & status', async () => {
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest
        .fn()
        .mockResolvedValueOnce({ recordset: [{ id: TASK_ID, assigned_to: TEST_USER_ID, status: 'Pending' }] })
        .mockResolvedValueOnce({ recordset: [{ id: TASK_ID, status: 'In Progress', remarks: 'Checked logs' }] }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const res = await request(buildApp('Support', TEST_USER_ID))
      .patch(`/api/v1/task-tracker/${TASK_ID}/progress`)
      .send({ status: 'In Progress', remarks: 'Checked logs' });

    expect(res.status).toBe(200);
    expect(res.body.data.remarks).toBe('Checked logs');
  });

  test('GET /api/v1/task-tracker supports dateField=created_at, due_at, and both with dateFrom/dateTo', async () => {
    const executedSql: string[] = [];
    const mockReq = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        executedSql.push(q);
        if (q.includes('COUNT(*)')) return Promise.resolve({ recordset: [{ total: 0 }] });
        return Promise.resolve({ recordset: [] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => mockReq });

    const app = buildApp('Admin');

    await request(app).get('/api/v1/task-tracker').query({
      dateField: 'created_at',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    });
    expect(executedSql.some((q) => q.includes('t.created_at >= @dateFrom AND t.created_at <= @dateTo'))).toBe(true);

    executedSql.length = 0;
    await request(app).get('/api/v1/task-tracker').query({
      dateField: 'both',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    });
    expect(
      executedSql.some((q) =>
        q.includes('(t.due_at >= @dateFrom AND t.due_at <= @dateTo) OR (t.created_at >= @dateFrom AND t.created_at <= @dateTo)')
      )
    ).toBe(true);
  });

  test('All Task Tracker filters apply across full dataset and stats endpoint uniformly', async () => {
    const executedQueries: Array<{ sql: string; inputs: Record<string, any> }> = [];
    mockedGetPool.mockReturnValue({
      request: () => {
        const inputs: Record<string, any> = {};
        const reqObj: any = {
          input: jest.fn((name: string, _type: any, val: any) => {
            inputs[name] = val;
            return reqObj;
          }),
          query: jest.fn((q: string) => {
            executedQueries.push({ sql: q, inputs: { ...inputs } });
            if (q.includes('COUNT(*)')) return Promise.resolve({ recordset: [{ total: 3 }] });
            if (q.includes('AS all_count')) {
              return Promise.resolve({
                recordset: [{ all_count: 3, today_count: 1, upcoming_count: 1, overdue_count: 1, completed_count: 0, in_progress_count: 2 }],
              });
            }
            return Promise.resolve({ recordset: [] });
          }),
        };
        return reqObj;
      },
    });

    const app = buildApp('Super Admin');
    const query = {
      filter: 'all',
      search: 'SSL',
      assignedTo: OTHER_USER_ID,
      status: 'In Progress',
      category: 'IT & Systems',
      dateField: 'created_at',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    };

    const listRes = await request(app).get('/api/v1/task-tracker').query(query);
    expect(listRes.status).toBe(200);

    const countQuery = executedQueries.find((q) => q.sql.includes('COUNT(*)'));
    const dataQuery = executedQueries.find((q) => q.sql.includes('OFFSET @offset'));
    expect(countQuery?.inputs.search).toBe('%SSL%');
    expect(countQuery?.inputs.filterAssignedTo).toBe(OTHER_USER_ID);
    expect(countQuery?.inputs.filterStatus).toBe('In Progress');
    expect(countQuery?.inputs.filterCategory).toBe('IT & Systems');
    expect(countQuery?.sql).toContain('t.created_at >= @dateFrom AND t.created_at <= @dateTo');
    expect(dataQuery?.sql).toContain('t.created_at >= @dateFrom AND t.created_at <= @dateTo');
    expect(dataQuery?.inputs.filterAssignedTo).toBe(OTHER_USER_ID);

    executedQueries.length = 0;
    const statsRes = await request(app).get('/api/v1/task-tracker/stats').query(query);
    expect(statsRes.status).toBe(200);
    expect(executedQueries[0].sql).toContain('t.created_at >= @dateFrom AND t.created_at <= @dateTo');
    expect(executedQueries[0].inputs.filterAssignedTo).toBe(OTHER_USER_ID);
    expect(executedQueries[0].inputs.filterStatus).toBe('In Progress');
  });

  test('Any role creating/assigning a task sends task_assigned notification to assigned user', async () => {
    for (const creatorRole of ['Support', 'Sales', 'Admin', 'Super Admin']) {
      jest.clearAllMocks();
      const capturedInputs: Record<string, any> = {};
      const mockReq: any = {
        input: jest.fn((k: string, _t: any, v: any) => {
          capturedInputs[k] = v;
          return mockReq;
        }),
        query: jest.fn().mockImplementation((q: string) => {
          if (q.includes('INSERT INTO crm_tasks')) {
            return Promise.resolve({
              recordset: [{ id: TASK_ID, title: 'Verify Backup', assigned_to: OTHER_USER_ID }],
            });
          }
          return Promise.resolve({ recordset: [{ full_name: `${creatorRole} User` }] });
        }),
      };
      mockedGetPool.mockReturnValue({ request: () => mockReq });

      const res = await request(buildApp(creatorRole, TEST_USER_ID))
        .post('/api/v1/task-tracker')
        .send({
          title: 'Verify Backup',
          category: 'IT & Systems',
          dueAt: '2026-12-31T10:00:00.000Z',
          assignedTo: OTHER_USER_ID,
        });

      expect(res.status).toBe(201);
      expect(capturedInputs.assigned_to).toBe(OTHER_USER_ID);
      expect(notificationService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: OTHER_USER_ID,
          type: 'task_assigned',
          title: 'New Task Assigned: Verify Backup',
          data: expect.objectContaining({ url: '/task-tracker', entityType: 'crm_task' }),
        })
      );
    }
  });
});
