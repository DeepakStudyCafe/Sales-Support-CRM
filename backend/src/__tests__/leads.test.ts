jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    DateTime2: 'DateTime2',
    NVarChar: 'NVarChar',
  },
}));

jest.mock('../config/redis', () => ({
  getRedis: jest.fn(),
  isRedisReady: jest.fn(() => false),
}));

import leadsRouter from '../routes/leads.routes';
import { leadsController, normalizeLeadPayload } from '../controllers/leads.controller';
import { getPool } from '../config/database';

describe('Leads Routes & Payload Normalization', () => {
  it('registers PUT /:id, PATCH /:id, PATCH /:id/assign, POST /sources, and POST/PATCH /:id/convert routes', () => {
    const routeMethods: Record<string, string[]> = {};
    for (const layer of (leadsRouter as any).stack) {
      if (layer.route?.path) {
        routeMethods[layer.route.path] = [
          ...(routeMethods[layer.route.path] || []),
          ...Object.keys(layer.route.methods),
        ];
      }
    }

    expect(routeMethods['/:id']).toEqual(expect.arrayContaining(['get', 'put', 'patch', 'delete']));
    expect(routeMethods['/:id/assign']).toEqual(expect.arrayContaining(['patch']));
    expect(routeMethods['/sources']).toEqual(expect.arrayContaining(['get', 'post']));
    expect(routeMethods['/:id/convert']).toEqual(expect.arrayContaining(['patch', 'post']));
  });

  it('normalizes camelCase lead update aliases to snake_case without overwriting explicit snake_case fields', () => {
    const userId = '11111111-1111-1111-1111-111111111111';
    const overrideId = '22222222-2222-2222-2222-222222222222';

    expect(normalizeLeadPayload({ assignedTo: userId, priority: 'Urgent' })).toEqual(
      expect.objectContaining({ assigned_to: userId, priority: 'Urgent' })
    );

    expect(normalizeLeadPayload({ assignedTo: userId, assigned_to: overrideId })).toEqual(
      expect.objectContaining({ assigned_to: overrideId })
    );
  });

  it('computes Leads Analytics summary, filterOptions.agents, statusCounts matrix, and honors assignedTo filter', async () => {
    const boundInputs: Array<{ name: string; value: unknown }> = [];
    const executedSqls: string[] = [];

    (getPool as jest.Mock).mockReturnValue({
      request: () => ({
        input(name: string, _type: unknown, value: unknown) {
          boundInputs.push({ name, value });
          return this;
        },
        async query(sqlStr: string) {
          executedSqls.push(sqlStr);
          if (sqlStr.includes('COUNT(1) as total') && sqlStr.includes('total_remarks_logged') && !sqlStr.includes('GROUP BY')) {
            return {
              recordset: [{
                total: 10,
                worked: 7,
                converted: 2,
                interested: 3,
                lost: 1,
                unassigned: 0,
                with_remarks: 6,
                without_remarks: 4,
                total_remarks_logged: 12,
                min_date: new Date('2026-12-20T00:00:00Z'),
                max_date: new Date('2026-12-26T00:00:00Z'),
              }],
            };
          }
          if (sqlStr.includes('AS DATE) as iso_date') || sqlStr.includes('as iso_date')) {
            return { recordset: [{ iso_date: new Date('2026-12-25T00:00:00Z'), total: 10, worked: 7, converted: 2, interested: 3, contacted: 1, lost: 1 }] };
          }
          if (sqlStr.includes('as status,') && sqlStr.includes('with_remarks')) {
            return {
              recordset: [
                { status: 'New', total: 3, with_remarks: 0 },
                { status: 'Interested', total: 3, with_remarks: 3 },
                { status: 'Converted', total: 2, with_remarks: 2 },
                { status: 'Contacted', total: 1, with_remarks: 1 },
                { status: 'Lost', total: 1, with_remarks: 0 },
              ],
            };
          }
          if (sqlStr.includes('l.assigned_to as agent_id') && sqlStr.includes('total_remarks_logged')) {
            return {
              recordset: [{
                agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
                name: 'Mahima Gupta',
                total: 10,
                worked: 7,
                interested: 3,
                converted: 2,
                lost: 1,
                total_remarks_logged: 12,
              }],
            };
          }
          if (sqlStr.includes('as agent_name') && sqlStr.includes('as cnt')) {
            return {
              recordset: [
                { agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', agent_name: 'Mahima Gupta', status: 'New', cnt: 3 },
                { agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', agent_name: 'Mahima Gupta', status: 'Interested', cnt: 3 },
                { agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', agent_name: 'Mahima Gupta', status: 'Converted', cnt: 2 },
                { agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', agent_name: 'Mahima Gupta', status: 'Contacted', cnt: 1 },
                { agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', agent_name: 'Mahima Gupta', status: 'Lost', cnt: 1 },
              ],
            };
          }
          if (sqlStr.includes('l.assigned_to as agent_id') && !sqlStr.includes('total_remarks_logged')) {
            return {
              recordset: [{ agent_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Mahima Gupta', total: 10 }],
            };
          }
          if (sqlStr.includes('l.batch_name')) {
            return { recordset: [{ name: 'Dec Batch', total: 10, worked: 7, interested: 3, converted: 2, lost: 1 }] };
          }
          if (sqlStr.includes('ls.name')) {
            return { recordset: [{ name: 'Website', total: 10, worked: 7, interested: 3, converted: 2, lost: 1 }] };
          }
          if (sqlStr.includes('l.priority')) {
            return { recordset: [{ priority: 'High', total: 10, worked: 7, interested: 3, converted: 2 }] };
          }
          if (sqlStr.includes('as ist_hour')) {
            return { recordset: [{ ist_hour: 11, total: 10, worked: 7, interested: 3, converted: 2 }] };
          }
          if (sqlStr.includes('l.pipeline_stage')) {
            return { recordset: [{ stage: 'Discovery', total: 10, worked: 7, interested: 3, converted: 2, lost: 1 }] };
          }
          if (sqlStr.includes('fu_last.fu_status')) {
            return { recordset: [{ name: 'Upcoming', total: 6, worked: 5, interested: 3, converted: 2 }, { name: 'No Follow-up', total: 4, worked: 2, interested: 0, converted: 0 }] };
          }
          if (sqlStr.includes('DATEDIFF(DAY')) {
            return { recordset: [{ name: '1-3 Days', sort_ord: 2, total: 10, worked: 7, interested: 3, converted: 2 }] };
          }
          if (sqlStr.includes('DATENAME(WEEKDAY')) {
            return { recordset: [{ day_name: 'Fri', day_idx: 6, total: 10, worked: 7, converted: 2 }] };
          }
          return { recordset: [] };
        },
      }),
    });

    const agentUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const req = {
      user: { userId: 'sa1', roleName: 'Super Admin' },
      query: { assignedTo: agentUuid, dateFrom: '2026-12-20', dateTo: '2026-12-26' },
    } as any;
    const resState: any = { statusCode: 200, body: null };
    const res = {
      status(c: number) { resState.statusCode = c; return this; },
      json(b: any) { resState.body = b; return this; },
    } as any;

    await leadsController.getAnalytics(req, res);

    expect(resState.statusCode).toBe(200);
    expect(resState.body.success).toBe(true);
    const data = resState.body.data;
    expect(data.summary.total).toBe(10);
    expect(data.summary.worked).toBe(7);
    expect(data.filterOptions.agents).toEqual([
      { id: agentUuid, name: 'Mahima Gupta', total: 10 },
    ]);
    expect(data.byAgent[0].statusCounts).toEqual({
      New: 3,
      Interested: 3,
      Converted: 2,
      Contacted: 1,
      Lost: 1,
    });
    const sumByAgent = data.byAgent.reduce((acc: number, r: any) => acc + r.total, 0);
    const sumByStatus = data.byStatus.reduce((acc: number, r: any) => acc + r.total, 0);
    const sumByDate = data.byDate.reduce((acc: number, r: any) => acc + r.total, 0);
    const sumByBatch = data.byBatch.reduce((acc: number, r: any) => acc + r.total, 0);
    const sumBySource = data.bySource.reduce((acc: number, r: any) => acc + r.total, 0);
    const sumByPriority = data.byPriority.reduce((acc: number, r: any) => acc + r.total, 0);
    const sumByHour = data.byHour.reduce((acc: number, r: any) => acc + r.total, 0);
    expect(sumByAgent).toBe(data.summary.total);
    expect(sumByStatus).toBe(data.summary.total);
    expect(sumByDate).toBe(data.summary.total);
    expect(sumByBatch).toBe(data.summary.total);
    expect(sumBySource).toBe(data.summary.total);
    expect(sumByPriority).toBe(data.summary.total);
    expect(sumByHour).toBe(data.summary.total);
    expect(data.byPipelineStage[0].name).toBe('Discovery');
    expect(data.byFollowUpStatus[0].name).toBe('Upcoming');
    expect(data.byAgeing[0].name).toBe('1-3 Days');
    expect(data.byWeekday[0].name).toBe('Fri');
    expect(boundInputs.some((i) => i.name === 'assigned_to' && i.value === agentUuid)).toBe(true);
  });

  it('supports assignedTo="unassigned", created_at dateType, and zero-row edge case safely', async () => {
    const queries: string[] = [];
    (getPool as jest.Mock).mockReturnValue({
      request: () => ({
        input() { return this; },
        async query(sqlStr: string) {
          queries.push(sqlStr);
          if (sqlStr.includes('total_remarks_logged') && sqlStr.includes('MIN(')) {
            return {
              recordset: [{
                total: 0,
                worked: 0,
                converted: 0,
                interested: 0,
                lost: 0,
                unassigned: 0,
                with_remarks: 0,
                without_remarks: 0,
                total_remarks_logged: 0,
                min_date: null,
                max_date: null,
              }],
            };
          }
          return { recordset: [] };
        },
      }),
    });

    const req = {
      user: { userId: 'sa1', roleName: 'Super Admin' },
      query: { assignedTo: 'unassigned', dateType: 'created_at', dateFrom: '2026-12-01', dateTo: '2026-12-26' },
    } as any;
    const resState: any = { statusCode: 200, body: null };
    const res = {
      status(c: number) { resState.statusCode = c; return this; },
      json(b: any) { resState.body = b; return this; },
    } as any;

    await leadsController.getAnalytics(req, res);

    expect(resState.statusCode).toBe(200);
    expect(resState.body.data.summary.total).toBe(0);
    expect(queries.some((q) => q.includes('l.assigned_to IS NULL'))).toBe(true);
    expect(queries.some((q) => q.includes('l.created_at >= @date_from'))).toBe(true);
  });
});
