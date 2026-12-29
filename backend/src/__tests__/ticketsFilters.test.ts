import express from 'express';
import request from 'supertest';
import ticketsRoutes from '../routes/tickets.routes';
import { getPool } from '../config/database';

jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    NVarChar: 'NVarChar',
    DateTime2: 'DateTime2',
    Int: 'Int',
  },
}));

jest.mock('../services/ticketFeedback.service', () => ({
  ensureTicketFeedbackColumns: jest.fn().mockResolvedValue(undefined),
  handleTicketStatusSideEffects: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../middleware/permission.middleware', () => ({
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

const mockedGetPool = getPool as jest.Mock;
const AGENT_ID = '11111111-1111-1111-1111-111111111111';

function buildApp(roleName = 'Super Admin') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { userId: AGENT_ID, id: AGENT_ID, roleName };
    next();
  });
  app.use('/api/v1/tickets', ticketsRoutes);
  return app;
}

describe('Tickets List Filters (Assigned Agent, Created Date & Resolution Target)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('filters by assignedTo UUID and Resolution Target date range (dateField=resolution_due_at)', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('SELECT COUNT')) return Promise.resolve({ recordset: [{ total: 1 }] });
        return Promise.resolve({ recordset: [{ id: 't1', ticket_number: 'TKT-000001' }] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const res = await request(buildApp('Super Admin')).get(
      `/api/v1/tickets?assignedTo=${AGENT_ID}&dateField=resolution_due_at&dateFrom=2026-12-01&dateTo=2026-12-29`
    );

    expect(res.status).toBe(200);
    expect(queries[0]).toContain('t.assigned_to = @assigned_to');
    expect(queries[0]).toContain('t.resolution_due_at >= @date_from');
    expect(queries[0]).toContain('t.resolution_due_at <= @date_to');
    expect(queries[1]).toContain('t.assigned_to = @assigned_to');
    expect(queries[1]).toContain('t.resolution_due_at >= @date_from');
    expect(queries[1]).toContain('t.resolution_due_at <= @date_to');
  });

  test('filters by Created Date by default when dateField=created_at and supports unassigned', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('SELECT COUNT')) return Promise.resolve({ recordset: [{ total: 0 }] });
        return Promise.resolve({ recordset: [] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const res = await request(buildApp('Support')).get(
      '/api/v1/tickets?assignedTo=unassigned&dateField=created_at&dateFrom=2026-12-10&dateTo=2026-12-20'
    );

    expect(res.status).toBe(200);
    expect(queries[0]).toContain('t.assigned_to IS NULL');
    expect(queries[0]).toContain('t.created_at >= @date_from');
    expect(queries[0]).toContain('t.created_at <= @date_to');
  });
});
