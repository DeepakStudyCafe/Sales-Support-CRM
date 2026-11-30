import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError } from '../utils/response';

const router = Router();

// GET /api/v1/contact-360/directory - Paginated directory of all leads and customers for 360 exploration
router.get('/directory', async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }

  const pool = getPool();
  const search = (req.query.search as string || '').trim();
  const contactType = (req.query.type as string || 'all').trim(); // 'all' | 'Lead' | 'Customer'
  const page = Math.max(1, parseInt(req.query.page as string || '1', 10));
  const limit = Math.min(50, Math.max(5, parseInt(req.query.limit as string || '15', 10)));
  const offset = (page - 1) * limit;

  try {
    const searchPattern = search ? `%${search}%` : null;

    let leadFilter = 'l.deleted_at IS NULL';
    let custFilter = 'c.deleted_at IS NULL';

    if (searchPattern) {
      leadFilter += ` AND (l.first_name LIKE @search OR l.last_name LIKE @search OR l.phone LIKE @search OR l.company LIKE @search OR l.email LIKE @search)`;
      custFilter += ` AND (c.first_name LIKE @search OR c.last_name LIKE @search OR c.phone LIKE @search OR c.company LIKE @search OR c.email LIKE @search)`;
    }

    let unionQuery = '';
    if (contactType === 'Lead') {
      unionQuery = `
        SELECT
          l.id, l.first_name, l.last_name, l.phone, l.company, l.email, l.city, l.state, l.status, l.priority,
          l.created_at, 'Lead' as contact_type,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM leads l
        LEFT JOIN users u ON l.assigned_to = u.id
        WHERE ${leadFilter}
      `;
    } else if (contactType === 'Customer') {
      unionQuery = `
        SELECT
          c.id, c.first_name, c.last_name, c.phone, c.company, c.email, c.city, c.state,
          'Active' as status, 'High' as priority,
          c.created_at, 'Customer' as contact_type,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM customers c
        LEFT JOIN users u ON c.assigned_to = u.id
        WHERE ${custFilter}
      `;
    } else {
      unionQuery = `
        SELECT
          l.id, l.first_name, l.last_name, l.phone, l.company, l.email, l.city, l.state, l.status, l.priority,
          l.created_at, 'Lead' as contact_type,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM leads l
        LEFT JOIN users u ON l.assigned_to = u.id
        WHERE ${leadFilter}
        UNION ALL
        SELECT
          c.id, c.first_name, c.last_name, c.phone, c.company, c.email, c.city, c.state,
          'Active' as status, 'High' as priority,
          c.created_at, 'Customer' as contact_type,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM customers c
        LEFT JOIN users u ON c.assigned_to = u.id
        WHERE ${custFilter}
      `;
    }

    const countReq = pool.request();
    if (searchPattern) countReq.input('search', sql.NVarChar, searchPattern);
    const countRes = await countReq.query(`SELECT COUNT(*) as total FROM (${unionQuery}) as t`);
    const total = countRes.recordset[0]?.total || 0;

    const dataReq = pool.request();
    if (searchPattern) dataReq.input('search', sql.NVarChar, searchPattern);
    dataReq.input('offset', sql.Int, offset);
    dataReq.input('limit', sql.Int, limit);

    const dataRes = await dataReq.query(`
      SELECT * FROM (${unionQuery}) as t
      ORDER BY created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    sendSuccess(res, {
      contacts: dataRes.recordset,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// GET /api/v1/contact-360 - Fetch comprehensive 360-degree profile for any lead, customer, or caller
router.get('/', async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }

  const pool = getPool();
  const id = req.query.id as string | undefined;
  const phone = req.query.phone as string | undefined;
  const search = req.query.search as string | undefined;
  const quickList = req.query.quickList === 'true';

  try {
    // 1. If quickList requested: return the top 20 active leads & customers for quick selection
    if (quickList) {
      const leadsRes = await pool.request().query(`
        SELECT TOP 10
          l.id, l.first_name, l.last_name, l.phone, l.company, l.email, l.status, l.priority,
          l.created_at, 'Lead' as contact_type,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM leads l
        LEFT JOIN users u ON l.assigned_to = u.id
        WHERE l.deleted_at IS NULL
        ORDER BY l.updated_at DESC
      `);

      const customersRes = await pool.request().query(`
        SELECT TOP 10
          c.id, c.first_name, c.last_name, c.phone, c.company, c.email,
          'Active' as status, 'Medium' as priority,
          c.created_at, 'Customer' as contact_type,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM customers c
        LEFT JOIN users u ON c.assigned_to = u.id
        WHERE c.deleted_at IS NULL
        ORDER BY c.updated_at DESC
      `);

      sendSuccess(res, {
        recentContacts: [...leadsRes.recordset, ...customersRes.recordset],
      });
      return;
    }

    // 2. Search query: Search across leads & customers
    if (search && !id && !phone) {
      const searchPattern = `%${search.trim()}%`;
      const searchRes = await pool.request()
        .input('search', sql.NVarChar, searchPattern)
        .query(`
          SELECT TOP 15 * FROM (
            SELECT
              l.id, l.first_name, l.last_name, l.phone, l.company, l.email, l.status, l.priority,
              l.created_at, 'Lead' as contact_type,
              CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
            FROM leads l
            LEFT JOIN users u ON l.assigned_to = u.id
            WHERE l.deleted_at IS NULL AND (
              l.first_name LIKE @search OR l.last_name LIKE @search OR l.phone LIKE @search
              OR l.company LIKE @search OR l.email LIKE @search
            )
            UNION ALL
            SELECT
              c.id, c.first_name, c.last_name, c.phone, c.company, c.email,
              'Active' as status, 'High' as priority,
              c.created_at, 'Customer' as contact_type,
              CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
            FROM customers c
            LEFT JOIN users u ON c.assigned_to = u.id
            WHERE c.deleted_at IS NULL AND (
              c.first_name LIKE @search OR c.last_name LIKE @search OR c.phone LIKE @search
              OR c.company LIKE @search OR c.email LIKE @search
            )
          ) as matches
          ORDER BY created_at DESC
        `);

      sendSuccess(res, { matches: searchRes.recordset });
      return;
    }

    // 3. Resolve Contact Profile (by ID or Phone)
    let contact: any = null;
    let contactType: 'Customer' | 'Lead' | 'Unregistered Caller' = 'Lead';
    let customerId: string | null = null;
    let leadId: string | null = null;
    let contactPhone = phone?.trim() || '';

    if (id && /^[0-9a-fA-F-]{36}$/.test(id)) {
      // Check customers table
      const custRes = await pool.request()
        .input('id', sql.UniqueIdentifier, id)
        .query(`
          SELECT c.*,
            CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name,
            u.email as assigned_to_email,
            u.ivr_extension as assigned_to_extension,
            l.source_id as lead_source_id,
            ls.name as lead_source_name
          FROM customers c
          LEFT JOIN users u ON c.assigned_to = u.id
          LEFT JOIN leads l ON c.lead_id = l.id
          LEFT JOIN lead_sources ls ON l.source_id = ls.id
          WHERE c.id = @id AND c.deleted_at IS NULL
        `);

      if (custRes.recordset[0]) {
        contact = custRes.recordset[0];
        contactType = 'Customer';
        customerId = contact.id;
        leadId = contact.lead_id || null;
        contactPhone = contact.phone || '';
      } else {
        // Check leads table
        const leadRes = await pool.request()
          .input('id', sql.UniqueIdentifier, id)
          .query(`
            SELECT l.*,
              CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name,
              u.email as assigned_to_email,
              u.ivr_extension as assigned_to_extension,
              ls.name as source_name
            FROM leads l
            LEFT JOIN users u ON l.assigned_to = u.id
            LEFT JOIN lead_sources ls ON l.source_id = ls.id
            WHERE l.id = @id AND l.deleted_at IS NULL
          `);

        if (leadRes.recordset[0]) {
          contact = leadRes.recordset[0];
          contactType = 'Lead';
          leadId = contact.id;
          customerId = contact.converted_to_customer_id || null;
          contactPhone = contact.phone || '';
        }
      }
    }

    // If still not found and phone is provided
    if (!contact && contactPhone) {
      const cleanPhone = contactPhone.replace(/\D/g, '');
      const last10 = cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone;

      // Check customer by phone
      const custPhoneRes = await pool.request()
        .input('last10', sql.NVarChar, `%${last10}`)
        .query(`
          SELECT TOP 1 c.*,
            CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name,
            u.email as assigned_to_email,
            u.ivr_extension as assigned_to_extension
          FROM customers c
          LEFT JOIN users u ON c.assigned_to = u.id
          WHERE c.deleted_at IS NULL AND (
            c.phone LIKE @last10 OR RIGHT(REPLACE(REPLACE(c.phone, ' ', ''), '-', ''), 10) = RIGHT(@last10, 10)
          )
        `);

      if (custPhoneRes.recordset[0]) {
        contact = custPhoneRes.recordset[0];
        contactType = 'Customer';
        customerId = contact.id;
        leadId = contact.lead_id || null;
      } else {
        // Check lead by phone
        const leadPhoneRes = await pool.request()
          .input('last10', sql.NVarChar, `%${last10}`)
          .query(`
            SELECT TOP 1 l.*,
              CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name,
              u.email as assigned_to_email,
              u.ivr_extension as assigned_to_extension,
              ls.name as source_name
            FROM leads l
            LEFT JOIN users u ON l.assigned_to = u.id
            LEFT JOIN lead_sources ls ON l.source_id = ls.id
            WHERE l.deleted_at IS NULL AND (
              l.phone LIKE @last10 OR RIGHT(REPLACE(REPLACE(l.phone, ' ', ''), '-', ''), 10) = RIGHT(@last10, 10)
            )
          `);

        if (leadPhoneRes.recordset[0]) {
          contact = leadPhoneRes.recordset[0];
          contactType = 'Lead';
          leadId = contact.id;
          customerId = contact.converted_to_customer_id || null;
        }
      }
    }

    // If still no contact found, pick the most recent lead/customer if no criteria was provided,
    // or create an unrecorded caller record if phone was given
    if (!contact) {
      if (contactPhone) {
        contact = {
          id: null,
          first_name: 'Caller',
          last_name: contactPhone,
          phone: contactPhone,
          company: 'Unregistered Contact',
          email: null,
          status: 'New',
          priority: 'Medium',
          created_at: new Date(),
          is_virtual: true,
        };
        contactType = 'Unregistered Caller';
      } else {
        // Default to most recent lead
        const defaultLead = await pool.request().query(`
          SELECT TOP 1 l.*,
            CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name,
            u.email as assigned_to_email,
            u.ivr_extension as assigned_to_extension,
            ls.name as source_name
          FROM leads l
          LEFT JOIN users u ON l.assigned_to = u.id
          LEFT JOIN lead_sources ls ON l.source_id = ls.id
          WHERE l.deleted_at IS NULL
          ORDER BY l.created_at DESC
        `);

        if (defaultLead.recordset[0]) {
          contact = defaultLead.recordset[0];
          contactType = 'Lead';
          leadId = contact.id;
          contactPhone = contact.phone || '';
        } else {
          sendError(res, 'No contacts found in CRM', 404);
          return;
        }
      }
    }

    // 4. Fetch Full Call History
    const cleanDigits = (contactPhone || '').replace(/\D/g, '');
    const phoneLast10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;

    const callReq = pool.request();
    const callWhereParts: string[] = [];

    if (customerId) {
      callReq.input('customerId', sql.UniqueIdentifier, customerId);
      callWhereParts.push('c.customer_id = @customerId');
    }
    if (leadId) {
      callReq.input('leadId', sql.UniqueIdentifier, leadId);
      callWhereParts.push('c.lead_id = @leadId');
    }
    if (phoneLast10) {
      callReq.input('phoneLast10', sql.NVarChar, `%${phoneLast10}`);
      callWhereParts.push('c.customer_number LIKE @phoneLast10');
      callWhereParts.push('c.caller_number LIKE @phoneLast10');
    }

    const callWhereClause = callWhereParts.length > 0 ? `WHERE ${callWhereParts.join(' OR ')}` : 'WHERE 1=0';

    const callsResult = await callReq.query(`
      SELECT
        c.*,
        CONCAT(u.first_name, ' ', u.last_name) as agent_name,
        u.email as agent_email,
        u.ivr_extension as agent_extension
      FROM calls c
      LEFT JOIN users u ON c.assigned_to = u.id
      ${callWhereClause}
      ORDER BY c.initiated_at ASC
    `);

    const allCalls = callsResult.recordset;

    // Calculate First Agent & First Call
    const firstCall = allCalls.length > 0 ? allCalls[0] : null;
    const lastCall = allCalls.length > 0 ? allCalls[allCalls.length - 1] : null;

    // Unique agents who spoke with this contact
    const agentSet = new Set<string>();
    let totalDurationSeconds = 0;
    let answeredCallsCount = 0;
    let missedCallsCount = 0;
    let inboundCallsCount = 0;
    let outboundCallsCount = 0;

    for (const cl of allCalls) {
      if (cl.agent_name && cl.agent_name.trim()) agentSet.add(cl.agent_name.trim());
      const dur = parseInt(cl.duration || 0, 10);
      totalDurationSeconds += isNaN(dur) ? 0 : dur;
      if (cl.status === 'answered' || cl.status === 'completed') answeredCallsCount++;
      if (cl.status === 'missed') missedCallsCount++;
      if (cl.direction === 'inbound') inboundCallsCount++;
      if (cl.direction === 'outbound') outboundCallsCount++;
    }

    // 5. Fetch Tickets for this Contact
    const ticketReq = pool.request();
    const ticketWhereParts: string[] = [];
    if (customerId) {
      ticketReq.input('customerId', sql.UniqueIdentifier, customerId);
      ticketWhereParts.push('t.customer_id = @customerId');
    }
    if (leadId) {
      ticketReq.input('leadId', sql.UniqueIdentifier, leadId);
      ticketWhereParts.push('t.lead_id = @leadId');
    }

    let tickets: any[] = [];
    if (ticketWhereParts.length > 0) {
      const ticketsResult = await ticketReq.query(`
        SELECT
          t.*,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name,
          tc.name as category_name
        FROM tickets t
        LEFT JOIN users u ON t.assigned_to = u.id
        LEFT JOIN ticket_categories tc ON t.category_id = tc.id
        WHERE ${ticketWhereParts.join(' OR ')}
        ORDER BY t.created_at DESC
      `);
      tickets = ticketsResult.recordset;
    }

    const totalTickets = tickets.length;
    const openTickets = tickets.filter(t => t.status === 'Open' || t.status === 'In Progress').length;
    const resolvedTickets = tickets.filter(t => t.status === 'Resolved' || t.status === 'Closed').length;

    // 6. Fetch Follow-ups & Reminders
    const followReq = pool.request();
    const followWhereParts: string[] = [];
    if (customerId) {
      followReq.input('customerId', sql.UniqueIdentifier, customerId);
      followWhereParts.push('f.customer_id = @customerId');
    }
    if (leadId) {
      followReq.input('leadId', sql.UniqueIdentifier, leadId);
      followWhereParts.push('f.lead_id = @leadId');
    }

    let followUps: any[] = [];
    if (followWhereParts.length > 0) {
      const followResult = await followReq.query(`
        SELECT
          f.*,
          CONCAT(u.first_name, ' ', u.last_name) as assigned_to_name
        FROM follow_ups f
        LEFT JOIN users u ON f.assigned_to = u.id
        WHERE ${followWhereParts.join(' OR ')}
        ORDER BY f.scheduled_at DESC
      `);
      followUps = followResult.recordset;
    }

    // 7. Fetch Activity History / Audit trail for Lead and Tickets
    let activities: any[] = [];
    if (leadId) {
      const actResult = await pool.request()
        .input('leadId', sql.UniqueIdentifier, leadId)
        .query(`
          SELECT TOP 50
            a.*,
            CONCAT(u.first_name, ' ', u.last_name) as performed_by_name
          FROM lead_activities a
          LEFT JOIN users u ON a.performed_by = u.id
          WHERE a.lead_id = @leadId
          ORDER BY a.created_at DESC
        `);
      activities = actResult.recordset;
    }

    if (tickets && tickets.length > 0) {
      const ticketIdList = tickets.map(t => `'${t.id}'`).join(',');
      const tktActResult = await pool.request().query(`
        SELECT TOP 50
          ta.id,
          ta.ticket_id,
          ta.activity_type,
          ta.description,
          ta.created_at,
          CONCAT(u.first_name, ' ', u.last_name) as performed_by_name,
          t.ticket_number,
          t.title as ticket_title,
          t.priority as ticket_priority,
          t.status as ticket_status
        FROM ticket_activities ta
        JOIN tickets t ON ta.ticket_id = t.id
        LEFT JOIN users u ON ta.performed_by = u.id
        WHERE ta.ticket_id IN (${ticketIdList})
        ORDER BY ta.created_at DESC
      `);
      activities = [...activities, ...tktActResult.recordset];
      activities.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    // Return the consolidated Customer/Contact 360 profile
    sendSuccess(res, {
      contact: {
        ...contact,
        contact_type: contactType,
      },
      metrics: {
        totalCalls: allCalls.length,
        inboundCalls: inboundCallsCount,
        outboundCalls: outboundCallsCount,
        missedCalls: missedCallsCount,
        answeredCalls: answeredCallsCount,
        totalDurationSeconds,
        distinctAgentsCount: agentSet.size,
        distinctAgents: Array.from(agentSet),
        totalTickets,
        openTickets,
        resolvedTickets,
        pendingFollowUps: followUps.filter(f => f.status === 'Pending').length,
      },
      firstInteraction: firstCall ? {
        firstCallId: firstCall.id,
        firstAgentName: firstCall.agent_name || 'Unassigned / IVR',
        firstAgentExtension: firstCall.agent_extension,
        firstCallDate: firstCall.initiated_at,
        firstCallDirection: firstCall.direction,
        firstCallStatus: firstCall.status,
        firstCallDuration: firstCall.duration,
        firstCallNotes: firstCall.notes,
        firstCallRecording: firstCall.recording_url,
      } : null,
      lastInteraction: lastCall ? {
        lastCallId: lastCall.id,
        lastAgentName: lastCall.agent_name || 'Unassigned / IVR',
        lastCallDate: lastCall.initiated_at,
        lastCallStatus: lastCall.status,
      } : null,
      // Chronological call timeline (most recent first for viewing)
      callsTimeline: [...allCalls].reverse(),
      tickets,
      followUps,
      activities,
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;
