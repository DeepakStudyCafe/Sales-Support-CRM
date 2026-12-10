import { resolveApiBaseUrl } from '../services/api';

describe('resolveApiBaseUrl', () => {
  it('routes http://localhost:3025 to local backend port 5010', () => {
    expect(
      resolveApiBaseUrl(
        {
          protocol: 'http:',
          hostname: 'localhost',
          port: '3025',
          origin: 'http://localhost:3025',
        },
        'https://crm.automationcafe.in/api/v1'
      )
    ).toBe('http://localhost:5010/api/v1');
  });

  it('routes http://127.0.0.1:3025 and raw LAN/VPS IP HTTP to port 5010', () => {
    expect(
      resolveApiBaseUrl({
        protocol: 'http:',
        hostname: '127.0.0.1',
        port: '3025',
        origin: 'http://127.0.0.1:3025',
      })
    ).toBe('http://127.0.0.1:5010/api/v1');

    expect(
      resolveApiBaseUrl({
        protocol: 'http:',
        hostname: '159.65.154.5',
        port: '3025',
        origin: 'http://159.65.154.5:3025',
      })
    ).toBe('http://159.65.154.5:5010/api/v1');
  });

  it('keeps same-origin HTTPS for production domains', () => {
    expect(
      resolveApiBaseUrl({
        protocol: 'https:',
        hostname: 'crm.automationcafe.in',
        port: '',
        origin: 'https://crm.automationcafe.in',
      })
    ).toBe('https://crm.automationcafe.in/api/v1');
  });

  it('uses envApiUrl or localhost:5010 fallback when window is undefined (SSR)', () => {
    expect(resolveApiBaseUrl(undefined, 'https://crm.automationcafe.in/api/v1')).toBe(
      'https://crm.automationcafe.in/api/v1'
    );
    expect(resolveApiBaseUrl(undefined, '')).toBe('http://127.0.0.1:5010/api/v1');
  });
});
