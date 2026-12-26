import { getPool, sql } from '../config/database';
import { BaseRepository } from './base.repository';
import { parseDateFrom, parseDateTo } from '../utils/date';

const isUuid = (v?: string | null): boolean =>
  !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export interface LeadRecord {
  id: string;
  first_name: string;
  last_name?: string;
  email?: string;
  phone: string;
  alt_phone?: string;
  company?: string;
  source_id?: string;
  source_name?: string;
  status: string;
  priority: string;
  pipeline_stage: string;
  assigned_to?: string;
  assigned_to_name?: string;
  notes?: string;
  duplicate_of?: string;
  converted_at?: Date;
  converted_to_customer_id?: string;
  lost_reason?: string;
  lost_at?: Date;
  city?: string;
  state?: string;
  country?: string;
  created_by?: string;
  created_by_name?: string;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date;
}

export interface CreateLeadInput {
  first_name: string;
  last_name?: string;
  email?: string;
  phone: string;
  alt_phone?: string;
  company?: string;
  source_id?: string;
  status?: string;
  priority?: string;
  pipeline_stage?: string;
  assigned_to?: string;
  notes?: string;
  city?: string;
  state?: string;
  country?: string;
  created_by: string;
}

export interface LeadFilterOptions {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  priority?: string;
  sourceId?: string;
  assignedTo?: string;
  batchName?: string;
  pipelineStage?: string;
  dateFrom?: string;
  dateTo?: string;
  dateType?: 'last_remarks' | 'created_at';
  sortBy?: string;
  sortOrder?: 'ASC' | 'DESC';
  userId?: string;      // For non-admin: only show own leads
  isAdmin?: boolean;    // Admin can see all
}

export class LeadRepository extends BaseRepository {
  protected tableName = 'leads';

  async findAll(options: LeadFilterOptions): Promise<{ data: LeadRecord[]; total: number }> {
    const pool = getPool();
    const offset = (options.page - 1) * options.limit;
    const request = pool.request();
    const countRequest = pool.request();
    const where: string[] = ['l.deleted_at IS NULL'];

    if (options.search) {
      where.push(`(l.first_name LIKE @search OR l.last_name LIKE @search OR l.email LIKE @search OR l.phone LIKE @search OR l.company LIKE @search)`);
      request.input('search', sql.NVarChar, `%${options.search}%`);
      countRequest.input('search', sql.NVarChar, `%${options.search}%`);
    }
    if (options.status) {
      where.push('l.status = @status');
      request.input('status', sql.NVarChar, options.status);
      countRequest.input('status', sql.NVarChar, options.status);
    }
    if (options.priority) {
      where.push('l.priority = @priority');
      request.input('priority', sql.NVarChar, options.priority);
      countRequest.input('priority', sql.NVarChar, options.priority);
    }
    if (options.sourceId && isUuid(options.sourceId)) {
      where.push('l.source_id = @source_id');
      request.input('source_id', sql.UniqueIdentifier, options.sourceId);
      countRequest.input('source_id', sql.UniqueIdentifier, options.sourceId);
    }
    if (options.assignedTo === 'unassigned') {
      where.push('l.assigned_to IS NULL');
    } else if (options.assignedTo && isUuid(options.assignedTo)) {
      where.push('l.assigned_to = @assigned_to');
      request.input('assigned_to', sql.UniqueIdentifier, options.assignedTo);
      countRequest.input('assigned_to', sql.UniqueIdentifier, options.assignedTo);
    }
    if (options.batchName) {
      where.push("COALESCE(NULLIF(LTRIM(RTRIM(l.batch_name)), ''), 'General Direct Leads') = @batch_name");
      request.input('batch_name', sql.NVarChar, options.batchName);
      countRequest.input('batch_name', sql.NVarChar, options.batchName);
    }
    if (options.pipelineStage) {
      where.push('l.pipeline_stage = @pipeline_stage');
      request.input('pipeline_stage', sql.NVarChar, options.pipelineStage);
      countRequest.input('pipeline_stage', sql.NVarChar, options.pipelineStage);
    }
    const dateField = options.dateType === 'created_at' ? 'created_at' : 'last_remarks';
    if (options.dateFrom) {
      if (dateField === 'created_at') {
        where.push('l.created_at >= @date_from');
      } else {
        where.push('la_last.last_activity_at IS NOT NULL AND la_last.last_activity_at >= @date_from');
      }
      request.input('date_from', sql.DateTime2, parseDateFrom(options.dateFrom));
      countRequest.input('date_from', sql.DateTime2, parseDateFrom(options.dateFrom));
    }
    if (options.dateTo) {
      if (dateField === 'created_at') {
        where.push('l.created_at <= @date_to');
      } else {
        where.push('la_last.last_activity_at IS NOT NULL AND la_last.last_activity_at <= @date_to');
      }
      request.input('date_to', sql.DateTime2, parseDateTo(options.dateTo));
      countRequest.input('date_to', sql.DateTime2, parseDateTo(options.dateTo));
    }
    if (!options.isAdmin && options.userId) {
      where.push('l.assigned_to = @user_id');
      request.input('user_id', sql.UniqueIdentifier, options.userId);
      countRequest.input('user_id', sql.UniqueIdentifier, options.userId);
    }

    const whereClause = `WHERE ${where.join(' AND ')}`;
    const allowedSortCols: Record<string, string> = {
      created_at: 'l.created_at', first_name: 'l.first_name',
      status: 'l.status', priority: 'l.priority', phone: 'l.phone',
    };
    const sortCol = allowedSortCols[options.sortBy ?? 'created_at'] ?? 'l.created_at';
    const sortDir = options.sortOrder ?? 'DESC';
    const orderBySql = `${sortCol} ${sortDir}, l.id ASC`;

    request.input('limit', sql.Int, options.limit);
    request.input('offset', sql.Int, offset);

    const lastActivityApply = `
      OUTER APPLY (
        SELECT TOP 1 la.created_at as last_activity_at
        FROM lead_activities la
        WHERE la.lead_id = l.id AND la.activity_type = 'NOTE'
        ORDER BY la.created_at DESC
      ) la_last
    `;

    const countResult = await countRequest.query<{ total: number }>(
      `SELECT COUNT(1) as total FROM leads l ${lastActivityApply} ${whereClause}`
    );

    const dataResult = await request.query<LeadRecord>(`
      SELECT l.*,
        ls.name as source_name,
        CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name,
        CONCAT(cu.first_name, ' ', cu.last_name) as created_by_name,
        la_last.last_activity_at
      FROM leads l
      LEFT JOIN lead_sources ls ON l.source_id = ls.id
      LEFT JOIN users au ON l.assigned_to = au.id
      LEFT JOIN users cu ON l.created_by = cu.id
      ${lastActivityApply}
      ${whereClause}
      ORDER BY ${orderBySql}
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const leads = dataResult.recordset as Array<LeadRecord & { remark_timeline?: any[] }>;

    if (leads.length > 0) {
      const actReq = pool.request();
      const idPlaceholders = leads.map((l, idx) => {
        actReq.input(`lid_${idx}`, sql.UniqueIdentifier, l.id);
        return `@lid_${idx}`;
      });

      const actRes = await actReq.query<{
        id: string;
        lead_id: string;
        description: string;
        performed_by_name: string | null;
        created_at: Date;
      }>(`
        SELECT la.id, la.lead_id, la.description,
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as performed_by_name,
          la.created_at
        FROM lead_activities la
        LEFT JOIN users u ON la.performed_by = u.id
        WHERE la.activity_type = 'NOTE'
          AND la.lead_id IN (${idPlaceholders.join(', ')})
        ORDER BY la.created_at ASC
      `);

      const byLead = new Map<string, any[]>();
      for (const row of actRes.recordset) {
        const list = byLead.get(row.lead_id) || [];
        list.push({
          id: row.id,
          description: row.description,
          performed_by_name: row.performed_by_name || 'System',
          created_at: row.created_at,
        });
        byLead.set(row.lead_id, list);
      }

      for (const lead of leads) {
        lead.remark_timeline = byLead.get(lead.id) || [];
      }
    }

    return {
      data: leads,
      total: countResult.recordset[0]?.total ?? 0,
    };
  }

  async findById<T = LeadRecord>(id: string): Promise<T | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input('id', sql.UniqueIdentifier, id)
      .query<LeadRecord>(`
        SELECT l.*,
          ls.name as source_name,
          CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name,
          CONCAT(cu.first_name, ' ', cu.last_name) as created_by_name
        FROM leads l
        LEFT JOIN lead_sources ls ON l.source_id = ls.id
        LEFT JOIN users au ON l.assigned_to = au.id
        LEFT JOIN users cu ON l.created_by = cu.id
        WHERE l.id = @id AND l.deleted_at IS NULL
      `);
    return (result.recordset[0] ?? null) as T | null;
  }

  async checkDuplicate(phone: string, email?: string, excludeId?: string): Promise<LeadRecord | null> {
    const pool = getPool();
    const request = pool.request().input('phone', sql.NVarChar, phone);
    let query = 'SELECT TOP 1 * FROM leads WHERE deleted_at IS NULL AND phone = @phone';
    if (email) {
      query += ' OR email = @email';
      request.input('email', sql.NVarChar, email);
    }
    if (excludeId) {
      query += ' AND id != @excludeId';
      request.input('excludeId', sql.UniqueIdentifier, excludeId);
    }
    const result = await request.query<LeadRecord>(query);
    return result.recordset[0] ?? null;
  }

  async create(input: CreateLeadInput): Promise<LeadRecord> {
    const pool = getPool();
    const result = await pool
      .request()
      .input('first_name', sql.NVarChar, input.first_name)
      .input('last_name', sql.NVarChar, input.last_name ?? null)
      .input('email', sql.NVarChar, input.email ?? null)
      .input('phone', sql.NVarChar, input.phone)
      .input('alt_phone', sql.NVarChar, input.alt_phone ?? null)
      .input('company', sql.NVarChar, input.company ?? null)
      .input('source_id', sql.UniqueIdentifier, input.source_id ?? null)
      .input('status', sql.NVarChar, input.status ?? 'New')
      .input('priority', sql.NVarChar, input.priority ?? 'Medium')
      .input('pipeline_stage', sql.NVarChar, input.pipeline_stage ?? 'New')
      .input('assigned_to', sql.UniqueIdentifier, input.assigned_to ?? null)
      .input('notes', sql.NVarChar, input.notes ?? null)
      .input('city', sql.NVarChar, input.city ?? null)
      .input('state', sql.NVarChar, input.state ?? null)
      .input('country', sql.NVarChar, input.country ?? 'India')
      .input('created_by', sql.UniqueIdentifier, input.created_by)
      .query<LeadRecord>(`
        INSERT INTO leads (first_name, last_name, email, phone, alt_phone, company, source_id, status, priority, pipeline_stage, assigned_to, notes, city, state, country, created_by)
        OUTPUT INSERTED.*
        VALUES (@first_name, @last_name, @email, @phone, @alt_phone, @company, @source_id, @status, @priority, @pipeline_stage, @assigned_to, @notes, @city, @state, @country, @created_by)
      `);
    return result.recordset[0];
  }

  async update(id: string, input: Partial<CreateLeadInput> & {
    status?: string; pipeline_stage?: string; lost_reason?: string; lost_at?: Date;
    converted_at?: Date; converted_to_customer_id?: string; duplicate_of?: string;
  }): Promise<LeadRecord | null> {
    const pool = getPool();
    const setClauses: string[] = ['updated_at = GETUTCDATE()'];
    const request = pool.request().input('id', sql.UniqueIdentifier, id);

    const fields: Array<[string, any, unknown]> = [
      ['first_name', sql.NVarChar, input.first_name],
      ['last_name', sql.NVarChar, input.last_name],
      ['email', sql.NVarChar, input.email],
      ['phone', sql.NVarChar, input.phone],
      ['alt_phone', sql.NVarChar, input.alt_phone],
      ['company', sql.NVarChar, input.company],
      ['source_id', sql.UniqueIdentifier, input.source_id],
      ['status', sql.NVarChar, input.status],
      ['priority', sql.NVarChar, input.priority],
      ['pipeline_stage', sql.NVarChar, input.pipeline_stage],
      ['assigned_to', sql.UniqueIdentifier, input.assigned_to],
      ['notes', sql.NVarChar, input.notes],
      ['city', sql.NVarChar, input.city],
      ['state', sql.NVarChar, input.state],
      ['country', sql.NVarChar, input.country],
      ['lost_reason', sql.NVarChar, input.lost_reason],
      ['lost_at', sql.DateTime2, input.lost_at],
      ['converted_at', sql.DateTime2, input.converted_at],
      ['converted_to_customer_id', sql.UniqueIdentifier, input.converted_to_customer_id],
      ['duplicate_of', sql.UniqueIdentifier, input.duplicate_of],
    ];

    for (const [key, type, value] of fields) {
      if (value !== undefined) {
        setClauses.push(`${key} = @${key}`);
        request.input(key, type, value ?? null);
      }
    }

    const result = await request.query<LeadRecord>(`
      UPDATE leads SET ${setClauses.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @id AND deleted_at IS NULL
    `);
    return result.recordset[0] ?? null;
  }

  async addActivity(data: {
    leadId: string;
    activityType: string;
    description: string;
    performedBy: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const pool = getPool();
    await pool
      .request()
      .input('lead_id', sql.UniqueIdentifier, data.leadId)
      .input('activity_type', sql.NVarChar, data.activityType)
      .input('description', sql.NVarChar, data.description)
      .input('performed_by', sql.UniqueIdentifier, data.performedBy)
      .input('metadata', sql.NVarChar, data.metadata ? JSON.stringify(data.metadata) : null)
      .query(`
        INSERT INTO lead_activities (lead_id, activity_type, description, performed_by, metadata, created_at)
        VALUES (@lead_id, @activity_type, @description, @performed_by, @metadata, GETUTCDATE())
      `);
  }

  async getActivities(leadId: string): Promise<Array<{ id: string; activity_type: string; description: string; performed_by_name: string; created_at: Date }>> {
    const pool = getPool();
    const result = await pool.request().input('lead_id', sql.UniqueIdentifier, leadId).query(`
      SELECT la.*, CONCAT(u.first_name, ' ', u.last_name) as performed_by_name
      FROM lead_activities la
      LEFT JOIN users u ON la.performed_by = u.id
      WHERE la.lead_id = @lead_id
      ORDER BY la.created_at DESC
    `);
    return result.recordset;
  }

  async recordAssignment(data: {
    leadId: string;
    assignedFrom?: string;
    assignedTo: string;
    assignedBy: string;
    reason?: string;
  }): Promise<void> {
    const pool = getPool();
    await pool
      .request()
      .input('lead_id', sql.UniqueIdentifier, data.leadId)
      .input('assigned_from', sql.UniqueIdentifier, data.assignedFrom ?? null)
      .input('assigned_to', sql.UniqueIdentifier, data.assignedTo)
      .input('assigned_by', sql.UniqueIdentifier, data.assignedBy)
      .input('reason', sql.NVarChar, data.reason ?? null)
      .query(`
        INSERT INTO lead_assignments (lead_id, assigned_from, assigned_to, assigned_by, reason)
        VALUES (@lead_id, @assigned_from, @assigned_to, @assigned_by, @reason)
      `);
  }

  async getDashboardStats(options: {
    userId?: string;
    isAdmin: boolean;
    dateFrom?: Date;
    dateTo?: Date;
    assignedTo?: string;
    sourceId?: string;
    status?: string;
    priority?: string;
    batchName?: string;
    search?: string;
  }): Promise<{
    total: number;
    new: number;
    active: number;
    not_connected: number;
    not_interested: number;
    converted: number;
    lost: number;
    byStatus: Array<{ status: string; count: number }>;
  }> {
    const pool = getPool();
    const bindFilters = (req: sql.Request) => {
      let where = 'deleted_at IS NULL';
      if (!options.isAdmin && options.userId) {
        where += ' AND assigned_to = @userId';
        req.input('userId', sql.UniqueIdentifier, options.userId);
      } else if (options.isAdmin && options.assignedTo && isUuid(options.assignedTo)) {
        where += ' AND assigned_to = @filterAssignedTo';
        req.input('filterAssignedTo', sql.UniqueIdentifier, options.assignedTo);
      }
      if (options.sourceId && isUuid(options.sourceId)) {
        where += ' AND source_id = @filterSourceId';
        req.input('filterSourceId', sql.UniqueIdentifier, options.sourceId);
      }
      if (options.status) {
        where += ' AND status = @filterStatus';
        req.input('filterStatus', sql.NVarChar, options.status);
      }
      if (options.priority) {
        where += ' AND priority = @filterPriority';
        req.input('filterPriority', sql.NVarChar, options.priority);
      }
      if (options.batchName) {
        if (options.batchName === 'General Direct Leads') {
          where += " AND (batch_name IS NULL OR batch_name = '' OR batch_name = @filterBatchName)";
        } else {
          where += ' AND batch_name = @filterBatchName';
        }
        req.input('filterBatchName', sql.NVarChar, options.batchName);
      }
      if (options.search) {
        where += ' AND (first_name LIKE @filterSearch OR last_name LIKE @filterSearch OR email LIKE @filterSearch OR phone LIKE @filterSearch OR company LIKE @filterSearch)';
        req.input('filterSearch', sql.NVarChar, `%${options.search}%`);
      }
      if (options.dateFrom) {
        where += ' AND created_at >= @dateFrom';
        req.input('dateFrom', sql.DateTime2, options.dateFrom);
      }
      if (options.dateTo) {
        where += ' AND created_at <= @dateTo';
        req.input('dateTo', sql.DateTime2, options.dateTo);
      }
      return where;
    };

    const request = pool.request();
    const where = bindFilters(request);
    const sReq = pool.request();
    bindFilters(sReq);

    const [result, byStatusRes] = await Promise.all([
      request.query<{
        total: number;
        new_count: number;
        active_count: number;
        not_connected_count: number;
        not_interested_count: number;
        converted_count: number;
        lost_count: number;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END), 0) as new_count,
          ISNULL(SUM(CASE WHEN status IN ('Assigned', 'Contacted', 'Interested', 'Follow-up', 'Trial', 'Qualified', 'Proposal', 'Negotiation') THEN 1 ELSE 0 END), 0) as active_count,
          ISNULL(SUM(CASE WHEN status = 'Not connected' THEN 1 ELSE 0 END), 0) as not_connected_count,
          ISNULL(SUM(CASE WHEN status = 'Not interested' THEN 1 ELSE 0 END), 0) as not_interested_count,
          ISNULL(SUM(CASE WHEN status IN ('Converted', 'Won') THEN 1 ELSE 0 END), 0) as converted_count,
          ISNULL(SUM(CASE WHEN status = 'Lost' THEN 1 ELSE 0 END), 0) as lost_count
        FROM leads WHERE ${where}
      `),
      sReq.query<{ status: string; count: number }>(`
        SELECT ISNULL(NULLIF(LTRIM(RTRIM(status)), ''), 'New') as status, COUNT(1) as count
        FROM leads WHERE ${where}
        GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(status)), ''), 'New')
        ORDER BY count DESC
      `),
    ]);

    const row = result.recordset[0];
    return {
      total: row?.total ?? 0,
      new: row?.new_count ?? 0,
      active: row?.active_count ?? 0,
      not_connected: row?.not_connected_count ?? 0,
      not_interested: row?.not_interested_count ?? 0,
      converted: row?.converted_count ?? 0,
      lost: row?.lost_count ?? 0,
      byStatus: byStatusRes.recordset || [],
    };
  }

  async getAllSources(): Promise<Array<{ id: string; name: string; is_active: boolean }>> {
    const pool = getPool();
    const result = await pool.request().query('SELECT * FROM lead_sources WHERE is_active = 1 ORDER BY name');
    return result.recordset;
  }

  async getLeadBatches(options: {
    assignedTo?: string;
    userId?: string;
    isAdmin?: boolean;
    sourceId?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<any[]> {
    const pool = getPool();
    const request = pool.request();
    const breakdownRequest = pool.request();
    const where: string[] = ['l.deleted_at IS NULL'];

    const addInput = (name: string, type: any, value: any) => {
      request.input(name, type, value);
      breakdownRequest.input(name, type, value);
    };

    if (!options.isAdmin && options.userId) {
      where.push('l.assigned_to = @user_id');
      addInput('user_id', sql.UniqueIdentifier, options.userId);
    } else if (options.assignedTo === 'unassigned') {
      where.push('l.assigned_to IS NULL');
    } else if (options.assignedTo && options.assignedTo !== 'all' && isUuid(options.assignedTo)) {
      where.push('l.assigned_to = @assigned_to');
      addInput('assigned_to', sql.UniqueIdentifier, options.assignedTo);
    }
    if (options.sourceId && options.sourceId !== 'all' && isUuid(options.sourceId)) {
      where.push('l.source_id = @source_id');
      addInput('source_id', sql.UniqueIdentifier, options.sourceId);
    }
    if (options.status && options.status !== 'all') {
      where.push('l.status = @status');
      addInput('status', sql.NVarChar, options.status);
    }
    if (options.dateFrom) {
      where.push('l.created_at >= @date_from');
      addInput('date_from', sql.DateTime2, parseDateFrom(options.dateFrom));
    }
    if (options.dateTo) {
      where.push('l.created_at <= @date_to');
      addInput('date_to', sql.DateTime2, parseDateTo(options.dateTo));
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const batchExpr = "COALESCE(NULLIF(LTRIM(RTRIM(l.batch_name)), ''), 'General Direct Leads')";

    const [result, breakdownRes] = await Promise.all([
      request.query(`
        SELECT 
          ${batchExpr} as batch_name,
          l.assigned_to,
          COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', u.last_name))), ''), 'Unassigned') as assigned_to_name,
          COUNT(l.id) as total_leads,
          SUM(CASE
            WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, 'New')))) NOT IN ('new', 'assigned')
              OR ISNULL(la_act.has_activity, 0) = 1
            THEN 1 ELSE 0
          END) as worked_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, 'New')))) = 'new' THEN 1 ELSE 0 END) as new_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) = 'assigned' THEN 1 ELSE 0 END) as assigned_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) = 'contacted' THEN 1 ELSE 0 END) as contacted_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) IN ('interested', 'qualified', 'proposal') THEN 1 ELSE 0 END) as interested_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) IN ('follow-up', 'follow up') THEN 1 ELSE 0 END) as followup_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) = 'not connected' THEN 1 ELSE 0 END) as not_connected_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) = 'not interested' THEN 1 ELSE 0 END) as not_interested_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) IN ('wrong/invalid number', 'wrong number', 'invalid number') THEN 1 ELSE 0 END) as wrong_number_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) IN ('converted', 'won') THEN 1 ELSE 0 END) as converted_count,
          SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, '')))) = 'lost' THEN 1 ELSE 0 END) as lost_count,
          MIN(l.created_at) as first_created_at,
          MAX(l.created_at) as last_created_at
        FROM leads l
        LEFT JOIN users u ON l.assigned_to = u.id
        OUTER APPLY (
          SELECT TOP 1 1 AS has_activity
          FROM lead_activities la
          WHERE la.lead_id = l.id AND la.activity_type IN ('NOTE', 'CALL')
        ) la_act
        ${whereClause}
        GROUP BY ${batchExpr}, l.assigned_to, u.first_name, u.last_name
        ORDER BY MAX(l.created_at) DESC
      `),
      breakdownRequest.query<{
        batch_name: string;
        assigned_to: string | null;
        status_name: string;
        cnt: number;
      }>(`
        SELECT
          ${batchExpr} as batch_name,
          l.assigned_to,
          ISNULL(NULLIF(LTRIM(RTRIM(l.status)), ''), 'New') as status_name,
          COUNT(l.id) as cnt
        FROM leads l
        ${whereClause}
        GROUP BY ${batchExpr}, l.assigned_to, ISNULL(NULLIF(LTRIM(RTRIM(l.status)), ''), 'New')
      `),
    ]);

    const statusMapByKey = new Map<string, Record<string, number>>();
    for (const row of breakdownRes.recordset || []) {
      const key = `${row.batch_name}::${row.assigned_to || 'unassigned'}`;
      const map = statusMapByKey.get(key) || {};
      map[row.status_name] = Number(row.cnt) || 0;
      statusMapByKey.set(key, map);
    }

    return (result.recordset || []).map((batch: any) => {
      const key = `${batch.batch_name}::${batch.assigned_to || 'unassigned'}`;
      return {
        ...batch,
        status_counts: statusMapByKey.get(key) || {},
      };
    });
  }

  async updateRemarks(leadId: string, notes: string, status?: string, userId?: string): Promise<any> {
    const cleanNotes = (notes || '').trim();
    if (!cleanNotes && !status) {
      return this.findById(leadId);
    }

    const pool = getPool();
    const request = pool.request().input('id', sql.UniqueIdentifier, leadId);
    const setClauses = ['updated_at = GETUTCDATE()'];

    if (cleanNotes) {
      request.input('notes', sql.NVarChar, cleanNotes);
      setClauses.push('notes = @notes');
    }
    if (status) {
      request.input('status', sql.NVarChar, status);
      setClauses.push('status = @status', 'pipeline_stage = @status');
    }

    await request.query(`UPDATE leads SET ${setClauses.join(', ')} WHERE id = @id`);

    if (userId && cleanNotes) {
      try {
        await this.addActivity({
          leadId,
          activityType: 'NOTE',
          description: cleanNotes,
          performedBy: userId,
        });
      } catch {}
    }

    return this.findById(leadId);
  }
}

export const leadRepository = new LeadRepository();

