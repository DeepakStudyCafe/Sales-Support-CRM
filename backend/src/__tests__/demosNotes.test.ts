import express from 'express';
import request from 'supertest';
import demosRoutes from '../routes/demos.routes';
import { getPool } from '../config/database';

jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    NVarChar: 'NVarChar',
    DateTime2: 'DateTime2',
    Date: 'Date',
    Decimal: 'Decimal',
    Int: 'Int',
  },
}));

jest.mock('../config/demoSchema', () => ({
  ensureDemoSchema: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../utils/demoCache', () => ({
  getDemoCached: jest.fn(async (_key: string, fn: () => Promise<any>) => fn()),
  invalidateDemoCache: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../middleware/permission.middleware', () => ({
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

const mockedGetPool = getPool as jest.Mock;
const DEMO_ID = '11111111-1111-1111-1111-111111111111';
const USER_ID = '22222222-2222-2222-2222-222222222222';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { userId: USER_ID, id: USER_ID, roleName: 'Super Admin' };
    next();
  });
  app.use('/api/v1/demos', demosRoutes);
  return app;
}

describe('Demo Status Notes / Remarks Timeline API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('GET /api/v1/demos/:id/notes returns chronological demo_notes timeline', async () => {
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest
        .fn()
        .mockResolvedValueOnce({
          recordset: [{ id: DEMO_ID, notes: 'Second note', created_at: '2026-12-30T08:00:00Z' }],
        })
        .mockResolvedValueOnce({
          recordset: [
            { id: 'n1', note_text: 'Initial demo note', created_by_name: 'Mahima Gupta', created_at: '2026-12-30T08:00:00Z' },
            { id: 'n2', note_text: 'Second note', created_by_name: 'Chanchal Sharma', created_at: '2026-12-30T09:00:00Z' },
          ],
        }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const res = await request(buildApp()).get(`/api/v1/demos/${DEMO_ID}/notes`);
    expect(res.status).toBe(200);
    expect(res.body.data.timeline).toHaveLength(2);
    expect(res.body.data.timeline[1].note_text).toBe('Second note');
  });

  test('POST /api/v1/demos/:id/notes appends timeline entry and updates demos.notes', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('FROM demos d')) {
          return Promise.resolve({
            recordset: [{ id: DEMO_ID, notes: 'Old remark', created_at: '2026-12-29T10:00:00Z' }],
          });
        }
        if (q.includes('SELECT COUNT(1) AS cnt FROM demo_notes')) {
          return Promise.resolve({ recordset: [{ cnt: 0 }] });
        }
        if (q.includes('FROM demo_notes dn')) {
          return Promise.resolve({
            recordset: [
              { id: 'n1', note_text: 'Old remark', created_by_name: 'Mahima Gupta', created_at: '2026-12-29T10:00:00Z' },
              { id: 'n2', note_text: 'Client asked for callback tomorrow', created_by_name: 'Deepak Sharma', created_at: '2026-12-30T10:00:00Z' },
            ],
          });
        }
        return Promise.resolve({ recordset: [] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const res = await request(buildApp())
      .post(`/api/v1/demos/${DEMO_ID}/notes`)
      .send({ note: 'Client asked for callback tomorrow' });

    expect(res.status).toBe(201);
    expect(res.body.data.latestNote).toBe('Client asked for callback tomorrow');
    expect(res.body.data.timeline).toHaveLength(2);
    expect(queries.some((q) => q.includes('INSERT INTO demo_notes'))).toBe(true);
    expect(queries.some((q) => q.includes('UPDATE demos SET notes = @notes'))).toBe(true);
  });

  test('POST /api/v1/demos/:id/notes rejects empty note', async () => {
    const res = await request(buildApp()).post(`/api/v1/demos/${DEMO_ID}/notes`).send({ note: '   ' });
    expect(res.status).toBe(400);
  });
});
