import fs from 'fs';
import path from 'path';

describe('IVR Frontend Routes & Sidebar Integrity', () => {
  const sidebarPath = path.resolve(__dirname, '../components/layout/Sidebar.tsx');
  const appRoot = path.resolve(__dirname, '../app/(crm)');

  it('should ensure all Calling & IVR sidebar links resolve to real App Router pages', () => {
    const content = fs.readFileSync(sidebarPath, 'utf-8');
    const callingBlockMatch = content.match(/title:\s*'Calling & IVR'[\s\S]*?children:\s*\[([\s\S]*?)\]/);
    expect(callingBlockMatch).not.toBeNull();

    const hrefMatches = [...(callingBlockMatch?.[1] || '').matchAll(/href:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(hrefMatches.length).toBeGreaterThanOrEqual(10);
    expect(hrefMatches).toContain('/calling/inbound');
    expect(hrefMatches).toContain('/calling/outbound');
    expect(hrefMatches).toContain('/calling/missed');
    expect(hrefMatches).toContain('/calling/history');
    expect(hrefMatches).not.toContain('/calling/callers');

    for (const href of hrefMatches) {
      const cleanPath = href.replace(/^\//, '');
      const pageFile = path.join(appRoot, cleanPath, 'page.tsx');
      expect(fs.existsSync(pageFile)).toBe(true);
    }
  });

  it('should verify CallingHub page no longer calls non-existent /dashboard/calling', () => {
    const hubPath = path.join(appRoot, 'calling/page.tsx');
    const content = fs.readFileSync(hubPath, 'utf-8');
    expect(content).not.toContain("'/dashboard/calling'");
    expect(content).toContain('/ivr/reports/dashboard');
  });
});
