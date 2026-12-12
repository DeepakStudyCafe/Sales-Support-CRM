"use client";

import React, { useState, Suspense } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { LiveCallWidget } from '@/components/calling/LiveCallWidget';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setSidebarCollapsed((prev) => !prev);
    } else {
      setSidebarOpen((prev) => !prev);
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50/70 dark:bg-[#090d16]">
      {/* Dynamic Collapsible Sidebar */}
      <Suspense fallback={<aside className="hidden md:block w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950" />}>
        <Sidebar
          isOpen={sidebarOpen}
          isCollapsed={sidebarCollapsed}
          onClose={() => setSidebarOpen(false)}
          onExpand={() => setSidebarCollapsed(false)}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        />
      </Suspense>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <Header onToggleSidebar={handleToggleSidebar} />
        <main className="flex-1 overflow-y-auto p-3 md:p-4 lg:p-5 scroll-smooth select-none">
          <div className="w-full animate-fade-in">{children}</div>
        </main>
        <LiveCallWidget />
      </div>
    </div>
  );
}
