import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getPaginationParams } from '../utils/pagination';
import { logger } from '../utils/logger';
import { z } from 'zod';

const router = Router();

const quoteItemSchema = z.object({
  description: z.string().min(1).max(300),
  quantity: z.number().positive(),
  unit_price: z.number().nonnegative(),
  discount_percent: z.number().min(0).max(100).optional().default(0),
});

const quotationSchema = z.object({
  opportunityId: z.string().uuid().optional().nullable().or(z.literal('')),
  customerId: z.string().uuid().optional().nullable().or(z.literal('')),
  items: z.array(quoteItemSchema).min(1, 'At least one quotation line item is required'),
  taxRate: z.number().min(0).max(100).optional().default(18),
  status: z.enum(['Draft', 'Sent', 'Approved', 'Accepted', 'Rejected', 'Expired']).optional().default('Draft'),
  validUntil: z.string().optional().nullable().or(z.literal('')),
  notes: z.string().max(4000).optional().nullable(),
});

const updateStatusSchema = z.object({
  status: z.enum(['Draft', 'Sent', 'Approved', 'Accepted', 'Rejected', 'Expired']),
});

function sanitizeUuid(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return trimmed.length > 10 ? trimmed : null;
}

function calculateQuoteTotals(items: z.infer<typeof quoteItemSchema>[], taxRate: number) {
  const subtotal = items.reduce((acc, item) => {
    const gross = item.quantity * item.unit_price;
    const net = gross * (1 - (item.discount_percent ?? 0) / 100);
    return acc + net;
  }, 0);
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const taxAmount = Math.round(roundedSubtotal * (taxRate / 100) * 100) / 100;
  const totalValue = Math.round((roundedSubtotal + taxAmount) * 100) / 100;
  return { subtotal: roundedSubtotal, taxAmount, totalValue };
}

function parseItems(raw: unknown) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function generateQuoteNumber(): Promise<string> {
  const pool = getPool();
  const year = new Date().getUTCFullYear();
  const prefix = `QT-${year}-`;
  const res = await pool.request()
    .input('prefix', sql.NVarChar, `${prefix}%`)
    .query<{ max_num: string | null }>(`
      SELECT MAX(quote_number) as max_num
      FROM quotations
      WHERE quote_number LIKE @prefix
    `);
  const last = res.recordset[0]?.max_num;
  let nextSeq = 1;
  if (last && last.startsWith(prefix)) {
    const numPart = parseInt(last.slice(prefix.length), 10);
    if (!Number.isNaN(numPart)) nextSeq = numPart + 1;
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

// List quotations
router.get('/', requirePermission('quotations', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const { page, limit } = getPaginationParams(req.query);
    const offset = (page - 1) * limit;
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const where: string[] = [];

    const bindFilters = (request: ReturnType<typeof pool.request>) => {
      if (!isAdmin) {
        request.input('user_id', sql.UniqueIdentifier, req.user!.userId);
      }
      if (req.query.status && req.query.status !== 'all') {
        request.input('status', sql.NVarChar, req.query.status as string);
      }
      if (req.query.customerId) {
        request.input('customer_id', sql.UniqueIdentifier, req.query.customerId as string);
      }
      if (req.query.opportunityId) {
        request.input('opportunity_id', sql.UniqueIdentifier, req.query.opportunityId as string);
      }
      if (req.query.search) {
        request.input('search', sql.NVarChar, `%${String(req.query.search).trim()}%`);
      }
      return request;
    };

    if (!isAdmin) {
      where.push('(q.created_by = @user_id OR o.assigned_to = @user_id OR c.assigned_to = @user_id)');
    }
    if (req.query.status && req.query.status !== 'all') {
      where.push('q.status = @status');
    }
    if (req.query.customerId) {
      where.push('q.customer_id = @customer_id');
    }
    if (req.query.opportunityId) {
      where.push('q.opportunity_id = @opportunity_id');
    }
    if (req.query.search) {
      where.push(`(
        q.quote_number LIKE @search
        OR c.first_name LIKE @search
        OR c.last_name LIKE @search
        OR c.company LIKE @search
        OR o.title LIKE @search
      )`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const baseJoins = `
      FROM quotations q
      LEFT JOIN customers c ON q.customer_id = c.id
      LEFT JOIN opportunities o ON q.opportunity_id = o.id
      LEFT JOIN users cu ON q.created_by = cu.id
    `;

    const countRes = await bindFilters(pool.request()).query<{ total: number }>(
      `SELECT COUNT(1) as total ${baseJoins} ${whereClause}`
    );

    const dataReq = bindFilters(pool.request());
    dataReq.input('limit', sql.Int, limit);
    dataReq.input('offset', sql.Int, offset);

    const dataRes = await dataReq.query(`
      SELECT q.*,
        LTRIM(RTRIM(CONCAT(c.first_name, ' ', ISNULL(c.last_name, '')))) as customer_name,
        c.company as customer_company,
        c.email as customer_email,
        c.phone as customer_phone,
        o.title as opportunity_title,
        LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))) as created_by_name
      ${baseJoins}
      ${whereClause}
      ORDER BY q.created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const rows = dataRes.recordset.map((row: any) => ({
      ...row,
      items: parseItems(row.items),
    }));

    const total = countRes.recordset[0]?.total ?? 0;
    sendPaginated(res, rows, { page, limit, total, totalPages: Math.ceil(total / limit) || 1 });
  } catch (err: any) {
    logger.error('Failed to list quotations', { error: err.message });
    sendError(res, 'Failed to fetch quotations', 500);
  }
});

// Get quotation by ID
router.get('/:id', requirePermission('quotations', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(req.params.id)) {
    sendError(res, 'Invalid quotation ID format', 400);
    return;
  }

  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const request = pool.request().input('id', sql.UniqueIdentifier, req.params.id);
    if (!isAdmin) request.input('user_id', sql.UniqueIdentifier, req.user.userId);

    const resData = await request.query(`
      SELECT q.*,
        LTRIM(RTRIM(CONCAT(c.first_name, ' ', ISNULL(c.last_name, '')))) as customer_name,
        c.company as customer_company,
        c.email as customer_email,
        c.phone as customer_phone,
        o.title as opportunity_title,
        LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))) as created_by_name
      FROM quotations q
      LEFT JOIN customers c ON q.customer_id = c.id
      LEFT JOIN opportunities o ON q.opportunity_id = o.id
      LEFT JOIN users cu ON q.created_by = cu.id
      WHERE q.id = @id
      ${!isAdmin ? 'AND (q.created_by = @user_id OR o.assigned_to = @user_id OR c.assigned_to = @user_id)' : ''}
    `);

    const row = resData.recordset[0];
    if (!row) {
      sendError(res, 'Quotation not found', 404);
      return;
    }

    sendSuccess(res, { ...row, items: parseItems(row.items) });
  } catch (err: any) {
    logger.error('Failed to fetch quotation details', { error: err.message, id: req.params.id });
    sendError(res, 'Failed to fetch quotation details', 500);
  }
});

// Create quotation
router.post('/', requirePermission('quotations', 'all', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = quotationSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const customerId = sanitizeUuid(parsed.data.customerId);
  const opportunityId = sanitizeUuid(parsed.data.opportunityId);
  if (!customerId && !opportunityId) {
    sendError(res, 'Either a Customer or an Opportunity must be linked to the quotation', 400);
    return;
  }

  try {
    const pool = getPool();
    const { subtotal, taxAmount, totalValue } = calculateQuoteTotals(parsed.data.items, parsed.data.taxRate);
    const quoteNumber = await generateQuoteNumber();
    const validUntil = parsed.data.validUntil ? new Date(parsed.data.validUntil) : null;
    if (validUntil && Number.isNaN(validUntil.getTime())) {
      sendError(res, 'Invalid validUntil date format', 400);
      return;
    }

    const result = await pool.request()
      .input('opportunity_id', sql.UniqueIdentifier, opportunityId)
      .input('customer_id', sql.UniqueIdentifier, customerId)
      .input('quote_number', sql.NVarChar, quoteNumber)
      .input('items', sql.NVarChar, JSON.stringify(parsed.data.items))
      .input('subtotal', sql.Decimal(18, 2), subtotal)
      .input('tax_amount', sql.Decimal(18, 2), taxAmount)
      .input('total_value', sql.Decimal(18, 2), totalValue)
      .input('status', sql.NVarChar, parsed.data.status || 'Draft')
      .input('valid_until', sql.Date, validUntil)
      .input('notes', sql.NVarChar, parsed.data.notes ?? null)
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .query<{ id: string; quote_number: string }>(`
        INSERT INTO quotations (
          opportunity_id, customer_id, quote_number, items,
          subtotal, tax_amount, total_value, status, valid_until, notes, created_by
        )
        OUTPUT INSERTED.id, INSERTED.quote_number
        VALUES (
          @opportunity_id, @customer_id, @quote_number, @items,
          @subtotal, @tax_amount, @total_value, @status, @valid_until, @notes, @created_by
        )
      `);

    sendSuccess(res, result.recordset[0], 'Quotation created successfully', 201);
  } catch (err: any) {
    logger.error('Failed to create quotation', { error: err.message });
    sendError(res, 'Failed to create quotation: ' + err.message, 500);
  }
});

// Update quotation
router.put('/:id', requirePermission('quotations', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = quotationSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const existingReq = pool.request().input('id', sql.UniqueIdentifier, req.params.id);
    if (!isAdmin) existingReq.input('user_id', sql.UniqueIdentifier, req.user.userId);

    const existing = await existingReq.query<{ id: string }>(
      `SELECT q.id FROM quotations q
       LEFT JOIN customers c ON q.customer_id = c.id
       LEFT JOIN opportunities o ON q.opportunity_id = o.id
       WHERE q.id = @id ${!isAdmin ? 'AND (q.created_by = @user_id OR o.assigned_to = @user_id OR c.assigned_to = @user_id)' : ''}`
    );
    if (!existing.recordset[0]) {
      sendError(res, 'Quotation not found', 404);
      return;
    }

    const setClauses = ['updated_at = GETUTCDATE()'];
    const request = pool.request().input('id', sql.UniqueIdentifier, req.params.id);

    if (parsed.data.customerId !== undefined) {
      setClauses.push('customer_id = @customer_id');
      request.input('customer_id', sql.UniqueIdentifier, sanitizeUuid(parsed.data.customerId));
    }
    if (parsed.data.opportunityId !== undefined) {
      setClauses.push('opportunity_id = @opportunity_id');
      request.input('opportunity_id', sql.UniqueIdentifier, sanitizeUuid(parsed.data.opportunityId));
    }
    if (parsed.data.items) {
      const { subtotal, taxAmount, totalValue } = calculateQuoteTotals(parsed.data.items, parsed.data.taxRate ?? 18);
      setClauses.push('items = @items', 'subtotal = @subtotal', 'tax_amount = @tax_amount', 'total_value = @total_value');
      request.input('items', sql.NVarChar, JSON.stringify(parsed.data.items));
      request.input('subtotal', sql.Decimal(18, 2), subtotal);
      request.input('tax_amount', sql.Decimal(18, 2), taxAmount);
      request.input('total_value', sql.Decimal(18, 2), totalValue);
    }
    if (parsed.data.status) {
      setClauses.push('status = @status');
      request.input('status', sql.NVarChar, parsed.data.status);
    }
    if (parsed.data.validUntil !== undefined) {
      const validUntil = parsed.data.validUntil ? new Date(parsed.data.validUntil) : null;
      if (validUntil && Number.isNaN(validUntil.getTime())) {
        sendError(res, 'Invalid validUntil date format', 400);
        return;
      }
      setClauses.push('valid_until = @valid_until');
      request.input('valid_until', sql.Date, validUntil);
    }
    if (parsed.data.notes !== undefined) {
      setClauses.push('notes = @notes');
      request.input('notes', sql.NVarChar, parsed.data.notes ?? null);
    }

    await request.query(`UPDATE quotations SET ${setClauses.join(', ')} WHERE id = @id`);
    sendSuccess(res, null, 'Quotation updated successfully');
  } catch (err: any) {
    logger.error('Failed to update quotation', { error: err.message, id: req.params.id });
    sendError(res, 'Failed to update quotation', 500);
  }
});

// Update quotation status (Approval / Workflow state transitions)
router.patch('/:id/status', requirePermission('quotations', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = updateStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Invalid status value', 400);
    return;
  }

  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const reqCheck = pool.request().input('id', sql.UniqueIdentifier, req.params.id);
    if (!isAdmin) reqCheck.input('user_id', sql.UniqueIdentifier, req.user.userId);

    const existing = await reqCheck.query<{ id: string }>(
      `SELECT q.id FROM quotations q
       LEFT JOIN customers c ON q.customer_id = c.id
       LEFT JOIN opportunities o ON q.opportunity_id = o.id
       WHERE q.id = @id ${!isAdmin ? 'AND (q.created_by = @user_id OR o.assigned_to = @user_id OR c.assigned_to = @user_id)' : ''}`
    );
    if (!existing.recordset[0]) {
      sendError(res, 'Quotation not found', 404);
      return;
    }

    await pool.request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('status', sql.NVarChar, parsed.data.status)
      .query('UPDATE quotations SET status = @status, updated_at = GETUTCDATE() WHERE id = @id');

    sendSuccess(res, { id: req.params.id, status: parsed.data.status }, `Quotation marked as ${parsed.data.status}`);
  } catch (err: any) {
    logger.error('Failed to update quotation status', { error: err.message, id: req.params.id });
    sendError(res, 'Failed to update quotation status', 500);
  }
});

// Delete quotation
router.delete('/:id', requirePermission('quotations', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const delReq = pool.request().input('id', sql.UniqueIdentifier, req.params.id);
    if (!isAdmin) delReq.input('user_id', sql.UniqueIdentifier, req.user.userId);

    const result = await delReq.query(`
      DELETE FROM quotations
      WHERE id = @id ${!isAdmin ? 'AND created_by = @user_id' : ''}
    `);

    if ((result.rowsAffected?.[0] ?? 0) === 0) {
      sendError(res, 'Quotation not found or not authorized to delete', 404);
      return;
    }

    sendSuccess(res, null, 'Quotation deleted');
  } catch (err: any) {
    logger.error('Failed to delete quotation', { error: err.message, id: req.params.id });
    sendError(res, 'Failed to delete quotation', 500);
  }
});

export default router;
