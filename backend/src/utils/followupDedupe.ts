import { getPool, sql } from '../config/database';

/**
 * Deduplicates `follow_ups` rows by `lead_id` (keeping standalone `lead_id IS NULL` rows intact)
 * so a lead added/rescheduled multiple times appears only once in Tasks & Follow-ups Hub.
 * Prioritizes active (Pending / non-completed) rows first, then latest updated/created timestamp.
 */
export const DEDUP_FOLLOW_UPS_CTE = `
  WITH dedup_follow_ups AS (
    SELECT f.*,
      ROW_NUMBER() OVER (
        PARTITION BY CASE
          WHEN f.lead_id IS NOT NULL THEN CONCAT('L:', CAST(f.lead_id AS VARCHAR(36)))
          ELSE CONCAT('F:', CAST(f.id AS VARCHAR(36)))
        END
        ORDER BY
          CASE
            WHEN LOWER(ISNULL(NULLIF(LTRIM(RTRIM(f.status)), ''), 'pending')) NOT IN ('completed', 'cancelled') THEN 0
            ELSE 1
          END ASC,
          COALESCE(f.updated_at, f.created_at) DESC,
          f.scheduled_at DESC,
          f.created_at DESC
      ) AS __rn
    FROM follow_ups f
  )
`;

export interface UpsertFollowUpInput {
  type?: string;
  title: string;
  description?: string | null;
  scheduledAt: Date;
  assignedTo: string;
  priority?: string;
  leadId?: string | null;
  customerId?: string | null;
  ticketId?: string | null;
  callId?: string | null;
  createdBy?: string | null;
}

/**
 * Inserts a new follow-up or updates the existing follow-up row for a given `leadId`
 * (and cleans up any extra duplicate rows for that `leadId`) so Leads Hub -> Follow-ups
 * never accumulates duplicate entries for the same lead.
 */
export async function upsertLeadFollowUp(input: UpsertFollowUpInput): Promise<string> {
  const pool = getPool();

  if (input.leadId) {
    const existingRes = await pool
      .request()
      .input('lead_id', sql.UniqueIdentifier, input.leadId)
      .query<{ id: string }>(`
        SELECT TOP 1 id
        FROM follow_ups
        WHERE lead_id = @lead_id
        ORDER BY
          CASE
            WHEN LOWER(ISNULL(NULLIF(LTRIM(RTRIM(status)), ''), 'pending')) NOT IN ('completed', 'cancelled') THEN 0
            ELSE 1
          END ASC,
          COALESCE(updated_at, created_at) DESC,
          created_at DESC
      `);

    const existingId = existingRes.recordset[0]?.id;
    if (existingId) {
      await pool
        .request()
        .input('id', sql.UniqueIdentifier, existingId)
        .input('lead_id', sql.UniqueIdentifier, input.leadId)
        .input('type', sql.NVarChar, input.type || 'Callback')
        .input('title', sql.NVarChar, input.title)
        .input('description', sql.NVarChar, input.description ?? null)
        .input('scheduled_at', sql.DateTime2, input.scheduledAt)
        .input('assigned_to', sql.UniqueIdentifier, input.assignedTo)
        .input('priority', sql.NVarChar, input.priority || 'Medium')
        .query(`
          UPDATE follow_ups
          SET type = @type,
              title = @title,
              description = @description,
              scheduled_at = @scheduled_at,
              assigned_to = @assigned_to,
              priority = @priority,
              status = 'Pending',
              completed_at = NULL,
              completed_by = NULL,
              reminder_sent = 0,
              reminder_sent_at = NULL,
              updated_at = GETUTCDATE()
          WHERE id = @id;

          DELETE FROM follow_ups
          WHERE lead_id = @lead_id AND id <> @id;
        `);

      return existingId;
    }
  }

  const inserted = await pool
    .request()
    .input('type', sql.NVarChar, input.type || 'Task')
    .input('title', sql.NVarChar, input.title)
    .input('description', sql.NVarChar, input.description ?? null)
    .input('scheduled_at', sql.DateTime2, input.scheduledAt)
    .input('assigned_to', sql.UniqueIdentifier, input.assignedTo)
    .input('priority', sql.NVarChar, input.priority || 'Medium')
    .input('lead_id', sql.UniqueIdentifier, input.leadId ?? null)
    .input('customer_id', sql.UniqueIdentifier, input.customerId ?? null)
    .input('ticket_id', sql.UniqueIdentifier, input.ticketId ?? null)
    .input('call_id', sql.UniqueIdentifier, input.callId ?? null)
    .input('created_by', sql.UniqueIdentifier, input.createdBy ?? null)
    .query<{ id: string }>(`
      INSERT INTO follow_ups (type, title, description, scheduled_at, assigned_to, priority, lead_id, customer_id, ticket_id, call_id, created_by)
      OUTPUT INSERTED.id
      VALUES (@type, @title, @description, @scheduled_at, @assigned_to, @priority, @lead_id, @customer_id, @ticket_id, @call_id, @created_by)
    `);

  return inserted.recordset[0].id;
}
