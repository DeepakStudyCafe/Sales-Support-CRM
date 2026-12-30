import express from 'express';
import request from 'supertest';
import followupsRoutes from '../routes/followups.routes';
import { getPool } from '../config/database';
import { upsertLeadFollowUp } from '../utils/followupDedupe';

jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    NVarChar: 'NVarChar',
    DateTime2: 'DateTime2',
    Int: 'Int',
  },
}));

jest.mock('../services/notification.service', () => ({
  notificationService: {
    create: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../repositories/lead.repository', () => ({
  leadRepository: {
    addActivity: jest.fn().mockResolvedValue(undefined),
    updateRemarks: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock('../utils/leadAnalyticsCache', () => ({
  invalidateLeadAnalyticsCache: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../middleware/permission.middleware', () => ({
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

const mockedGetPool = getPool as jest.Mock;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const LEAD_ID = '22222222-2222-2222-2222-222222222222';
const EXISTING_FU_ID = '33333333-3333-3333-3333-333333333333';

function buildApp(roleName = 'Super Admin') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { userId: USER_ID, id: USER_ID, roleName };
    next();
  });
  app.use('/api/v1/follow-ups', followupsRoutes);
  return app;
}

describe('Tasks & Follow-ups Hub Lead Deduplication', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('GET /api/v1/follow-ups and /stats deduplicate follow_ups rows per lead_id with ROW_NUMBER CTE', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('COUNT(1) as total')) return Promise.resolve({ recordset: [{ total: 1 }] });
        if (q.includes('as all_count')) {
          return Promise.resolve({ recordset: [{ all_count: 1, today: 1, upcoming: 0, overdue: 0, completed: 0 }] });
        }
        return Promise.resolve({ recordset: [{ id: EXISTING_FU_ID, lead_id: LEAD_ID, title: 'Callback Lead' }] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const app = buildApp();
    const listRes = await request(app).get('/api/v1/follow-ups?page=1&limit=10');
    const statsRes = await request(app).get('/api/v1/follow-ups/stats');

    expect(listRes.status).toBe(200);
    expect(statsRes.status).toBe(200);
    const dedupQueries = queries.filter((q) => q.includes('dedup_follow_ups'));
    expect(dedupQueries).toHaveLength(3);
    for (const q of dedupQueries) {
      expect(q).toContain('f.__rn = 1');
    }
  });

  test('upsertLeadFollowUp updates existing follow-up and removes stale duplicates for same lead_id', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('SELECT TOP 1 id')) return Promise.resolve({ recordset: [{ id: EXISTING_FU_ID }] });
        return Promise.resolve({ recordset: [{ id: EXISTING_FU_ID }] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const id = await upsertLeadFollowUp({
      type: 'Callback',
      title: 'Follow-up: Test Lead',
      description: 'Second callback attempt',
      scheduledAt: new Date('2026-12-30T10:00:00.000Z'),
      assignedTo: USER_ID,
      priority: 'High',
      leadId: LEAD_ID,
      createdBy: USER_ID,
    });

    expect(id).toBe(EXISTING_FU_ID);
    expect(queries[1]).toContain('UPDATE follow_ups');
    expect(queries[1]).toContain('DELETE FROM follow_ups');
    expect(queries[1]).toContain('id <> @id');
    expect(queries.some((q) => q.includes('INSERT INTO follow_ups'))).toBe(false);
  });

  test('POST /api/v1/follow-ups inserts once when lead has no prior follow-up row', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('SELECT TOP 1 id')) return Promise.resolve({ recordset: [] });
        return Promise.resolve({ recordset: [{ id: EXISTING_FU_ID }] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const res = await request(buildApp()).post('/api/v1/follow-ups').send({
      title: 'Follow-up: Fresh Lead',
      scheduledAt: '2026-12-31T09:00:00.000Z',
      leadId: LEAD_ID,
    });

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe(EXISTING_FU_ID);
    expect(queries.some((q) => q.includes('INSERT INTO follow_ups'))).toBe(true);
  });
});
