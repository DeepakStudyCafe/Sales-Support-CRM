import express from 'express';
import request from 'supertest';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import {
  buildTicketResolvedFeedbackHtml,
  getAutomationCafeInlineLogos,
  LOGO_CID_DARK,
  LOGO_CID_LIGHT,
  sendZeptoMail,
} from '../services/email.service';
import { createFeedbackToken, verifyFeedbackToken } from '../services/ticketFeedback.service';
import publicFeedbackRoutes from '../routes/publicFeedback.routes';
import { env } from '../config/environment';
import { getPool } from '../config/database';

jest.mock('axios');
jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {
    UniqueIdentifier: 'UniqueIdentifier',
    Int: 'Int',
    NVarChar: 'NVarChar',
  },
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedGetPool = getPool as jest.Mock;

describe('Ticket Feedback & Zoho ZeptoMail Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('createFeedbackToken and verifyFeedbackToken roundtrip signed payload', () => {
    const token = createFeedbackToken('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
    const decoded = verifyFeedbackToken(token);
    expect(decoded.ticketId).toBe('11111111-1111-1111-1111-111111111111');
    expect(decoded.resolvedById).toBe('22222222-2222-2222-2222-222222222222');
  });

  test('verifyFeedbackToken rejects tokens with wrong purpose or tampered signature', () => {
    const wrongPurpose = jwt.sign({ purpose: 'other', ticketId: '123' }, env.JWT_ACCESS_SECRET);
    expect(() => verifyFeedbackToken(wrongPurpose)).toThrow();
    expect(() => verifyFeedbackToken('invalid.jwt.token')).toThrow();
  });

  test('buildTicketResolvedFeedbackHtml renders inline CID logos, no background colors, and only 5 clickable stars', () => {
    const logos = getAutomationCafeInlineLogos();
    expect(logos).toHaveLength(2);
    expect(logos.map((l) => l.cid)).toEqual([LOGO_CID_LIGHT, LOGO_CID_DARK]);

    const html = buildTicketResolvedFeedbackHtml({
      clientName: 'Ramesh <Kumar>',
      ticketNumber: 'TKT-000042',
      ticketTitle: 'Tally Sync Issue',
      categoryName: 'Technical Support',
      statusLabel: 'Resolved',
      resolvedAgentName: 'Siddhant',
      resolvedAgentTeam: 'Technical Support',
      feedbackPageUrl: 'https://crm.automationcafe.in/ticket-feedback?token=abc',
      useInlineLogos: true,
    });

    expect(html).toContain('TKT-000042');
    expect(html).toContain('Ramesh &lt;Kumar&gt;');
    expect(html).toContain('Siddhant');
    expect(html).toContain(`cid:${LOGO_CID_LIGHT}`);
    expect(html).toContain(`cid:${LOGO_CID_DARK}`);
    expect(html).toContain('class="email-card"');
    expect(html).toContain('text-align:center');
    expect(html).toContain('margin:0 auto');
    expect(html).toContain('font-family:system-ui');
    expect(html).toContain('&#9734;');
    expect(html).not.toContain('&#9733;');
    expect(html).not.toContain('background-color');
    for (let star = 1; star <= 5; star++) {
      expect(html).toContain(`https://crm.automationcafe.in/ticket-feedback?token=abc&amp;rating=${star}&amp;auto=1`);
    }
    expect(html).not.toContain('Poor');
    expect(html).not.toContain('Excellent');
  });

  test('sendZeptoMail formats Authorization header and posts expected payload', async () => {
    const prevKey = env.ZOHO_EMAIL_API_KEY;
    const prevUrl = env.ZOHO_EMAIL_API_URL;
    const prevFrom = env.ZOHO_FROM_EMAIL;

    (env as any).ZOHO_EMAIL_API_KEY = 'Zoho-enczapikey test_secret_key';
    (env as any).ZOHO_EMAIL_API_URL = 'https://api.zeptomail.com/v1.1/email';
    (env as any).ZOHO_FROM_EMAIL = 'noreply@automationcafe.in';

    mockedAxios.post.mockResolvedValueOnce({ status: 201, data: { message: 'OK' } });

    const res = await sendZeptoMail({
      toEmail: 'client@example.com',
      toName: 'Client Name',
      subject: 'Ticket Resolved',
      htmlBody: '<p>Hello</p>',
    });

    expect(res.sent).toBe(true);
    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://api.zeptomail.com/v1.1/email',
      expect.objectContaining({
        from: expect.objectContaining({ address: 'noreply@automationcafe.in' }),
        to: [{ email_address: { address: 'client@example.com', name: 'Client Name' } }],
        subject: 'Ticket Resolved',
        htmlbody: '<p>Hello</p>',
      }),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Zoho-enczapikey test_secret_key',
        }),
      })
    );

    (env as any).ZOHO_EMAIL_API_KEY = prevKey;
    (env as any).ZOHO_EMAIL_API_URL = prevUrl;
    (env as any).ZOHO_FROM_EMAIL = prevFrom;
  });

  test('public ticket-feedback routes load context and validate/submit 5-star ratings', async () => {
    const queryMock = jest.fn().mockImplementation(async (sqlStr: string) => {
      if (sqlStr.includes("IF COL_LENGTH('tickets'")) return { recordset: [] };
      if (sqlStr.includes('FROM tickets t')) {
        return {
          recordset: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              ticket_number: 'TKT-000010',
              title: 'Installation Issue',
              status: 'Resolved',
              resolved_by_name: 'Siddhant',
              resolved_by_team_name: 'Technical Support',
              customer_name: 'Aman Verma',
              csat_score: 5,
              csat_feedback: 'Very helpful!',
            },
          ],
        };
      }
      return { recordset: [] };
    });

    const requestObj = {
      input: jest.fn().mockReturnThis(),
      query: queryMock,
    };
    mockedGetPool.mockReturnValue({ request: () => requestObj });

    const app = express();
    app.use(express.json());
    app.use('/api/v1/public/ticket-feedback', publicFeedbackRoutes);

    const token = createFeedbackToken('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');

    const getRes = await request(app).get(`/api/v1/public/ticket-feedback?token=${encodeURIComponent(token)}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.ticket_number).toBe('TKT-000010');
    expect(getRes.body.data.resolved_by_name).toBe('Siddhant');

    const badRating = await request(app)
      .post('/api/v1/public/ticket-feedback')
      .send({ token, rating: 6 });
    expect(badRating.status).toBe(400);

    const postRes = await request(app)
      .post('/api/v1/public/ticket-feedback')
      .send({ token, rating: 5, feedback: 'Very helpful!' });
    expect(postRes.status).toBe(200);
    expect(postRes.body.success).toBe(true);
    expect(postRes.body.data.csat_score).toBe(5);
  });
});
