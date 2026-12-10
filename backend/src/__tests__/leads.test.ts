jest.mock('../config/database', () => ({
  getPool: jest.fn(),
  sql: {},
}));

jest.mock('../config/redis', () => ({
  getRedis: jest.fn(),
  isRedisReady: jest.fn(() => false),
}));

import leadsRouter from '../routes/leads.routes';
import { normalizeLeadPayload } from '../controllers/leads.controller';

describe('Leads Routes & Payload Normalization', () => {
  it('registers PUT /:id, PATCH /:id, PATCH /:id/assign, POST /sources, and POST/PATCH /:id/convert routes', () => {
    const routeMethods: Record<string, string[]> = {};
    for (const layer of (leadsRouter as any).stack) {
      if (layer.route?.path) {
        routeMethods[layer.route.path] = [
          ...(routeMethods[layer.route.path] || []),
          ...Object.keys(layer.route.methods),
        ];
      }
    }

    expect(routeMethods['/:id']).toEqual(expect.arrayContaining(['get', 'put', 'patch', 'delete']));
    expect(routeMethods['/:id/assign']).toEqual(expect.arrayContaining(['patch']));
    expect(routeMethods['/sources']).toEqual(expect.arrayContaining(['get', 'post']));
    expect(routeMethods['/:id/convert']).toEqual(expect.arrayContaining(['patch', 'post']));
  });

  it('normalizes camelCase lead update aliases to snake_case without overwriting explicit snake_case fields', () => {
    const userId = '11111111-1111-1111-1111-111111111111';
    const overrideId = '22222222-2222-2222-2222-222222222222';

    expect(normalizeLeadPayload({ assignedTo: userId, priority: 'Urgent' })).toEqual(
      expect.objectContaining({ assigned_to: userId, priority: 'Urgent' })
    );

    expect(normalizeLeadPayload({ assignedTo: userId, assigned_to: overrideId })).toEqual(
      expect.objectContaining({ assigned_to: overrideId })
    );
  });
});
