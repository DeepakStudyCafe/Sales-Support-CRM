import { Request, Response } from 'express';
import * as XLSX from 'xlsx';
import * as sql from 'mssql';
import { getPool } from '../config/database';
import { ensureDemoSchema } from '../config/demoSchema';
import { ensureFutureUpdatesSchema } from '../config/futureUpdatesSchema';
import { invalidateDemoCache } from '../utils/demoCache';
import { invalidateLeadAnalyticsCache } from '../utils/leadAnalyticsCache';
import { parseDemoDateTime } from '../utils/demoDate';
import { sendSuccess, sendError } from '../utils/response';
import { ivrService } from '../integrations/ivr.service';
import {
  CanonicalAgentEntry,
  canonicalizeAgentCandidate,
  normalizeAgentWhitespace,
} from '../utils/agentDirectory';
import logger from '../utils/logger';

const normalizeRowKey = (key: string): string =>
  key.trim().toLowerCase().replace(/[\s_-]+/g, '');

export const getImportField = (row: Record<string, any>, candidates: string[]): string => {
  if (!row || typeof row !== 'object') return '';

  // Direct key match first
  for (const key of candidates) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }

  // Fallback: trimmed, case-insensitive, space/underscore-insensitive match
  const normalizedCandidates = new Set(candidates.map(normalizeRowKey));
  for (const [rawKey, val] of Object.entries(row)) {
    if (val === undefined || val === null) continue;
    if (normalizedCandidates.has(normalizeRowKey(rawKey))) {
      const strVal = String(val).trim();
      if (strVal !== '') return strVal;
    }
  }

  return '';
};

export const normalizeExcelSheetRows = (rawRows: Record<string, any>[]): Record<string, any>[] =>
  rawRows.map((row) => {
    const cleaned: Record<string, any> = {};
    for (const [k, v] of Object.entries(row || {})) {
      const trimmedKey = k.trim();
      if (!(trimmedKey in cleaned) || (v !== undefined && v !== null && String(v).trim() !== '')) {
        cleaned[trimmedKey] = v;
      }
    }
    return cleaned;
  });

const resolveOrCreateLookupId = async (
  pool: sql.ConnectionPool,
  table: 'lead_sources' | 'ticket_categories',
  map: Map<string, string>,
  rawName: string,
  description: string
): Promise<string | null> => {
  const cleanName = rawName.trim().slice(0, 100);
  if (!cleanName) return null;

  const existingId = map.get(cleanName.toLowerCase());
  if (existingId) return existingId;

  const res = await pool.request()
    .input('name', sql.NVarChar, cleanName)
    .input('desc', sql.NVarChar, description)
    .query<{ id: string }>(`
      IF NOT EXISTS (SELECT 1 FROM ${table} WHERE LOWER(LTRIM(RTRIM(name))) = LOWER(LTRIM(RTRIM(@name))))
      BEGIN
        INSERT INTO ${table} (name, description, is_active)
        VALUES (@name, @desc, 1);
      END
      SELECT TOP 1 id FROM ${table} WHERE LOWER(LTRIM(RTRIM(name))) = LOWER(LTRIM(RTRIM(@name)));
    `);

  const createdId = res.recordset[0]?.id ?? null;
  if (createdId) {
    map.set(cleanName.toLowerCase(), createdId);
  }
  return createdId;
};

const extractClientIp = (req: Request): string =>
  ((req.headers?.['x-forwarded-for'] as string | undefined)?.split(',')[0] || req.ip || 'unknown').trim();

export const extractRemarksList = (row: Record<string, any>): string[] => {
  if (!row || typeof row !== 'object') return [];
  const remarks: string[] = [];
  for (const [rawKey, val] of Object.entries(row)) {
    if (rawKey.startsWith('_') || val === undefined || val === null) continue;
    const cleanKey = rawKey.trim().toLowerCase();
    if (/^remarks?(\s*[_\-#]?\s*\d*)?$/i.test(cleanKey)) {
      const text = String(val).trim();
      if (text) remarks.push(text);
    }
  }
  return remarks;
};

export class BulkController {
  /**
   * GET /api/v1/bulk/template/:module
   * Generates and downloads a clean, styled Excel template with instructions and sample row.
   */
  async downloadTemplate(req: Request, res: Response): Promise<void> {
    try {
      const { module } = req.params;
      const wb = XLSX.utils.book_new();

      let headers: string[] = [];
      let sampleData: any[] = [];
      let instructions: any[] = [];

      switch (module.toLowerCase()) {
        case 'leads':
          headers = [
            'Name',
            'Email',
            'Phone',
            'Company',
            'Source',
            'Status',
            'Priority',
            'City',
            'State',
            'Remarks 1',
            'Remarks 2',
            'Remarks 3',
            'Remarks 4',
            'Remarks 5',
          ];
          const suffix = `${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 90)}`;
          sampleData = [
            {
              'Name': 'Rohan Verma',
              'Email': `rohan.prospect${suffix}@example.in`,
              'Phone': `+9198765${suffix}1`,
              'Company': 'Apex Global Ltd',
              'Source': 'Website',
              'Status': 'New',
              'Priority': 'High',
              'City': 'Mumbai',
              'State': 'Maharashtra',
              'Remarks 1': 'Initial inquiry call completed',
              'Remarks 2': '',
              'Remarks 3': '',
              'Remarks 4': '',
              'Remarks 5': '',
            },
            {
              'Name': 'Pooja Rao',
              'Email': `pooja.prospect${suffix}@innovate.co.in`,
              'Phone': `+9198123${suffix}2`,
              'Company': 'Innovate Solutions',
              'Source': 'LinkedIn',
              'Status': 'Qualified',
              'Priority': 'Medium',
              'City': 'Bengaluru',
              'State': 'Karnataka',
              'Remarks 1': 'Demo scheduled for Friday',
              'Remarks 2': '',
              'Remarks 3': '',
              'Remarks 4': '',
              'Remarks 5': '',
            }
          ];
          instructions = [
            { Rule: 'Name', Requirement: 'Required, full name of the lead (max 100 characters)' },
            { Rule: 'Email', Requirement: 'Optional or valid email format' },
            { Rule: 'Phone', Requirement: 'Required, at least 10 digits with optional country code (+91)' },
            { Rule: 'Status Options', Requirement: 'New, Assigned, Contacted, Interested, Follow-up, Qualified, Converted, Lost' },
            { Rule: 'Priority Options', Requirement: 'Low, Medium, High' },
            { Rule: 'Remarks 1 - Remarks 5', Requirement: 'Optional; each filled Remarks column creates a separate timeline entry for that lead' }
          ];
          break;

        case 'customers':
          headers = ['First Name', 'Last Name', 'Email', 'Phone', 'Company', 'Address', 'City', 'State', 'Pincode', 'Notes'];
          const custSuffix = `${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 90)}`;
          sampleData = [
            {
              'First Name': 'Kunal',
              'Last Name': 'Kapoor',
              'Email': `kunal.customer${custSuffix}@example.com`,
              'Phone': `+9198200${custSuffix}`,
              'Company': 'Tata Motors Logistics',
              'Address': 'Bombay House, 24 Homi Mody Street',
              'City': 'Mumbai',
              'State': 'Maharashtra',
              'Pincode': '400001',
              'Notes': 'Tier 1 Customer Account'
            }
          ];
          instructions = [
            { Rule: 'Email', Requirement: 'Required, must be unique across customers' },
            { Rule: 'Company', Requirement: 'Optional but recommended' },
            { Rule: 'Phone', Requirement: 'Required, at least 10 digits' }
          ];
          break;

        case 'tickets':
          headers = ['Title', 'Description', 'Category', 'Priority', 'Status', 'Customer Email'];
          sampleData = [
            {
              'Title': 'IVR Call Recording Delay',
              'Description': 'Recordings take up to 10 minutes to populate in dashboard',
              'Category': 'Technical Issue',
              'Priority': 'High',
              'Status': 'Open',
              'Customer Email': 'procurement@reliance.com'
            }
          ];
          instructions = [
            { Rule: 'Title', Requirement: 'Required, max 200 characters' },
            { Rule: 'Priority', Requirement: 'Low, Medium, High, Critical' },
            { Rule: 'Status', Requirement: 'Open, In Progress, Waiting for Customer, Resolved, Closed' },
            { Rule: 'Category', Requirement: 'Technical Issue, Billing, Feature Request, Account & Access' }
          ];
          break;

        case 'demos': {
          const pool = getPool();
          let crmUsersList: Array<{ full_name: string; role_name: string }> = [];
          let crmSourcesList: string[] = [];
          try {
            const [uRes, sRes] = await Promise.all([
              pool.request().query<{ full_name: string; role_name: string }>(`
                SELECT LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))) as full_name, r.name as role_name
                FROM users u
                JOIN roles r ON u.role_id = r.id
                WHERE u.deleted_at IS NULL AND u.is_active = 1
                ORDER BY full_name ASC
              `),
              pool.request().query<{ name: string }>(
                "SELECT DISTINCT LTRIM(RTRIM(name)) as name FROM lead_sources WHERE is_active = 1 AND name IS NOT NULL ORDER BY name ASC"
              ),
            ]);
            crmUsersList = uRes.recordset || [];
            crmSourcesList = (sRes.recordset || []).map((r) => r.name).filter(Boolean);
          } catch {}

          const techNames = crmUsersList
            .filter((u) => String(u.role_name || '').toLowerCase() === 'support')
            .map((u) => u.full_name)
            .filter(Boolean);
          const salesAgentNames = crmUsersList
            .filter((u) => ['sales', 'support', 'admin'].includes(String(u.role_name || '').toLowerCase()))
            .map((u) => u.full_name)
            .filter(Boolean);

          const sampleTech = techNames[0] || 'Technical Executive';
          const sampleSales = salesAgentNames[0] || 'Sales Executive';
          const sampleSource1 = crmSourcesList[0] || 'Masterclass';
          const sampleSource2 = crmSourcesList[1] || sampleSource1;

          headers = [
            'Demo Date & Time',
            'Client Name',
            'Client Contact',
            'Technical Person',
            'Status',
            'Payment received',
            'Sales Agent Name',
            'Source',
          ];
          sampleData = [
            {
              'Demo Date & Time': '10 Dec (4:30 - 5:30 pm)',
              'Client Name': 'SANTOSH ADHALE',
              'Client Contact': '9822742328',
              'Technical Person': sampleTech,
              'Status': 'Payment done',
              'Payment received': 11799,
              'Sales Agent Name': sampleSales,
              'Source': sampleSource1,
            },
            {
              'Demo Date & Time': '7 Dec (12:00-1:00 pm)',
              'Client Name': 'Vikram Garg',
              'Client Contact': '9899945826',
              'Technical Person': sampleTech,
              'Status': 'Demo Done',
              'Payment received': '',
              'Sales Agent Name': sampleSales,
              'Source': sampleSource2,
            },
          ];
          instructions = [
            { Rule: 'Demo Date & Time', Requirement: 'Required, e.g. 10 Dec (4:30 - 5:30 pm), 9 Dec, or dd/mm/yy' },
            { Rule: 'Client Name', Requirement: 'Required, full name of the client' },
            { Rule: 'Client Contact', Requirement: 'Required, client phone number' },
            {
              Rule: 'Technical Person',
              Requirement: techNames.length > 0
                ? `Optional. Keep exact CRM Support name: ${techNames.join(', ')}`
                : 'Optional, exact CRM Support user name',
            },
            {
              Rule: 'Status',
              Requirement: 'Payment done, Demo Done, Half Demo, Token Amount, Scheduled, Rescheduled, Pending, No Show, Subscription Declined, Cancelled',
            },
            { Rule: 'Payment received', Requirement: 'Optional numeric amount (leave blank if unpaid)' },
            {
              Rule: 'Sales Agent Name',
              Requirement: salesAgentNames.length > 0
                ? `Required. Keep exact CRM user name: ${salesAgentNames.join(', ')}`
                : 'Required, exact CRM Sales Agent user name',
            },
            {
              Rule: 'Source',
              Requirement: crmSourcesList.length > 0
                ? `Required. Use CRM source: ${crmSourcesList.join(', ')}`
                : 'Required, e.g. Masterclass, NIRC, Ultimate Member',
            },
          ];
          break;
        }

        case 'future-updates':
          headers = [
            'S No.',
            'Tools to be added',
            'Status',
            'Website',
            'Assigned to',
            'Priority',
          ];
          sampleData = [
            {
              'S No.': 1,
              'Tools to be added': 'GSTR 2A downloader',
              'Status': 'Done By Anas',
              'Website': 'automationcafe tool',
              'Assigned to': 'Anas',
              'Priority': 'High',
            },
            {
              'S No.': 2,
              'Tools to be added': 'Payment Transaction Log lagege',
              'Status': 'Pending',
              'Website': 'automationcafe dashboard',
              'Assigned to': 'Rohit',
              'Priority': 'Medium',
            },
          ];
          instructions = [
            { Rule: 'S No.', Requirement: 'Optional serial number (auto-assigned sequentially if left blank)' },
            { Rule: 'Tools to be added', Requirement: 'Required description of tool, feature, or issue update' },
            { Rule: 'Status', Requirement: 'Optional status, e.g. Pending, In Progress, Done, Done By Anas (defaults to Pending)' },
            { Rule: 'Website', Requirement: 'Optional target website/portal, e.g. automationcafe tool, automationcafe dashboard' },
            { Rule: 'Assigned to', Requirement: 'Optional developer/team member, e.g. Anas, Rohit, sagar/Rahul' },
            { Rule: 'Priority', Requirement: 'Optional priority, e.g. High, Medium, Low, Urgent' },
          ];
          break;

        default:
          sendError(res, `Template not supported for module: ${module}`, 400);
          return;
      }

      // Add Data Sheet
      const wsData = XLSX.utils.json_to_sheet(sampleData, { header: headers });
      XLSX.utils.book_append_sheet(wb, wsData, 'Data');

      // Add Instructions Sheet
      const wsInstructions = XLSX.utils.json_to_sheet(instructions);
      XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instructions');

      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${module}_import_template.xlsx"`);
      res.send(buf);
    } catch (err: any) {
      logger.error('Error generating Excel template', { error: err.message });
      sendError(res, 'Failed to generate template: ' + err.message, 500);
    }
  }

  /**
   * POST /api/v1/bulk/import/:module
   * Imports rows from uploaded .xlsx buffer or parsed JSON array.
   * Performs validation, duplicate checks, transaction insert, and returns detailed results.
   */
  async importData(req: Request, res: Response): Promise<void> {
    try {
      const { module } = req.params;
      let rows: any[] = [];

      // Check if file was uploaded via multer or sent in body
      if (req.file) {
        const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
        const sheetName = wb.SheetNames.find((s) => s.trim().toLowerCase() === 'data') || wb.SheetNames[0];
        rows = normalizeExcelSheetRows(
          XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[sheetName], { defval: '' })
        );
      } else if (req.body && Array.isArray(req.body.records)) {
        rows = normalizeExcelSheetRows(req.body.records);
      } else {
        sendError(res, 'No Excel file or records array provided', 400);
        return;
      }

      if (!rows || rows.length === 0) {
        sendError(res, 'The uploaded file/data contains no rows', 400);
        return;
      }

      const pool = await getPool();
      const currentUserId = req.user?.userId || req.user?.id || null;
      const targetAssignedTo = (req.body?.assignedTo && req.body?.assignedTo !== 'unassigned') ? req.body.assignedTo : null;
      const batchName = (req.body?.batchName || '').toString().trim() || null;
      const errors: Array<{ row: number; field: string; message: string }> = [];
      let importedCount = 0;

      if (module.toLowerCase() === 'leads') {
        // Pre-fetch lead sources & active users for exact name/email lookup
        const srcRes = await pool.request().query('SELECT id, name FROM lead_sources');
        const srcMap = new Map(
          srcRes.recordset
            .filter((r: any) => r.name)
            .map((r: any) => [String(r.name).trim().toLowerCase(), r.id])
        );

        const usersRes = await pool.request().query(
          "SELECT id, email, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) AS full_name FROM users WHERE is_active = 1"
        );
        const userMap = new Map<string, string>();
        for (const u of usersRes.recordset as any[]) {
          if (u.email) userMap.set(String(u.email).trim().toLowerCase(), u.id);
          if (u.full_name) userMap.set(String(u.full_name).trim().toLowerCase(), u.id);
        }

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowNum = Number(r._rowNumber) || (i + 2);

          const explicitFullName = getImportField(r, ['Name', 'Full Name', 'Lead Name', 'name', 'full_name', 'fullName']);
          const legacyFirstName = getImportField(r, ['First Name', 'firstName', 'first_name']);
          const legacyLastName = getImportField(r, ['Last Name', 'lastName', 'last_name']);
          const fullName = explicitFullName || [legacyFirstName, legacyLastName].filter(Boolean).join(' ').trim();
          const email = getImportField(r, ['Email', 'email', 'Email Address']);
          const phone = getImportField(r, ['Phone', 'phone', 'Mobile', 'Phone Number', 'Mobile Number']);
          const company = getImportField(r, ['Company', 'company', 'Company Name', 'Organization']);
          const sourceName = getImportField(r, ['Source', 'Lead Source', 'source', 'source_name']);
          const status = getImportField(r, ['Status', 'Lead Status', 'status']) || 'New';
          const priority = getImportField(r, ['Priority', 'priority', 'Priority Level']) || 'Medium';
          const city = getImportField(r, ['City', 'city']);
          const state = getImportField(r, ['State', 'state']);
          const rawNotes = getImportField(r, ['Notes', 'notes', 'Description']);
          const remarksList = extractRemarksList(r);
          const combinedNotes = [rawNotes, ...remarksList].filter(Boolean).join('\n');
          const rowBatch = getImportField(r, ['Batch Name', 'Batch', 'batch_name', 'batchName']);
          const leadBatch = batchName || rowBatch || null;
          const rowAssignee = getImportField(r, ['Assigned To', 'Assigned Executive', 'Assigned Agent', 'assignedTo', 'assigned_to']);
          const rowAssigneeId = rowAssignee ? userMap.get(rowAssignee.toLowerCase()) || null : null;
          const leadAssignedTo = targetAssignedTo || rowAssigneeId || currentUserId;

          if (!fullName) {
            errors.push({ row: rowNum, field: 'Name', message: 'Name is required' });
            continue;
          }
          if (!phone || phone.length < 8) {
            errors.push({ row: rowNum, field: 'Phone', message: 'Valid phone number is required (min 8 digits)' });
            continue;
          }

          // Preserve exact Source value entered in Excel by creating missing lead_sources automatically; leave null if blank
          const sourceId = sourceName
            ? await resolveOrCreateLookupId(
                pool,
                'lead_sources',
                srcMap,
                sourceName,
                'Auto-created from bulk Excel import'
              )
            : null;

          try {
            const leadInsertRes = await pool.request()
              .input('fn', sql.NVarChar, fullName)
              .input('ln', sql.NVarChar, null)
              .input('email', sql.NVarChar, email || null)
              .input('phone', sql.NVarChar, phone)
              .input('comp', sql.NVarChar, company || null)
              .input('src', sql.UniqueIdentifier, sourceId)
              .input('status', sql.NVarChar, status)
              .input('pri', sql.NVarChar, priority)
              .input('stage', sql.NVarChar, status)
              .input('assigned', sql.UniqueIdentifier, leadAssignedTo)
              .input('batch_name', sql.NVarChar, leadBatch)
              .input('city', sql.NVarChar, city || null)
              .input('state', sql.NVarChar, state || null)
              .input('notes', sql.NVarChar, combinedNotes || null)
              .input('created_by', sql.UniqueIdentifier, currentUserId)
              .query(`
                INSERT INTO leads (id, first_name, last_name, email, phone, company, source_id, status, priority, pipeline_stage, assigned_to, batch_name, city, state, notes, created_by, created_at, updated_at)
                OUTPUT INSERTED.id
                VALUES (NEWID(), @fn, @ln, @email, @phone, @comp, @src, @status, @pri, @stage, @assigned, @batch_name, @city, @state, @notes, @created_by, GETUTCDATE(), GETUTCDATE())
              `);

            const insertedLeadId = leadInsertRes.recordset[0]?.id;
            if (insertedLeadId && leadAssignedTo) {
              try {
                await pool.request()
                  .input('lead_id', sql.UniqueIdentifier, insertedLeadId)
                  .input('assigned_to', sql.UniqueIdentifier, leadAssignedTo)
                  .input('assigned_by', sql.UniqueIdentifier, currentUserId)
                  .input('reason', sql.NVarChar, leadBatch ? `Bulk Upload List: ${leadBatch}` : 'Bulk Excel Import')
                  .query(`
                    INSERT INTO lead_assignments (id, lead_id, assigned_to, assigned_by, reason, created_at)
                    VALUES (NEWID(), @lead_id, @assigned_to, @assigned_by, @reason, GETUTCDATE())
                  `);
              } catch {}
            }

            if (insertedLeadId && remarksList.length > 0 && currentUserId) {
              for (let rIdx = 0; rIdx < remarksList.length; rIdx++) {
                try {
                  await pool.request()
                    .input('lead_id', sql.UniqueIdentifier, insertedLeadId)
                    .input('activity_type', sql.NVarChar, 'NOTE')
                    .input('description', sql.NVarChar, remarksList[rIdx])
                    .input('performed_by', sql.UniqueIdentifier, currentUserId)
                    .input('metadata', sql.NVarChar, JSON.stringify({ source: 'bulk_excel_import', remarkIndex: rIdx + 1 }))
                    .query(`
                      INSERT INTO lead_activities (lead_id, activity_type, description, performed_by, metadata)
                      VALUES (@lead_id, @activity_type, @description, @performed_by, @metadata)
                    `);
                } catch {}
              }
            }
            importedCount++;
          } catch (insertErr: any) {
            errors.push({ row: rowNum, field: 'Database', message: insertErr.message });
          }
        }
        await invalidateLeadAnalyticsCache();
      } else if (module.toLowerCase() === 'customers') {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowNum = Number(r._rowNumber) || (i + 2);

          const firstName = (r['First Name'] || r.firstName || r.first_name || '').toString().trim();
          const lastName = (r['Last Name'] || r.lastName || r.last_name || '').toString().trim();
          const email = (r['Email'] || r.email || '').toString().trim();
          const phone = (r['Phone'] || r.phone || '').toString().trim();
          const company = (r['Company'] || r.company || '').toString().trim();
          const address = (r['Address'] || r.address || '').toString().trim();
          const city = (r['City'] || r.city || '').toString().trim();
          const state = (r['State'] || r.state || '').toString().trim();
          const pincode = (r['Pincode'] || r.pincode || '').toString().trim();
          const notes = (r['Notes'] || r.notes || '').toString().trim();

          if (!email) {
            errors.push({ row: rowNum, field: 'Email', message: 'Email is required for customer accounts' });
            continue;
          }
          if (!phone) {
            errors.push({ row: rowNum, field: 'Phone', message: 'Phone number is required' });
            continue;
          }

          const dupCheck = await pool.request()
            .input('email', sql.NVarChar, email)
            .query('SELECT TOP 1 id FROM customers WHERE email = @email');
          if (dupCheck.recordset.length > 0) {
            errors.push({ row: rowNum, field: 'Email', message: `Customer with email '${email}' already exists` });
            continue;
          }

          try {
            await pool.request()
              .input('fn', sql.NVarChar, firstName)
              .input('ln', sql.NVarChar, lastName)
              .input('email', sql.NVarChar, email)
              .input('phone', sql.NVarChar, phone)
              .input('comp', sql.NVarChar, company || null)
              .input('addr', sql.NVarChar, address || null)
              .input('city', sql.NVarChar, city || null)
              .input('state', sql.NVarChar, state || null)
              .input('pin', sql.NVarChar, pincode || null)
              .input('assigned', sql.UniqueIdentifier, currentUserId)
              .input('notes', sql.NVarChar, notes || null)
              .query(`
                INSERT INTO customers (id, first_name, last_name, email, phone, company, address, city, state, pincode, assigned_to, notes, is_active, created_at, updated_at)
                VALUES (NEWID(), @fn, @ln, @email, @phone, @comp, @addr, @city, @state, @pin, @assigned, @notes, 1, GETUTCDATE(), GETUTCDATE())
              `);
            importedCount++;
          } catch (insertErr: any) {
            errors.push({ row: rowNum, field: 'Database', message: insertErr.message });
          }
        }
      } else if (module.toLowerCase() === 'tickets') {
        // Pre-fetch categories
        const catRes = await pool.request().query('SELECT id, name FROM ticket_categories');
        const catMap = new Map(
          catRes.recordset
            .filter((r: any) => r.name)
            .map((r: any) => [String(r.name).trim().toLowerCase(), r.id])
        );

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowNum = Number(r._rowNumber) || (i + 2);

          const title = getImportField(r, ['Title', 'title']);
          const description = getImportField(r, ['Description', 'description']);
          const category = getImportField(r, ['Category', 'category']);
          const priority = getImportField(r, ['Priority', 'priority']) || 'Medium';
          const status = getImportField(r, ['Status', 'status']) || 'Open';
          const customerEmail = getImportField(r, ['Customer Email', 'customerEmail', 'customer_email']);

          if (!title) {
            errors.push({ row: rowNum, field: 'Title', message: 'Ticket title is required' });
            continue;
          }

          let customerId = null;
          if (customerEmail) {
            const custRes = await pool.request()
              .input('email', sql.NVarChar, customerEmail)
              .query('SELECT TOP 1 id FROM customers WHERE email = @email');
            customerId = custRes.recordset[0]?.id || null;
          }

          const categoryId = category
            ? await resolveOrCreateLookupId(
                pool,
                'ticket_categories',
                catMap,
                category,
                'Auto-created from bulk Excel import'
              )
            : null;
          const ticketNumber = `TICK-${Math.floor(1000 + Math.random() * 9000)}`;

          try {
            await pool.request()
              .input('num', sql.NVarChar, ticketNumber)
              .input('title', sql.NVarChar, title)
              .input('desc', sql.NVarChar, description || null)
              .input('cat', sql.UniqueIdentifier, categoryId)
              .input('pri', sql.NVarChar, priority)
              .input('status', sql.NVarChar, status)
              .input('assigned', sql.UniqueIdentifier, currentUserId)
              .input('cust', sql.UniqueIdentifier, customerId)
              .query(`
                INSERT INTO tickets (id, ticket_number, title, description, category_id, priority, status, assigned_to, customer_id, created_by, created_at, updated_at)
                VALUES (NEWID(), @num, @title, @desc, @cat, @pri, @status, @assigned, @cust, @assigned, GETUTCDATE(), GETUTCDATE())
              `);
            importedCount++;
          } catch (insertErr: any) {
            errors.push({ row: rowNum, field: 'Database', message: insertErr.message });
          }
        }
      } else if (module.toLowerCase() === 'demos') {
        await ensureDemoSchema();
        const liveAgents = await ivrService.getAgents().catch(() => [] as any[]);
        const demoIvrDir: CanonicalAgentEntry[] = [];
        if (liveAgents.length > 0) {
          for (const pa of liveAgents) {
            const name = normalizeAgentWhitespace(pa.name);
            if (!name) continue;
            demoIvrDir.push({
              name,
              ext: String(pa.ext_no ?? '').trim() || undefined,
              phone: String(pa.phone ?? '').trim() || undefined,
            });
          }
        } else {
          const provRes = await pool.request().query<{ name: string | null; ext_no: string | null; phone: string | null }>(`
            IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
              SELECT name, ext_no, phone FROM ivr_provider_agents
            ELSE
              SELECT TOP 0 CAST(NULL AS NVARCHAR(100)) AS name, CAST(NULL AS NVARCHAR(50)) AS ext_no, CAST(NULL AS NVARCHAR(50)) AS phone
          `).catch(() => ({ recordset: [] as any[] }));
          for (const pr of provRes.recordset || []) {
            const name = normalizeAgentWhitespace(pr.name);
            if (name) {
              demoIvrDir.push({ name, ext: pr.ext_no || undefined, phone: pr.phone || undefined });
            }
          }
        }
        const canonicalizeDemoPerson = (rawVal?: string): string | null => {
          const clean = normalizeAgentWhitespace(rawVal);
          if (!clean) return null;
          const matched = canonicalizeAgentCandidate({ name: clean }, demoIvrDir);
          return matched ? matched.name : clean;
        };

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowNum = Number(r._rowNumber) || (i + 2);

          const rawDateVal = r['Demo Date & Time'] ?? r['demo_date_text'] ?? r['Date'] ?? r['Demo Date'] ?? getImportField(r, ['Demo Date & Time', 'Demo Date', 'Date', 'Date & Time', 'demo_date_text']);
          const clientName = getImportField(r, ['Client Name', 'Client', 'Name', 'client_name']);
          const clientContact = getImportField(r, ['Client Contact', 'Contact', 'Phone', 'Mobile', 'client_contact']);
          const technicalPerson = canonicalizeDemoPerson(getImportField(r, ['Technical Person', 'Technical', 'Tech Person', 'technical_person']));
          const status = getImportField(r, ['Status', 'Demo Status', 'status']) || 'Demo Done';
          const rawPayment = getImportField(r, ['Payment received', 'Payment Received', 'Payment', 'Amount', 'payment_received']);
          const agentName = canonicalizeDemoPerson(getImportField(r, ['Sales Agent Name', 'Agent Name', 'Agent', 'agent_name']));
          const source = getImportField(r, ['Source', 'Lead Source', 'source']);

          if (!clientName) {
            errors.push({ row: rowNum, field: 'Client Name', message: 'Client Name is required' });
            continue;
          }
          if (!clientContact) {
            errors.push({ row: rowNum, field: 'Client Contact', message: 'Client Contact is required' });
            continue;
          }

          const parsedDt = parseDemoDateTime(rawDateVal);
          if (!parsedDt.demoDateText) {
            errors.push({ row: rowNum, field: 'Demo Date & Time', message: 'Demo Date & Time is required' });
            continue;
          }
          if (!agentName) {
            errors.push({ row: rowNum, field: 'Sales Agent Name', message: 'Sales Agent Name is required' });
            continue;
          }
          if (!source) {
            errors.push({ row: rowNum, field: 'Source', message: 'Source is required' });
            continue;
          }

          let paymentVal: number | null = null;
          if (rawPayment) {
            const num = Number(rawPayment.replace(/[₹,\s]/g, ''));
            if (!Number.isNaN(num) && Number.isFinite(num) && num >= 0) {
              paymentVal = Math.round(num * 100) / 100;
            }
          }

          try {
            await pool.request()
              .input('demo_date_text', sql.NVarChar, parsedDt.demoDateText)
              .input('demo_date', sql.Date, parsedDt.demoDate)
              .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot)
              .input('client_name', sql.NVarChar, clientName)
              .input('client_contact', sql.NVarChar, clientContact)
              .input('technical_person', sql.NVarChar, technicalPerson || null)
              .input('status', sql.NVarChar, status)
              .input('payment_received', sql.Decimal(14, 2), paymentVal)
              .input('agent_name', sql.NVarChar, agentName || null)
              .input('source', sql.NVarChar, source || null)
              .input('created_by', sql.UniqueIdentifier, currentUserId)
              .query(`
                INSERT INTO demos (
                  demo_date_text, demo_date, demo_time_slot, client_name, client_contact,
                  technical_person, status, payment_received, agent_name, source, created_by
                )
                VALUES (
                  @demo_date_text, @demo_date, @demo_time_slot, @client_name, @client_contact,
                  @technical_person, @status, @payment_received, @agent_name, @source, @created_by
                )
              `);
            importedCount++;
          } catch (insertErr: any) {
            errors.push({ row: rowNum, field: 'Database', message: insertErr.message });
          }
        }
        await invalidateDemoCache();
      } else if (module.toLowerCase() === 'future-updates') {
        await ensureFutureUpdatesSchema();
        const maxRes = await pool.request().query<{ next_sno: number }>(
          'SELECT ISNULL(MAX(serial_no), 0) as next_sno FROM future_updates WHERE deleted_at IS NULL'
        );
        let runningSerial = maxRes.recordset[0]?.next_sno ?? 0;

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowNum = Number(r._rowNumber) || (i + 2);

          const rawSno = getImportField(r, ['S No.', 'S No', 'SNo', 'Sr No', 'Serial No', 'serial_no']);
          const toolName = getImportField(r, ['Tools to be added', 'Tool', 'Feature', 'Update', 'Description', 'tool_name']);
          const status = getImportField(r, ['Status', 'status']) || 'Pending';
          const website = getImportField(r, ['Website', 'website', 'Portal', 'Platform']);
          const assignedToName = getImportField(r, ['Assigned to', 'Assigned To', 'Assignee', 'Developer', 'assigned_to_name']);
          const priority = getImportField(r, ['Priority', 'priority']);

          if (!toolName) {
            errors.push({ row: rowNum, field: 'Tools to be added', message: 'Tools to be added is required' });
            continue;
          }

          let serialNo: number;
          const parsedSno = rawSno ? Math.floor(Number(rawSno)) : NaN;
          if (Number.isFinite(parsedSno) && parsedSno > 0) {
            serialNo = parsedSno;
            if (serialNo > runningSerial) runningSerial = serialNo;
          } else {
            runningSerial += 1;
            serialNo = runningSerial;
          }

          try {
            await pool.request()
              .input('serial_no', sql.Int, serialNo)
              .input('tool_name', sql.NVarChar, toolName)
              .input('status', sql.NVarChar, status)
              .input('website', sql.NVarChar, website || null)
              .input('assigned_to_name', sql.NVarChar, assignedToName || null)
              .input('priority', sql.NVarChar, priority || null)
              .input('created_by', sql.UniqueIdentifier, currentUserId)
              .query(`
                INSERT INTO future_updates (
                  serial_no, tool_name, status, website, assigned_to_name, priority, created_by
                )
                VALUES (
                  @serial_no, @tool_name, @status, @website, @assigned_to_name, @priority, @created_by
                )
              `);
            importedCount++;
          } catch (insertErr: any) {
            errors.push({ row: rowNum, field: 'Database', message: insertErr.message });
          }
        }
      } else {
        sendError(res, `Bulk import not supported for module: ${module}`, 400);
        return;
      }

      // Log to audit trail
      if (currentUserId) {
        const clientIp = extractClientIp(req);
        await pool.request()
          .input('user', sql.UniqueIdentifier, currentUserId)
          .input('action', sql.NVarChar, `${module}.bulk_import`)
          .input('entity', sql.NVarChar, module)
          .input('val', sql.NVarChar, JSON.stringify({ total: rows.length, imported: importedCount, failed: errors.length }))
          .input('ip', sql.NVarChar, clientIp)
          .query(`
            INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, new_values, ip_address, created_at)
            VALUES (NEWID(), @user, @action, @entity, 'bulk', @val, @ip, GETUTCDATE())
          `);
      }

      sendSuccess(res, {
        total: rows.length,
        imported: importedCount,
        failed: errors.length,
        errors,
      }, `Successfully imported ${importedCount} of ${rows.length} records.`);
    } catch (err: any) {
      logger.error('Bulk import error', { error: err.message });
      sendError(res, 'Bulk import failed: ' + err.message, 500);
    }
  }

  /**
   * POST /api/v1/bulk/export/:module
   * Generates and returns an Excel file of selected records or filtered dataset.
   */
  async exportData(req: Request, res: Response): Promise<void> {
    try {
      const { module } = req.params;
      const { ids, search, status, priority } = req.body || {};
      const pool = await getPool();

      let query = '';
      const request = pool.request();

      switch (module.toLowerCase()) {
        case 'leads':
          query = `
            SELECT 
              l.id,
              l.first_name AS [First Name],
              l.last_name AS [Last Name],
              l.email AS [Email],
              l.phone AS [Phone],
              l.company AS [Company],
              ls.name AS [Source],
              l.status AS [Status],
              l.priority AS [Priority],
              l.pipeline_stage AS [Stage],
              CONCAT(u.first_name, ' ', u.last_name) AS [Assigned To],
              l.city AS [City],
              l.state AS [State],
              l.notes AS [Notes],
              CONVERT(VARCHAR(19), l.created_at, 120) AS [Created At]
            FROM leads l
            LEFT JOIN lead_sources ls ON l.source_id = ls.id
            LEFT JOIN users u ON l.assigned_to = u.id
            WHERE l.deleted_at IS NULL
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND l.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          if (status) {
            query += ` AND l.status = @status`;
            request.input('status', sql.NVarChar, status);
          }
          if (priority) {
            query += ` AND l.priority = @priority`;
            request.input('priority', sql.NVarChar, priority);
          }
          query += ` ORDER BY l.created_at DESC`;
          break;

        case 'customers':
          query = `
            SELECT 
              c.id,
              c.first_name AS [First Name],
              c.last_name AS [Last Name],
              c.email AS [Email],
              c.phone AS [Phone],
              c.company AS [Company],
              c.address AS [Address],
              c.city AS [City],
              c.state AS [State],
              c.pincode AS [Pincode],
              CONCAT(u.first_name, ' ', u.last_name) AS [Account Manager],
              c.notes AS [Notes],
              CONVERT(VARCHAR(19), c.created_at, 120) AS [Created At]
            FROM customers c
            LEFT JOIN users u ON c.assigned_to = u.id
            WHERE c.is_active = 1
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND c.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          query += ` ORDER BY c.created_at DESC`;
          break;

        case 'tickets':
          query = `
            SELECT 
              t.ticket_number AS [Ticket Number],
              t.title AS [Title],
              tc.name AS [Category],
              t.priority AS [Priority],
              t.status AS [Status],
              cust.company AS [Customer],
              cust.email AS [Customer Email],
              CONCAT(u.first_name, ' ', u.last_name) AS [Assigned Agent],
              tm.name AS [Support Team],
              CONVERT(VARCHAR(19), t.created_at, 120) AS [Created At],
              CONVERT(VARCHAR(19), t.resolved_at, 120) AS [Resolved At]
            FROM tickets t
            LEFT JOIN ticket_categories tc ON t.category_id = tc.id
            LEFT JOIN customers cust ON t.customer_id = cust.id
            LEFT JOIN users u ON t.assigned_to = u.id
            LEFT JOIN teams tm ON t.team_id = tm.id
            WHERE 1=1
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND t.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          query += ` ORDER BY t.created_at DESC`;
          break;

        case 'opportunities':
          query = `
            SELECT 
              o.title AS [Deal Title],
              c.company AS [Customer / Account],
              o.value AS [Value (INR)],
              o.stage AS [Stage],
              CONVERT(VARCHAR(10), o.expected_close_date, 120) AS [Expected Close Date],
              CONCAT(u.first_name, ' ', u.last_name) AS [Assigned Sales Agent],
              o.description AS [Description]
            FROM opportunities o
            LEFT JOIN customers c ON o.customer_id = c.id
            LEFT JOIN users u ON o.assigned_to = u.id
            WHERE 1=1
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND o.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          query += ` ORDER BY o.created_at DESC`;
          break;

        case 'calls':
          query = `
            SELECT 
              c.ivr_call_id AS [Call ID],
              c.direction AS [Direction],
              c.caller_number AS [Caller Number],
              c.customer_number AS [Customer Number],
              c.status AS [Call Status],
              c.duration AS [Duration (s)],
              c.outcome AS [Outcome],
              CONCAT(u.first_name, ' ', u.last_name) AS [Agent],
              c.notes AS [Notes],
              CONVERT(VARCHAR(19), c.initiated_at, 120) AS [Initiated At]
            FROM calls c
            LEFT JOIN users u ON c.assigned_to = u.id
            WHERE 1=1
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND c.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          query += ` ORDER BY c.created_at DESC`;
          break;

        case 'follow-ups':
        case 'tasks':
          query = `
            SELECT 
              f.title AS [Task / Reminder],
              f.type AS [Type],
              f.priority AS [Priority],
              f.status AS [Status],
              CONVERT(VARCHAR(19), f.scheduled_at, 120) AS [Scheduled Due At],
              CONCAT(u.first_name, ' ', u.last_name) AS [Assigned To],
              f.description AS [Description]
            FROM follow_ups f
            LEFT JOIN users u ON f.assigned_to = u.id
            WHERE 1=1
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND f.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          query += ` ORDER BY f.scheduled_at ASC`;
          break;

        case 'demos':
          await ensureDemoSchema();
          query = `
            SELECT
              d.demo_date_text AS [Demo Date & Time],
              d.client_name AS [Client Name],
              d.client_contact AS [Client Contact],
              ISNULL(d.technical_person, '') AS [Technical Person],
              d.status AS [Status],
              d.payment_received AS [Payment received],
              ISNULL(d.agent_name, '') AS [Sales Agent Name],
              ISNULL(d.source, '') AS [Source]
            FROM demos d
            WHERE d.deleted_at IS NULL
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND d.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          if (status && status !== 'all') {
            query += ` AND LOWER(LTRIM(RTRIM(d.status))) = LOWER(LTRIM(RTRIM(@status)))`;
            request.input('status', sql.NVarChar, status);
          }
          query += ` ORDER BY ISNULL(d.demo_date, CAST(d.created_at AS DATE)) DESC, d.created_at DESC`;
          break;

        case 'future-updates':
          await ensureFutureUpdatesSchema();
          query = `
            SELECT
              fu.serial_no AS [S No.],
              fu.tool_name AS [Tools to be added],
              fu.status AS [Status],
              ISNULL(fu.website, '') AS [Website],
              ISNULL(fu.assigned_to_name, '') AS [Assigned to],
              ISNULL(fu.priority, '') AS [Priority]
            FROM future_updates fu
            WHERE fu.deleted_at IS NULL
          `;
          if (Array.isArray(ids) && ids.length > 0) {
            query += ` AND fu.id IN ('${ids.map(id => id.replace(/'/g, "''")).join("','")}')`;
          }
          if (status && status !== 'all') {
            query += ` AND LOWER(LTRIM(RTRIM(fu.status))) = LOWER(LTRIM(RTRIM(@status)))`;
            request.input('status', sql.NVarChar, status);
          }
          query += ` ORDER BY fu.serial_no ASC, fu.created_at DESC`;
          break;

        default:
          sendError(res, `Export not supported for module: ${module}`, 400);
          return;
      }

      const dbRes = await request.query(query);
      const rows = dbRes.recordset;

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, module);

      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${module}_export_${Date.now()}.xlsx"`);
      res.send(buf);
    } catch (err: any) {
      logger.error('Bulk export error', { error: err.message });
      sendError(res, 'Bulk export failed: ' + err.message, 500);
    }
  }

  /**
   * POST /api/v1/bulk/action
   * Executes module-specific actions on multiple IDs:
   * assign, update status, update priority, delete, escalate, complete.
   */
  async executeBulkAction(req: Request, res: Response): Promise<void> {
    try {
      const { module, action, ids, payload } = req.body;

      if (!module || !action || !Array.isArray(ids) || ids.length === 0) {
        sendError(res, 'module, action, and non-empty ids array are required', 400);
        return;
      }

      const pool = await getPool();
      const currentUserId = req.user?.id || null;
      const cleanIds = ids.map(id => id.replace(/'/g, "''"));
      const inClause = `'${cleanIds.join("','")}'`;

      let affectedCount = 0;

      switch (module.toLowerCase()) {
        case 'leads':
          if (action === 'assign') {
            const { assignedTo } = payload || {};
            if (!assignedTo) { sendError(res, 'assignedTo is required', 400); return; }
            const r = await pool.request()
              .input('assigned', sql.UniqueIdentifier, assignedTo)
              .query(`UPDATE leads SET assigned_to = @assigned, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'status') {
            const { status } = payload || {};
            if (!status) { sendError(res, 'status is required', 400); return; }
            const r = await pool.request()
              .input('status', sql.NVarChar, status)
              .query(`UPDATE leads SET status = @status, pipeline_stage = @status, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'priority') {
            const { priority } = payload || {};
            if (!priority) { sendError(res, 'priority is required', 400); return; }
            const r = await pool.request()
              .input('pri', sql.NVarChar, priority)
              .query(`UPDATE leads SET priority = @pri, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'delete') {
            const r = await pool.request()
              .query(`UPDATE leads SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id IN (${inClause}) AND deleted_at IS NULL`);
            affectedCount = r.rowsAffected[0];
          }
          await invalidateLeadAnalyticsCache();
          break;

        case 'customers':
          if (action === 'assign') {
            const { assignedTo } = payload || {};
            if (!assignedTo) { sendError(res, 'assignedTo is required', 400); return; }
            const r = await pool.request()
              .input('assigned', sql.UniqueIdentifier, assignedTo)
              .query(`UPDATE customers SET assigned_to = @assigned, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'delete') {
            const r = await pool.request()
              .query(`UPDATE customers SET is_active = 0, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          }
          break;

        case 'tickets':
          if (action === 'assign') {
            const { assignedTo, teamId } = payload || {};
            if (!assignedTo) { sendError(res, 'assignedTo is required', 400); return; }
            let q = `UPDATE tickets SET assigned_to = @assigned, updated_at = GETUTCDATE()`;
            const reqq = pool.request().input('assigned', sql.UniqueIdentifier, assignedTo);
            if (teamId) {
              q += `, team_id = @teamId`;
              reqq.input('teamId', sql.UniqueIdentifier, teamId);
            }
            q += ` WHERE id IN (${inClause})`;
            const r = await reqq.query(q);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'status') {
            const { status } = payload || {};
            if (!status) { sendError(res, 'status is required', 400); return; }
            let extra = '';
            if (status === 'Resolved') extra = ', resolved_at = GETUTCDATE()';
            if (status === 'Closed') extra = ', closed_at = GETUTCDATE()';
            const r = await pool.request()
              .input('status', sql.NVarChar, status)
              .query(`UPDATE tickets SET status = @status ${extra}, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'priority') {
            const { priority } = payload || {};
            if (!priority) { sendError(res, 'priority is required', 400); return; }
            const r = await pool.request()
              .input('pri', sql.NVarChar, priority)
              .query(`UPDATE tickets SET priority = @pri, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'escalate') {
            const r = await pool.request()
              .query(`UPDATE tickets SET priority = 'Critical', updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          }
          break;

        case 'follow-ups':
        case 'tasks':
          if (action === 'assign') {
            const { assignedTo } = payload || {};
            if (!assignedTo) { sendError(res, 'assignedTo is required', 400); return; }
            const r = await pool.request()
              .input('assigned', sql.UniqueIdentifier, assignedTo)
              .query(`UPDATE follow_ups SET assigned_to = @assigned, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'complete') {
            const r = await pool.request()
              .input('user', sql.UniqueIdentifier, currentUserId)
              .query(`UPDATE follow_ups SET status = 'Completed', completed_at = GETUTCDATE(), completed_by = @user, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'reschedule') {
            const { scheduledAt } = payload || {};
            if (!scheduledAt) { sendError(res, 'scheduledAt is required', 400); return; }
            const nextSched = new Date(scheduledAt);
            const r = await pool.request()
              .input('sched', sql.DateTime2, nextSched)
              .query(`
                UPDATE follow_ups
                SET scheduled_at = @sched,
                    status = CASE WHEN status = 'Overdue' AND @sched > GETUTCDATE() THEN 'Pending' ELSE status END,
                    updated_at = GETUTCDATE()
                WHERE id IN (${inClause})
              `);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'delete') {
            const r = await pool.request().query(`DELETE FROM follow_ups WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          }
          break;

        case 'users':
          if (action === 'status') {
            const { isActive } = payload || {};
            const r = await pool.request()
              .input('active', sql.Bit, isActive ? 1 : 0)
              .query(`UPDATE users SET is_active = @active, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'department') {
            const { departmentId } = payload || {};
            const r = await pool.request()
              .input('dept', sql.UniqueIdentifier, departmentId)
              .query(`UPDATE users SET department_id = @dept, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'team') {
            const { teamId } = payload || {};
            const r = await pool.request()
              .input('team', sql.UniqueIdentifier, teamId)
              .query(`UPDATE users SET team_id = @team, updated_at = GETUTCDATE() WHERE id IN (${inClause})`);
            affectedCount = r.rowsAffected[0];
          }
          break;

        case 'demos':
          await ensureDemoSchema();
          if (action === 'status') {
            const { status } = payload || {};
            if (!status) { sendError(res, 'status is required', 400); return; }
            const r = await pool.request()
              .input('status', sql.NVarChar, status)
              .query(`UPDATE demos SET status = @status, updated_at = GETUTCDATE() WHERE id IN (${inClause}) AND deleted_at IS NULL`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'delete') {
            const r = await pool.request()
              .query(`UPDATE demos SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id IN (${inClause}) AND deleted_at IS NULL`);
            affectedCount = r.rowsAffected[0];
          }
          await invalidateDemoCache();
          break;

        case 'future-updates':
          await ensureFutureUpdatesSchema();
          if (action === 'status') {
            const { status } = payload || {};
            if (!status) { sendError(res, 'status is required', 400); return; }
            const r = await pool.request()
              .input('status', sql.NVarChar, status)
              .query(`UPDATE future_updates SET status = @status, updated_at = GETUTCDATE() WHERE id IN (${inClause}) AND deleted_at IS NULL`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'priority') {
            const { priority } = payload || {};
            const r = await pool.request()
              .input('priority', sql.NVarChar, priority || null)
              .query(`UPDATE future_updates SET priority = @priority, updated_at = GETUTCDATE() WHERE id IN (${inClause}) AND deleted_at IS NULL`);
            affectedCount = r.rowsAffected[0];
          } else if (action === 'delete') {
            const r = await pool.request()
              .query(`UPDATE future_updates SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id IN (${inClause}) AND deleted_at IS NULL`);
            affectedCount = r.rowsAffected[0];
          }
          break;

        default:
          sendError(res, `Bulk action not supported for module: ${module}`, 400);
          return;
      }

      // Log bulk action audit
      if (currentUserId) {
        const clientIp = extractClientIp(req);
        await pool.request()
          .input('user', sql.UniqueIdentifier, currentUserId)
          .input('action', sql.NVarChar, `${module}.bulk_${action}`)
          .input('entity', sql.NVarChar, module)
          .input('val', sql.NVarChar, JSON.stringify({ count: affectedCount, payload }))
          .input('ip', sql.NVarChar, clientIp)
          .query(`
            INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, new_values, ip_address, created_at)
            VALUES (NEWID(), @user, @action, @entity, 'bulk_action', @val, @ip, GETUTCDATE())
          `);
      }

      sendSuccess(res, { affectedCount }, `Successfully updated ${affectedCount} records.`);
    } catch (err: any) {
      logger.error('Bulk action execution error', { error: err.message });
      sendError(res, 'Bulk action failed: ' + err.message, 500);
    }
  }
}

export const bulkController = new BulkController();

