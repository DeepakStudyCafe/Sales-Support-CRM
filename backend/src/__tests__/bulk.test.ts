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

jest.mock('mssql', () => ({
  NVarChar: 'NVarChar',
  UniqueIdentifier: 'UniqueIdentifier',
  Int: 'Int',
  Decimal: 'Decimal',
  Bit: 'Bit',
}));

jest.mock('../config/database', () => ({
  getPool: jest.fn(async () => ({ request: mockRequest })),
}));

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { bulkController, getImportField, normalizeExcelSheetRows } from '../controllers/bulk.controller';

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
