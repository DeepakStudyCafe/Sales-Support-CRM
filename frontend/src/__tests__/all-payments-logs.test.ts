import fs from 'fs';
import path from 'path';

describe('All Payments Logs Frontend Security & Integration', () => {
  const srcRoot = path.resolve(__dirname, '..');
  const sidebarPath = path.join(srcRoot, 'components/layout/Sidebar.tsx');
  const pagePath = path.join(srcRoot, 'app/(crm)/all-payments-logs/page.tsx');

  function collectSourceFiles(dir: string): string[] {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__') continue;
        files.push(...collectSourceFiles(fullPath));
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        files.push(fullPath);
      }
    }
    return files;
  }

  it('registers All Payments Logs in Sidebar with RBAC module key and resolves to its page', () => {
    const sidebar = fs.readFileSync(sidebarPath, 'utf-8');
    expect(sidebar).toContain("title: 'All Payments Logs'");
    expect(sidebar).toContain("href: '/all-payments-logs'");
    expect(sidebar).toContain("module: 'all-payments-logs'");
    expect(fs.existsSync(pagePath)).toBe(true);
  });

  it('never leaks server API keys, x-api-key headers, or NEXT_PUBLIC payment secrets in frontend bundles', () => {
    const allFiles = collectSourceFiles(srcRoot);
    for (const file of allFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      expect(content).not.toContain('AUTOMATIONCAFE_PAYMENTS_API_KEY');
      expect(content).not.toContain('NEXT_PUBLIC_AUTOMATIONCAFE');
      expect(content).not.toContain('x-api-key');
    }
  });

  it('renders Create Custom Payment Link button linking to generator and proxies payment endpoints cleanly', () => {
    const pageContent = fs.readFileSync(pagePath, 'utf-8');
    expect(pageContent).toMatch(/Create Custom Payment Link/i);
    expect(pageContent).toContain('/custom-payment-links?create=1');
    expect(pageContent).toContain('/all-payments');
    expect(pageContent).toContain('/all-payments/export');
    expect(pageContent).toContain('/all-payments/sync');
    expect(pageContent).toContain('/all-payments/gateways');
  });
});
