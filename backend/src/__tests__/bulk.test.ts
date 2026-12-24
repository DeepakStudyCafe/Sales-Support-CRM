const mockQuery = jest.fn();
const mockRequest = () => {
  const inputs: Record<string, unknown> = {};
  const reqObj: any = {
    input: jest.fn((name: string, _type: unknown, value: unknown) => {
      inputs[name] = value;
      return reqObj;
    }),
    query: jest.fn((sqlText: string) => mockQuery(sqlText, inputs)),
  };
  return reqObj;
};

const mockTxBegin = jest.fn(async () => {});
const mockTxCommit = jest.fn(async () => {});
const mockTxRollback = jest.fn(async () => {});

jest.mock('mssql', () => ({
  NVarChar: 'NVarChar',
  UniqueIdentifier: 'UniqueIdentifier',
  Int: 'Int',
  Decimal: jest.fn(() => 'Decimal'),
  Bit: 'Bit',
  Date: 'Date',
  Transaction: jest.fn(() => ({
    begin: mockTxBegin,
    commit: mockTxCommit,
    rollback: mockTxRollback,
    request: mockRequest,
  })),
}));

jest.mock('../config/database', () => ({
  getPool: jest.fn(() => ({ request: mockRequest })),
}));

jest.mock('../config/demoSchema', () => ({
  ensureDemoSchema: jest.fn(async () => {}),
}));

jest.mock('../utils/demoCache', () => ({
  invalidateDemoCache: jest.fn(async () => {}),
}));

jest.mock('../integrations/ivr.service', () => ({
  ivrService: {
    getAgents: jest.fn(async () => []),
  },
}));

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { bulkController, getImportField, normalizeExcelSheetRows } from '../controllers/bulk.controller';
import {
  DEMO_CLIENT_TYPE_OPTIONS,
  DEMO_STATUS_OPTIONS,
  formatDemoClientContact,
  getDemoDropdownOptions,
  normalizeDemoClientContact,
  resolveDemoPersonToCrmName,
  validateDemoImportRows,
} from '../utils/demoOptions';

describe('BulkController Excel Lead Import', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('reads trimmed, case-insensitive, and aliased Excel columns cleanly', () => {
    const [row] = normalizeExcelSheetRows([
      { ' First Name ': 'Aarav', 'Phone Number': '9876543210', 'Source ': 'Meta Ads' },
    ]);
    expect(getImportField(row, ['First Name', 'first_name'])).toBe('Aarav');
    expect(getImportField(row, ['Phone', 'Phone Number'])).toBe('9876543210');
    expect(getImportField(row, ['Source', 'Lead Source'])).toBe('Meta Ads');
  });

  it('auto-creates custom Excel Source values instead of falling back to Advertisement', async () => {
    const adSourceId = '00000000-0000-0000-0000-000000000001';
    const customSourceId = '00000000-0000-0000-0000-000000000099';
    const insertedLeadCalls: Array<Record<string, unknown>> = [];

    mockQuery.mockImplementation(async (sqlText: string, inputs: Record<string, unknown>) => {
      if (sqlText.includes('FROM lead_sources') && !sqlText.includes('INSERT INTO lead_sources')) {
        // Return Advertisement first alphabetically, simulating seeded DB
        return { recordset: [{ id: adSourceId, name: 'Advertisement' }] };
      }
      if (sqlText.includes('FROM users WHERE is_active = 1')) {
        return { recordset: [] };
      }
      if (sqlText.includes('INSERT INTO lead_sources')) {
        expect(inputs.name).toBe('StudyCafe Webinar');
        return { recordset: [{ id: customSourceId }] };
      }
      if (sqlText.includes('INSERT INTO leads')) {
        insertedLeadCalls.push({ ...inputs });
        return { recordset: [{ id: 'lead-1' }] };
      }
      return { recordset: [] };
    });

    const req: any = {
      params: { module: 'leads' },
      user: { userId: 'user-1' },
      body: {
        records: [
          {
            'First Name': 'Neha',
            'Last Name': 'Sharma',
            Phone: '+919811122233',
            Company: 'Apex Tax',
            Source: 'StudyCafe Webinar',
            Status: 'Trial',
            Priority: 'High',
            City: 'Delhi',
            State: 'Delhi',
            Notes: 'Direct webinar signup',
          },
        ],
      },
    };
    const jsonSpy = jest.fn();
    const res: any = { status: jest.fn(() => res), json: jsonSpy };

    await bulkController.importData(req, res);

    expect(insertedLeadCalls).toHaveLength(1);
    expect(insertedLeadCalls[0]).toMatchObject({
      fn: 'Neha Sharma',
      ln: null,
      phone: '+919811122233',
      comp: 'Apex Tax',
      src: customSourceId,
      status: 'Trial',
      pri: 'High',
      city: 'Delhi',
      state: 'Delhi',
      notes: 'Direct webinar signup',
    });
    expect(insertedLeadCalls[0].src).not.toBe(adSourceId);
  });

  it('keeps source_id null when Excel Source cell is blank instead of forcing Advertisement or Website', async () => {
    const adSourceId = '00000000-0000-0000-0000-000000000001';
    const insertedLeadCalls: Array<Record<string, unknown>> = [];

    mockQuery.mockImplementation(async (sqlText: string, inputs: Record<string, unknown>) => {
      if (sqlText.includes('FROM lead_sources')) {
        return { recordset: [{ id: adSourceId, name: 'Advertisement' }] };
      }
      if (sqlText.includes('FROM users WHERE is_active = 1')) {
        return { recordset: [] };
      }
      if (sqlText.includes('INSERT INTO leads')) {
        insertedLeadCalls.push({ ...inputs });
        return { recordset: [{ id: 'lead-2' }] };
      }
      return { recordset: [] };
    });

    const req: any = {
      params: { module: 'leads' },
      user: { userId: 'user-1' },
      headers: {},
      ip: '127.0.0.1',
      body: {
        records: [
          {
            'First Name': 'Vikram',
            Phone: '9876500001',
            Source: '',
          },
        ],
      },
    };
    const jsonSpy = jest.fn();
    const res: any = { status: jest.fn(() => res), json: jsonSpy };

    await bulkController.importData(req, res);

    expect(insertedLeadCalls).toHaveLength(1);
    expect(insertedLeadCalls[0].src).toBeNull();
  });

  it('stores single Name field and creates a timeline entry for every Remarks column', async () => {
    const insertedLeadCalls: Array<Record<string, unknown>> = [];
    const insertedActivities: Array<Record<string, unknown>> = [];

    mockQuery.mockImplementation(async (sqlText: string, inputs: Record<string, unknown>) => {
      if (sqlText.includes('FROM lead_sources')) {
        return { recordset: [] };
      }
      if (sqlText.includes('FROM users WHERE is_active = 1')) {
        return { recordset: [] };
      }
      if (sqlText.includes('INSERT INTO leads')) {
        insertedLeadCalls.push({ ...inputs });
        return { recordset: [{ id: 'lead-remarks-1' }] };
      }
      if (sqlText.includes('INSERT INTO lead_activities')) {
        insertedActivities.push({ ...inputs });
        return { recordset: [] };
      }
      return { recordset: [] };
    });

    const req: any = {
      params: { module: 'leads' },
      user: { userId: 'user-1' },
      headers: {},
      ip: '127.0.0.1',
      body: {
        records: [
          {
            Name: 'Suresh Kumar Sharma',
            Phone: '9876543210',
            Remarks: 'First call done',
            'Remarks 1': 'Requested pricing sheet',
            'Remarks 2': 'Follow up on Monday',
          },
        ],
      },
    };
    const res: any = { status: jest.fn(() => res), json: jest.fn() };

    await bulkController.importData(req, res);

    expect(insertedLeadCalls).toHaveLength(1);
    expect(insertedLeadCalls[0]).toMatchObject({
      fn: 'Suresh Kumar Sharma',
      ln: null,
      notes: 'First call done\nRequested pricing sheet\nFollow up on Monday',
    });
    expect(insertedActivities).toHaveLength(3);
    expect(insertedActivities.map((a) => a.description)).toEqual([
      'First call done',
      'Requested pricing sheet',
      'Follow up on Monday',
    ]);
  });
});

describe('Demo Excel Strict Validation & Client Type', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockTxBegin.mockClear();
    mockTxCommit.mockClear();
    mockTxRollback.mockClear();
  });

  const demoOptions = {
    supportUsers: [{ id: 'u1', name: 'Siddhant' }, { id: 'u2', name: 'Isha' }],
    salesUsers: [{ id: 'u3', name: 'Mahima Gupta' }, { id: 'u4', name: 'Sunita Kumari' }],
    sources: ['Masterclass', 'Website'],
    statuses: [...DEMO_STATUS_OPTIONS],
    clientTypes: [...DEMO_CLIENT_TYPE_OPTIONS],
    ivrDir: [],
  };

  it('rejects rows whose dropdown values do not match CRM dropdown options with clear messages', () => {
    const { validatedRows, errors } = validateDemoImportRows(
      [
        {
          'Demo Date & Time': '10 Dec (4:30 - 5:30 pm)',
          'Client Name': 'Test Client',
          'Client Contact': '9876543210',
          'Client Type': 'VIP Client',
          'Technical Person': 'Random Person',
          Status: 'Unknown Status',
          'Payment received': '5000',
          'Sales Agent Name': 'Fake Agent',
          Source: 'Unknown Source',
        },
      ],
      demoOptions
    );

    expect(validatedRows).toHaveLength(0);
    expect(errors.map((e) => e.field)).toEqual([
      'Client Type',
      'Technical Person',
      'Status',
      'Sales Agent Name',
      'Source',
    ]);
    expect(errors[0].message).toContain('Trial, New, Existing');
    expect(errors[1].message).toContain('Siddhant, Isha');
    expect(errors[3].message).toContain('Mahima Gupta, Sunita Kumari');
    expect(errors[4].message).toContain('Masterclass, Website');
  });

  it('blocks entire Demo Excel upload (0 rows inserted) if any single row has invalid dropdown data', async () => {
    const insertedDemoCalls: any[] = [];
    mockQuery.mockImplementation(async (sqlText: string, inputs: Record<string, unknown>) => {
      if (sqlText.includes('FROM demos') && sqlText.includes('DISTINCT')) {
        return { recordset: [{ val: 'Masterclass' }] };
      }
      if (sqlText.includes('FROM lead_sources')) {
        return { recordset: [{ val: 'Website' }] };
      }
      if (sqlText.includes('FROM users u')) {
        return {
          recordset: [
            { id: 'u3', full_name: 'Mahima Gupta', role_name: 'Sales' },
            { id: 'u1', full_name: 'Siddhant', role_name: 'Support' },
          ],
        };
      }
      if (sqlText.includes('INSERT INTO demos')) {
        insertedDemoCalls.push({ ...inputs });
      }
      return { recordset: [] };
    });

    const jsonSpy = jest.fn();
    const res: any = { status: jest.fn(() => res), json: jsonSpy };
    const req: any = {
      params: { module: 'demos' },
      user: { userId: 'user-1' },
      headers: {},
      ip: '127.0.0.1',
      body: {
        records: [
          {
            'Demo Date & Time': '10 Dec (4:30 - 5:30 pm)',
            'Client Name': 'Valid Row',
            'Client Contact': '9876543210',
            'Client Type': 'New',
            'Technical Person': 'Siddhant',
            Status: 'Demo Done',
            'Sales Agent Name': 'Mahima Gupta',
            Source: 'Website',
          },
          {
            'Demo Date & Time': '11 Dec (4:30 - 5:30 pm)',
            'Client Name': 'Invalid Row',
            'Client Contact': '9876543211',
            'Client Type': 'InvalidType',
            'Technical Person': 'Siddhant',
            Status: 'Demo Done',
            'Sales Agent Name': 'Mahima Gupta',
            Source: 'Website',
          },
        ],
      },
    };

    await bulkController.importData(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(insertedDemoCalls).toHaveLength(0);
    expect(mockTxBegin).not.toHaveBeenCalled();
    expect(jsonSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: expect.stringContaining('Demo Excel upload blocked'),
        data: expect.objectContaining({
          imported: 0,
          failed: 1,
        }),
      })
    );
  });

  it('inserts all Demo rows inside a transaction when all dropdown fields are valid', async () => {
    const insertedDemoCalls: any[] = [];
    mockQuery.mockImplementation(async (sqlText: string, inputs: Record<string, unknown>) => {
      if (sqlText.includes('FROM demos') && sqlText.includes('DISTINCT')) {
        return { recordset: [{ val: 'Masterclass' }] };
      }
      if (sqlText.includes('FROM lead_sources')) {
        return { recordset: [{ val: 'Website' }] };
      }
      if (sqlText.includes('FROM users u')) {
        return {
          recordset: [
            { id: 'u3', full_name: 'Mahima Gupta', role_name: 'Sales' },
            { id: 'u1', full_name: 'Siddhant', role_name: 'Support' },
          ],
        };
      }
      if (sqlText.includes('INSERT INTO demos')) {
        insertedDemoCalls.push({ ...inputs });
      }
      return { recordset: [] };
    });

    const jsonSpy = jest.fn();
    const res: any = { status: jest.fn(() => res), json: jsonSpy };
    const req: any = {
      params: { module: 'demos' },
      user: { userId: 'user-1' },
      headers: {},
      ip: '127.0.0.1',
      body: {
        records: [
          {
            'Demo Date & Time': '10 Dec (4:30 - 5:30 pm)',
            'Client Name': 'Santosh Adhale',
            'Client Contact': '9822742328',
            'Client Type': 'trial',
            'Technical Person': 'siddhant',
            Status: 'payment done',
            'Payment received': '11799',
            'Sales Agent Name': 'mahima gupta',
            Source: 'masterclass',
          },
        ],
      },
    };

    await bulkController.importData(req, res);

    expect(jsonSpy.mock.calls[0]?.[0]).toMatchObject({ success: true });
    expect(mockTxBegin).toHaveBeenCalledTimes(1);
    expect(mockTxCommit).toHaveBeenCalledTimes(1);
    expect(insertedDemoCalls).toHaveLength(1);
    expect(insertedDemoCalls[0]).toMatchObject({
      client_name: 'Santosh Adhale',
      client_type: 'Trial',
      technical_person: 'Siddhant',
      status: 'Payment done',
      payment_received: 11799,
      agent_name: 'Mahima Gupta',
      source: 'Masterclass',
    });
  });

  it('includes Client Type and all live dropdown options in downloaded Demo Excel template Instructions', async () => {
    const XLSX = require('xlsx');
    mockQuery.mockImplementation(async (sqlText: string) => {
      if (sqlText.includes('FROM demos') && sqlText.includes('DISTINCT')) {
        return { recordset: [{ val: 'Masterclass' }] };
      }
      if (sqlText.includes('FROM lead_sources')) {
        return { recordset: [{ val: 'Website' }] };
      }
      if (sqlText.includes('FROM users u')) {
        return {
          recordset: [
            { id: 'u3', full_name: 'Mahima Gupta', role_name: 'Sales' },
            { id: 'u1', full_name: 'Siddhant', role_name: 'Support' },
          ],
        };
      }
      return { recordset: [] };
    });

    let sentBuffer: Buffer | null = null;
    const res: any = {
      setHeader: jest.fn(),
      send: jest.fn((buf: Buffer) => {
        sentBuffer = buf;
      }),
      status: jest.fn(() => res),
      json: jest.fn(),
    };

    await bulkController.downloadTemplate({ params: { module: 'demos' } } as any, res);

    expect(sentBuffer).not.toBeNull();
    const wb = XLSX.read(sentBuffer!, { type: 'buffer' });
    expect(wb.SheetNames).toContain('Data');
    expect(wb.SheetNames).toContain('Instructions');

    const dataRows = XLSX.utils.sheet_to_json(wb.Sheets['Data']) as Array<Record<string, any>>;
    expect(dataRows[0]).toHaveProperty('Client Type', 'New');
    expect(dataRows[0]).toHaveProperty('Sales Agent Name', 'Mahima Gupta');

    const instRows = XLSX.utils.sheet_to_json(wb.Sheets['Instructions']) as Array<{ Rule: string; Requirement: string }>;
    const byRule = Object.fromEntries(instRows.map((r) => [r.Rule, r.Requirement]));
    expect(byRule['Client Type']).toContain('Trial, New, Existing');
    expect(byRule['Technical Person']).toContain('Siddhant');
    expect(byRule['Status']).toContain('Token Amount');
    expect(byRule['Sales Agent Name']).toContain('Mahima Gupta');
    expect(byRule['Source']).toContain('Masterclass, Website');
  });

  it('strictly separates Sales vs Support roles, excludes Demo side, normalizes +91 10-digit contacts, and resolves CRM names dynamically', async () => {
    const fakePool: any = {
      request: () => ({
        query: jest.fn(async (sqlText: string) => {
          if (sqlText.includes('FROM demos')) {
            return { recordset: [{ val: 'Masterclass' }] };
          }
          if (sqlText.includes('FROM lead_sources')) {
            return { recordset: [{ val: 'Event' }, { val: 'Website' }] };
          }
          if (sqlText.includes('FROM users u')) {
            return {
              recordset: [
                { id: 's1', full_name: 'Mahima Gupta', role_name: 'Sales' },
                { id: 's2', full_name: 'Sunita Kumari', role_name: 'Sales' },
                { id: 't1', full_name: 'Chanchal Sharma', role_name: 'Support' },
                { id: 't2', full_name: 'Rahul Patel', role_name: 'Support' },
                { id: 'a1', full_name: 'Super Admin', role_name: 'Super Admin' },
              ],
            };
          }
          return { recordset: [] };
        }),
      }),
    };

    const opts = await getDemoDropdownOptions(fakePool);
    expect(opts.salesUsers.map((u) => u.name)).toEqual(['Mahima Gupta', 'Sunita Kumari']);
    expect(opts.supportUsers.map((u) => u.name)).toEqual(['Chanchal Sharma', 'Rahul Patel']);
    expect(opts.sources).toContain('Event');
    expect(opts.sources.map((s) => s.toLowerCase())).not.toContain('demo side');

    expect(resolveDemoPersonToCrmName('Mahima', opts.salesUsers, opts.allCrmUsers)).toBe('Mahima Gupta');
    expect(resolveDemoPersonToCrmName('Rahul patel', opts.supportUsers, opts.allCrmUsers)).toBe('Rahul Patel');

    // Contact normalization: accepts exact 10 digits or 91/0 prefixed 10 digits, rejects 9 or 13 digits
    expect(normalizeDemoClientContact('9822742328')).toBe('+919822742328');
    expect(normalizeDemoClientContact('88269 43114')).toBe('+918826943114');
    expect(normalizeDemoClientContact('919811719815')).toBe('+919811719815');
    expect(normalizeDemoClientContact('987654321')).toBeNull(); // 9 digits rejected
    expect(normalizeDemoClientContact('98765432101')).toBeNull(); // 11 digits (not starting with 0) rejected
    expect(formatDemoClientContact('88269 43114')).toBe('+918826943114');
  });
});
