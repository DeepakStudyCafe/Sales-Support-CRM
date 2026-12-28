import jwt from 'jsonwebtoken';
import { getPool, sql } from '../config/database';
import { env } from '../config/environment';
import { logger } from '../utils/logger';
import {
  buildTicketResolvedFeedbackHtml,
  getAutomationCafeInlineLogos,
  sendZeptoMail,
} from './email.service';

let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

/**
 * Idempotently guarantees `resolved_by`, `csat_submitted_at`, and `feedback_email_sent_at`
 * exist on `tickets` (`csat_score` and `csat_feedback` are already in base schema).
 */
export async function ensureTicketFeedbackColumns(): Promise<void> {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    try {
      const pool = getPool();
      await pool.request().query(`
        IF COL_LENGTH('tickets', 'resolved_by') IS NULL
          ALTER TABLE tickets ADD resolved_by UNIQUEIDENTIFIER NULL;
        IF COL_LENGTH('tickets', 'csat_submitted_at') IS NULL
          ALTER TABLE tickets ADD csat_submitted_at DATETIME2 NULL;
        IF COL_LENGTH('tickets', 'feedback_email_sent_at') IS NULL
          ALTER TABLE tickets ADD feedback_email_sent_at DATETIME2 NULL;
      `);
      schemaReady = true;
    } catch (err: any) {
      logger.warn('ensureTicketFeedbackColumns warning', { error: err?.message });
    } finally {
      schemaPromise = null;
    }
  })();

  return schemaPromise;
}

interface FeedbackTokenPayload {
  purpose: 'ticket_feedback';
  ticketId: string;
  resolvedById: string | null;
}

export function createFeedbackToken(ticketId: string, resolvedById?: string | null): string {
  const payload: FeedbackTokenPayload = {
    purpose: 'ticket_feedback',
    ticketId,
    resolvedById: resolvedById || null,
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: '45d' });
}

export function verifyFeedbackToken(token: string): FeedbackTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as FeedbackTokenPayload;
  if (!decoded || decoded.purpose !== 'ticket_feedback' || !decoded.ticketId) {
    throw new Error('Invalid feedback link token');
  }
  return decoded;
}

export interface FeedbackDispatchResult {
  emailSent: boolean;
  emailError?: string;
  recipientEmail?: string | null;
  agentName?: string;
}

/**
 * Handles resolving/closing side effects: records resolving agent and sends
 * the ZeptoMail 5-star agent feedback email to the client (once per resolution cycle, unless forced).
 */
export async function handleTicketStatusSideEffects(opts: {
  ticketId: string;
  newStatus: string;
  actorUserId?: string | null;
  forceResend?: boolean;
}): Promise<FeedbackDispatchResult> {
  await ensureTicketFeedbackColumns();
  const pool = getPool();

  if (['Open', 'In Progress', 'Waiting for Customer'].includes(opts.newStatus)) {
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, opts.ticketId)
      .query(`
        UPDATE tickets
        SET resolved_at = NULL,
            closed_at = NULL,
            resolved_by = NULL,
            feedback_email_sent_at = NULL
        WHERE id = @id
      `);
    return { emailSent: false };
  }

  if (!['Resolved', 'Closed'].includes(opts.newStatus)) {
    return { emailSent: false };
  }

  const rowRes = await pool
    .request()
    .input('id', sql.UniqueIdentifier, opts.ticketId)
    .query<{
      id: string;
      ticket_number: string;
      title: string;
      status: string;
      assigned_to: string | null;
      resolved_by: string | null;
      feedback_email_sent_at: Date | null;
      category_name: string | null;
      customer_name: string | null;
      customer_email: string | null;
    }>(`
      SELECT
        t.id,
        t.ticket_number,
        t.title,
        t.status,
        t.assigned_to,
        t.resolved_by,
        t.feedback_email_sent_at,
        tc.name as category_name,
        CASE
          WHEN cu.id IS NOT NULL THEN NULLIF(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), '')
          WHEN l.id IS NOT NULL THEN NULLIF(LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, '')))), '')
          ELSE NULL
        END as customer_name,
        CASE
          WHEN cu.id IS NOT NULL THEN NULLIF(LTRIM(RTRIM(cu.email)), '')
          ELSE NULLIF(LTRIM(RTRIM(l.email)), '')
        END as customer_email
      FROM tickets t
      LEFT JOIN ticket_categories tc ON t.category_id = tc.id
      LEFT JOIN customers cu ON t.customer_id = cu.id
      LEFT JOIN leads l ON t.lead_id = l.id
      WHERE t.id = @id
    `);

  const ticket = rowRes.recordset[0];
  if (!ticket) {
    return { emailSent: false, emailError: 'Ticket not found' };
  }

  const resolvingAgentId = ticket.resolved_by || ticket.assigned_to || opts.actorUserId || null;

  if (resolvingAgentId && !ticket.resolved_by) {
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, opts.ticketId)
      .input('resolved_by', sql.UniqueIdentifier, resolvingAgentId)
      .query('UPDATE tickets SET resolved_by = @resolved_by WHERE id = @id AND resolved_by IS NULL');
  }

  let agentName = 'Support Team';
  let agentTeam: string | null = null;
  if (resolvingAgentId) {
    const agentRes = await pool
      .request()
      .input('uid', sql.UniqueIdentifier, resolvingAgentId)
      .query<{ full_name: string | null; team_name: string | null }>(`
        SELECT
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as full_name,
          COALESCE(tm.name, r.name) as team_name
        FROM users u
        LEFT JOIN teams tm ON u.team_id = tm.id
        LEFT JOIN roles r ON u.role_id = r.id
        WHERE u.id = @uid
      `);
    if (agentRes.recordset[0]?.full_name) {
      agentName = agentRes.recordset[0].full_name;
    }
    agentTeam = agentRes.recordset[0]?.team_name || null;
  }

  if (ticket.feedback_email_sent_at && !opts.forceResend) {
    return { emailSent: false, recipientEmail: ticket.customer_email, agentName };
  }

  if (!ticket.customer_email) {
    return {
      emailSent: false,
      emailError: 'Client email is not available on this ticket',
      recipientEmail: null,
      agentName,
    };
  }

  const token = createFeedbackToken(ticket.id, resolvingAgentId);
  const frontendBase = (env.FRONTEND_URL || 'http://localhost:3025').replace(/\/$/, '');
  const feedbackPageUrl = `${frontendBase}/ticket-feedback?token=${encodeURIComponent(token)}`;

  const inlineImages = getAutomationCafeInlineLogos();
  const hasBothInlineLogos = inlineImages.length === 2;

  const htmlBody = buildTicketResolvedFeedbackHtml({
    clientName: ticket.customer_name || 'Valued Customer',
    ticketNumber: ticket.ticket_number,
    ticketTitle: ticket.title,
    categoryName: ticket.category_name,
    statusLabel: opts.newStatus,
    resolvedAgentName: agentName,
    resolvedAgentTeam: agentTeam,
    feedbackPageUrl,
    useInlineLogos: hasBothInlineLogos,
    assetBaseUrl: frontendBase,
  });

  const mailResult = await sendZeptoMail({
    toEmail: ticket.customer_email,
    toName: ticket.customer_name,
    subject: `Re: [${ticket.ticket_number}] ${ticket.title} - Marked ${opts.newStatus}`,
    htmlBody,
    inlineImages: hasBothInlineLogos ? inlineImages : undefined,
  });

  if (mailResult.sent) {
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, ticket.id)
      .query('UPDATE tickets SET feedback_email_sent_at = GETUTCDATE() WHERE id = @id');

    await pool
      .request()
      .input('ticket_id', sql.UniqueIdentifier, ticket.id)
      .input('activity_type', sql.NVarChar, 'FEEDBACK_EMAIL_SENT')
      .input(
        'description',
        sql.NVarChar,
        `Feedback rating email sent to ${ticket.customer_email} for agent ${agentName}`
      )
      .input('performed_by', sql.UniqueIdentifier, opts.actorUserId || resolvingAgentId)
      .query(
        'INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)'
      );
  }

  return {
    emailSent: mailResult.sent,
    emailError: mailResult.error,
    recipientEmail: ticket.customer_email,
    agentName,
  };
}

export async function getPublicFeedbackContext(token: string) {
  await ensureTicketFeedbackColumns();
  const payload = verifyFeedbackToken(token);
  const pool = getPool();

  const res = await pool
    .request()
    .input('id', sql.UniqueIdentifier, payload.ticketId)
    .query(`
      SELECT
        t.id,
        t.ticket_number,
        t.title,
        t.status,
        t.resolved_at,
        t.closed_at,
        t.csat_score,
        t.csat_feedback,
        t.csat_submitted_at,
        tc.name as category_name,
        COALESCE(
          NULLIF(LTRIM(RTRIM(CONCAT(rb.first_name, ' ', ISNULL(rb.last_name, '')))), ''),
          NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''),
          'Support Team'
        ) as resolved_by_name,
        COALESCE(rb_tm.name, rb_r.name, au_tm.name, au_r.name) as resolved_by_team_name,
        CASE
          WHEN cu.id IS NOT NULL THEN NULLIF(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), '')
          WHEN l.id IS NOT NULL THEN NULLIF(LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, '')))), '')
          ELSE 'Valued Customer'
        END as customer_name
      FROM tickets t
      LEFT JOIN ticket_categories tc ON t.category_id = tc.id
      LEFT JOIN users rb ON t.resolved_by = rb.id
      LEFT JOIN teams rb_tm ON rb.team_id = rb_tm.id
      LEFT JOIN roles rb_r ON rb.role_id = rb_r.id
      LEFT JOIN users au ON t.assigned_to = au.id
      LEFT JOIN teams au_tm ON au.team_id = au_tm.id
      LEFT JOIN roles au_r ON au.role_id = au_r.id
      LEFT JOIN customers cu ON t.customer_id = cu.id
      LEFT JOIN leads l ON t.lead_id = l.id
      WHERE t.id = @id
    `);

  return res.recordset[0] || null;
}

export async function submitPublicFeedback(opts: {
  token: string;
  rating: number;
  feedback?: string;
}) {
  await ensureTicketFeedbackColumns();
  const payload = verifyFeedbackToken(opts.token);
  const pool = getPool();

  const existing = await getPublicFeedbackContext(opts.token);
  if (!existing) {
    throw new Error('Ticket not found');
  }

  const cleanFeedback = opts.feedback ? opts.feedback.trim().slice(0, 1000) : null;

  await pool
    .request()
    .input('id', sql.UniqueIdentifier, payload.ticketId)
    .input('rating', sql.Int, opts.rating)
    .input('feedback', sql.NVarChar, cleanFeedback)
    .query(`
      UPDATE tickets
      SET csat_score = @rating,
          csat_feedback = @feedback,
          csat_submitted_at = GETUTCDATE(),
          updated_at = GETUTCDATE()
      WHERE id = @id
    `);

  const agentLabel = existing.resolved_by_name || 'Support Agent';
  const summaryNote = cleanFeedback
    ? `Client rated ${agentLabel} ${opts.rating}/5 stars: "${cleanFeedback}"`
    : `Client rated ${agentLabel} ${opts.rating}/5 stars`;

  await pool
    .request()
    .input('ticket_id', sql.UniqueIdentifier, payload.ticketId)
    .input('activity_type', sql.NVarChar, 'CSAT_SUBMITTED')
    .input('description', sql.NVarChar, summaryNote)
    .input('performed_by', sql.UniqueIdentifier, payload.resolvedById || null)
    .query(
      'INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)'
    );

  return getPublicFeedbackContext(opts.token);
}
