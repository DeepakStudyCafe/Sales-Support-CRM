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

function buildApp(roleName = 'Super Admin', userId = AGENT_ID) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { userId, id: userId, roleName };
    next();
  });
  app.use('/api/v1/tickets', ticketsRoutes);
  return app;
}

describe('Support Reviews & CSAT Analytics API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('GET /api/v1/tickets/reviews/analytics computes summary, distribution, and Support Agent CSAT breakdown', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('AS resolved_tickets')) {
          return Promise.resolve({
            recordset: [
              {
                agent_id: AGENT_ID,
                agent_name: 'Siddhant',
                agent_email: 'support@studycafe.in',
                team_name: 'Technical Support',
                resolved_tickets: 8,
                total_reviews: 4,
                avg_rating: 4.25,
                positive_count: 3,
                negative_count: 1,
                star_5: 2,
                star_4: 1,
                star_3: 0,
                star_2: 1,
                star_1: 0,
                comment_count: 3,
                latest_review_at: '2026-12-29T08:00:00.000Z',
              },
            ],
          });
        }
        if (q.includes('AS total_reviews') && q.includes('AS star_5')) {
          return Promise.resolve({
            recordset: [
              {
                total_reviews: 4,
                avg_rating: 4.25,
                positive_reviews: 3,
                neutral_reviews: 0,
                negative_reviews: 1,
                star_5: 2,
                star_4: 1,
                star_3: 0,
                star_2: 1,
                star_1: 0,
                with_comment_count: 3,
              },
            ],
          });
        }
        if (q.includes('AS resolved_total')) {
          return Promise.resolve({ recordset: [{ resolved_total: 8 }] });
        }
        if (q.includes('GROUP BY t.category_id')) {
          return Promise.resolve({
            recordset: [
              {
                category_id: '22222222-2222-2222-2222-222222222222',
                category_name: 'Complaint',
                total_reviews: 4,
                avg_rating: 4.25,
                positive_count: 3,
              },
            ],
          });
        }
        return Promise.resolve({
          recordset: [{ ist_date: '2026-12-29', review_count: 4, avg_rating: 4.25 }],
        });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const res = await request(buildApp('Super Admin')).get('/api/v1/tickets/reviews/analytics');

    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({
      totalReviews: 4,
      averageRating: 4.25,
      csatPercentage: 75,
      positiveReviews: 3,
      neutralReviews: 0,
      negativeReviews: 1,
      fiveStarCount: 2,
      withCommentCount: 3,
      resolvedTotal: 8,
      feedbackResponseRate: 50,
    });
    expect(res.body.data.ratingDistribution).toHaveLength(5);
    expect(res.body.data.agentAnalytics[0]).toMatchObject({
      agentName: 'Siddhant',
      teamName: 'Technical Support',
      totalReviews: 4,
      avgRating: 4.25,
      csatPct: 75,
      responseRate: 50,
    });
    expect(res.body.data.dailyTrend).toHaveLength(1);
  });

  test('GET /api/v1/tickets/reviews filters by agent, rating, comments, and scopes non-admin users', async () => {
    const queries: string[] = [];
    const reqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        queries.push(q);
        if (q.includes('COUNT(1) AS total')) {
          return Promise.resolve({ recordset: [{ total: 1 }] });
        }
        return Promise.resolve({
          recordset: [
            {
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              ticket_number: 'TKT-000012',
              title: 'Tally Connector Help',
              csat_score: 5,
              csat_feedback: 'Very fast resolution!',
              agent_name: 'Siddhant',
              customer_name: 'Deepak Sharma',
            },
          ],
        });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => reqMock });

    const supportRes = await request(buildApp('Support', AGENT_ID)).get(
      '/api/v1/tickets/reviews?rating=5&hasComment=true&sortBy=highest'
    );

    expect(supportRes.status).toBe(200);
    expect(supportRes.body.data).toHaveLength(1);
    expect(queries[0]).toContain('t.resolved_by = @scopeUser');
    expect(queries[0]).toContain('t.csat_score = @ratingScore');
    expect(queries[1]).toContain('ORDER BY t.csat_score DESC');
  });

  test('GET /api/v1/tickets/reviews/analytics handles empty SQL sums cleanly without NaN and clamps responseRate to 100%', async () => {
    // 1) Empty zero-review state (SQL SUM returns null)
    const emptyReqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        if (q.includes('AS resolved_tickets') || q.includes('GROUP BY t.category_id') || q.includes('ist_date')) {
          return Promise.resolve({ recordset: [] });
        }
        if (q.includes('AS resolved_total')) {
          return Promise.resolve({ recordset: [{ resolved_total: 0 }] });
        }
        return Promise.resolve({
          recordset: [
            {
              total_reviews: 0,
              avg_rating: null,
              positive_reviews: null,
              neutral_reviews: null,
              negative_reviews: null,
              star_5: null,
              star_4: null,
              star_3: null,
              star_2: null,
              star_1: null,
              with_comment_count: null,
            },
          ],
        });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => emptyReqMock });

    const emptyRes = await request(buildApp('Super Admin')).get('/api/v1/tickets/reviews/analytics');
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.data.summary).toEqual({
      totalReviews: 0,
      averageRating: 0,
      csatPercentage: 0,
      positiveReviews: 0,
      neutralReviews: 0,
      negativeReviews: 0,
      fiveStarCount: 0,
      withCommentCount: 0,
      resolvedTotal: 0,
      feedbackResponseRate: 0,
    });
    expect(emptyRes.body.data.ratingDistribution.every((d: any) => d.count === 0 && d.sharePct === 0)).toBe(true);

    // 2) Cross-window date mismatch where reviews > resolvedTotal clamps responseRate at 100
    const clampReqMock = {
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockImplementation((q: string) => {
        if (q.includes('AS resolved_tickets')) {
          return Promise.resolve({
            recordset: [
              {
                agent_id: AGENT_ID,
                agent_name: 'Siddhant',
                team_name: 'Support',
                resolved_tickets: 2,
                total_reviews: 5,
                avg_rating: 4.4,
                positive_count: 4,
                negative_count: 1,
                star_5: 3,
                star_4: 1,
                star_3: 0,
                star_2: 1,
                star_1: 0,
              },
            ],
          });
        }
        if (q.includes('AS resolved_total')) {
          return Promise.resolve({ recordset: [{ resolved_total: 2 }] });
        }
        if (q.includes('AS total_reviews')) {
          return Promise.resolve({
            recordset: [
              {
                total_reviews: 5,
                avg_rating: 4.4,
                positive_reviews: 4,
                neutral_reviews: 0,
                negative_reviews: 1,
                star_5: 3,
                star_4: 1,
                star_3: 0,
                star_2: 1,
                star_1: 0,
                with_comment_count: 2,
              },
            ],
          });
        }
        return Promise.resolve({ recordset: [] });
      }),
    };
    mockedGetPool.mockReturnValue({ request: () => clampReqMock });

    const clampRes = await request(buildApp('Super Admin')).get(
      `/api/v1/tickets/reviews/analytics?agentId=${AGENT_ID}&dateFrom=2026-12-28&dateTo=2026-12-29`
    );
    expect(clampRes.status).toBe(200);
    expect(clampRes.body.data.summary.feedbackResponseRate).toBe(100);
    expect(clampRes.body.data.summary.csatPercentage).toBe(80);
    const distSum = clampRes.body.data.ratingDistribution.reduce((acc: number, x: any) => acc + x.count, 0);
    expect(distSum).toBe(clampRes.body.data.summary.totalReviews);
    expect(clampRes.body.data.agentAnalytics[0].responseRate).toBe(100);
    expect(clampRes.body.data.agentAnalytics[0].csatPct).toBe(80);
  });
});
