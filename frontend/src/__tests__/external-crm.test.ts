import fs from 'fs';
import path from 'path';

describe('External 4 CRM Modules Frontend RBAC, Routes & Security', () => {
  const srcRoot = path.resolve(__dirname, '..');
  const sidebarPath = path.join(srcRoot, 'components/layout/Sidebar.tsx');
  const appRoot = path.join(srcRoot, 'app/(crm)');

  function collectFiles(dir: string): string[] {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '__tests__') continue;
        out.push(...collectFiles(full));
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        out.push(full);
      }
    }
    return out;
  }

  it('registers all 4 modules in Sidebar and resolves to App Router pages', () => {
    const sidebar = fs.readFileSync(sidebarPath, 'utf-8');
    expect(sidebar).toContain("href: '/ac-users'");
    expect(sidebar).toContain("module: 'external-users'");
    expect(sidebar).toContain("href: '/ac-devices'");
    expect(sidebar).toContain("module: 'external-devices'");
    expect(sidebar).toContain("href: '/tally-enquire'");
    expect(sidebar).toContain("module: 'tally-enquire'");
    expect(sidebar).toContain("href: '/partner-enquire'");
    expect(sidebar).toContain("module: 'partner-enquire'");

    expect(fs.existsSync(path.join(appRoot, 'ac-users/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(appRoot, 'ac-users/create/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(appRoot, 'ac-users/[id]/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(appRoot, 'ac-devices/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(appRoot, 'tally-enquire/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(appRoot, 'partner-enquire/page.tsx'))).toBe(true);
  });

  it('never leaks API secrets or exposes excluded Contact Messages', () => {
    const files = collectFiles(srcRoot);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      expect(content).not.toContain('AUTOMATIONCAFE_PAYMENTS_API_KEY');
      expect(content).not.toContain('NEXT_PUBLIC_AUTOMATIONCAFE');
      expect(content).not.toContain('x-api-key');
      expect(content).not.toContain('contact-messages');
    }
  });

  it('registers Custom Payment Links in Sidebar and resolves to App Router pages without leaking secrets', () => {
    const sidebar = fs.readFileSync(sidebarPath, 'utf-8');
    expect(sidebar).toContain("href: '/custom-payment-links'");
    expect(sidebar).toContain("module: 'custom-payment-links'");
    expect(fs.existsSync(path.join(appRoot, 'custom-payment-links/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(appRoot, 'custom-payment-links/[id]/page.tsx'))).toBe(true);
  });
});
