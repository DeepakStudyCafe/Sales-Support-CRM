"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  PhoneCall,
  CalendarCheck,
  UserCheck,
  Headphones,
  Bell,
  Cpu,
  BarChart3,
  History,
  Settings,
  ChevronRight,
  X,
} from 'lucide-react';

interface SubMenuItem {
  title: string;
  href: string;
  module?: string;
  submodule?: string;
  action?: string;
}

interface MenuItem {
  title: string;
  icon: React.ElementType;
  href?: string;
  module: string;
  submodule?: string;
  action?: string;
  children?: SubMenuItem[];
}

const menuItems: MenuItem[] = [
  {
    title: 'Dashboard',
    icon: LayoutDashboard,
    module: 'dashboard',
    children: [
      { title: 'Overview', href: '/dashboard', module: 'dashboard', submodule: 'overview' },
      { title: 'Client 360 Explorer', href: '/contact-360', module: 'dashboard', submodule: 'overview' },
      { title: 'Sales Dashboard', href: '/dashboard/sales', module: 'leads', submodule: 'sales' },
      { title: 'Calling Dashboard', href: '/dashboard/calling', module: 'calling', submodule: 'calling' },
      { title: 'Support Dashboard', href: '/dashboard/support', module: 'tickets', submodule: 'support' },
    ],
  },
  {
    title: 'User Management',
    icon: Users,
    module: 'users',
    children: [
      { title: 'All Users', href: '/users', module: 'users', submodule: 'all' },
      { title: 'Create Admin', href: '/users/create-admin', module: 'users', submodule: 'all', action: 'create' },
      { title: 'Create Sales User', href: '/users/create-sales', module: 'users', submodule: 'all', action: 'create' },
      { title: 'Create Support User', href: '/users/create-support', module: 'users', submodule: 'all', action: 'create' },
      { title: 'Teams & Departments', href: '/users/teams', module: 'users', submodule: 'teams' },
      { title: 'Roles & Permissions', href: '/users/roles-permissions', module: 'users', submodule: 'permissions' },
    ],
  },
  {
    title: 'Sales',
    icon: Briefcase,
    module: 'leads',
    children: [
      { title: 'Leads Hub', href: '/leads', module: 'leads', submodule: 'all' },
      { title: 'Opportunities', href: '/opportunities', module: 'opportunities', submodule: 'all' },
      { title: 'Quotations', href: '/quotations', module: 'quotations', submodule: 'all' },
      { title: 'Customers', href: '/customers', module: 'customers', submodule: 'all' },
      { title: 'Follow-ups', href: '/follow-ups', module: 'followups', submodule: 'all' },
    ],
  },
  {
    title: 'Calling & IVR',
    icon: PhoneCall,
    module: 'calling',
    children: [
      { title: 'Live Calls & Monitor', href: '/calling/live', module: 'calling', submodule: 'history' },
      { title: 'Call Logs Hub', href: '/calling/inbound', module: 'calling', submodule: 'history' },
      { title: 'Incoming Call Tracker', href: '/calling/callers', module: 'calling', submodule: 'history' },
      { title: 'All Call History', href: '/calling/history', module: 'calling', submodule: 'history' },
      { title: 'Call Recordings', href: '/calling/recordings', module: 'calling', submodule: 'recordings' },
      { title: 'Click-to-Call & Masking', href: '/calling/click-to-call', module: 'calling', submodule: 'click-to-call' },
      { title: 'Automatic Dialer', href: '/calling/dialer', module: 'calling', submodule: 'campaigns' },
      { title: 'Dialer & Campaigns', href: '/calling/campaigns', module: 'calling', submodule: 'campaigns' },
      { title: 'IVR Studio & Routing', href: '/calling/ivr-studio', module: 'calling', submodule: 'ivr-settings' },
      { title: 'Agents & Live Report', href: '/calling/agents', module: 'calling', submodule: 'agents' },
      { title: 'IVR Webhooks & API', href: '/calling/ivr-settings', module: 'calling', submodule: 'ivr-settings' },
    ],
  },
  {
    title: 'Follow-ups & Tasks',
    icon: CalendarCheck,
    module: 'followups',
    children: [
      { title: 'My Tasks', href: '/follow-ups', module: 'followups', submodule: 'all' },
      { title: "Today's Follow-ups", href: '/follow-ups/today', module: 'followups', submodule: 'all' },
      { title: 'Upcoming Follow-ups', href: '/follow-ups/upcoming', module: 'followups', submodule: 'all' },
      { title: 'Overdue Tasks', href: '/follow-ups/overdue', module: 'followups', submodule: 'all' },
      { title: 'Completed Tasks', href: '/follow-ups/completed', module: 'followups', submodule: 'all' },
    ],
  },
  {
    title: 'Customer Management',
    icon: UserCheck,
    module: 'customers',
    children: [
      { title: 'All Customers', href: '/customers', module: 'customers', submodule: 'all' },
      { title: 'Client 360 View', href: '/contact-360', module: 'customers', submodule: 'all' },
    ],
  },
  {
    title: 'Support',
    icon: Headphones,
    module: 'tickets',
    children: [
      { title: 'Tickets Hub', href: '/tickets', module: 'tickets', submodule: 'all' },
    ],
  },
  {
    title: 'Notifications',
    icon: Bell,
    module: 'notifications',
    children: [
      { title: 'All Notifications', href: '/notifications', module: 'notifications' },
      { title: 'Unread Notifications', href: '/notifications/unread', module: 'notifications' },
      { title: 'Notification Settings', href: '/notifications/settings', module: 'notifications' },
    ],
  },
  {
    title: 'Automation',
    icon: Cpu,
    module: 'automation',
    children: [
      { title: 'Workflow Rules', href: '/automation/workflows', module: 'automation', submodule: 'workflows' },
      { title: 'Auto Assignment', href: '/automation/auto-assignment', module: 'automation', submodule: 'workflows' },
      { title: 'Reminder Rules', href: '/automation/reminders', module: 'automation', submodule: 'workflows' },
      { title: 'Escalation Rules', href: '/automation/escalations', module: 'automation', submodule: 'workflows' },
    ],
  },
  {
    title: 'Reports & Analytics',
    icon: BarChart3,
    module: 'reports',
    children: [
      { title: 'Lead Reports', href: '/reports/leads', module: 'reports', submodule: 'leads' },
      { title: 'Sales Reports', href: '/reports/sales', module: 'reports', submodule: 'sales' },
      { title: 'Calling Reports', href: '/reports/calling', module: 'reports', submodule: 'calling' },
      { title: 'Campaign Reports', href: '/reports/campaigns', module: 'reports', submodule: 'calling' },
      { title: 'Follow-up Reports', href: '/reports/follow-ups', module: 'reports', submodule: 'calling' },
      { title: 'Support Reports', href: '/reports/support', module: 'reports', submodule: 'support' },
      { title: 'Employee Performance', href: '/reports/performance', module: 'reports', submodule: 'performance' },
    ],
  },
  {
    title: 'Activity & Audit Logs',
    icon: History,
    module: 'audit',
    children: [
      { title: 'Employee Activities', href: '/activity-logs/employees', module: 'audit', submodule: 'all' },
      { title: 'Login History', href: '/activity-logs/login-history', module: 'users', submodule: 'activity' },
      { title: 'System Audit Logs', href: '/activity-logs/audit', module: 'audit', submodule: 'all' },
    ],
  },
  {
    title: 'Settings',
    icon: Settings,
    module: 'settings',
    children: [
      { title: 'General Settings', href: '/settings/general', module: 'settings', submodule: 'general' },
      { title: 'Company Settings', href: '/settings/company', module: 'settings', submodule: 'company' },
      { title: 'Working Hours', href: '/settings/working-hours', module: 'settings', submodule: 'general' },
      { title: 'Notification Settings', href: '/settings/notifications', module: 'settings', submodule: 'general' },
      { title: 'Calling Settings', href: '/settings/calling', module: 'settings', submodule: 'calling' },
      { title: 'Email Settings', href: '/settings/email', module: 'settings', submodule: 'general' },
      { title: 'Theme Settings', href: '/settings/theme', module: 'settings', submodule: 'general' },
    ],
  },
];

interface SidebarProps {
  isOpen: boolean;
  isCollapsed?: boolean;
  onClose: () => void;
  onExpand?: () => void;
}

export function Sidebar({ isOpen, isCollapsed = false, onClose, onExpand }: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get('tab');
  const { hasPermission, user } = useAuth();
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({
    Dashboard: true,
    Sales: true,
    'Calling & IVR': true,
    Support: true,
  });

  // Auto-expand the active section based on current pathname
  useEffect(() => {
    menuItems.forEach((item) => {
      if (
        item.children?.some((child) => {
          const basePath = child.href.split('?')[0];
          return (
            pathname === child.href ||
            pathname === basePath ||
            (basePath !== '/dashboard' && pathname.startsWith(basePath))
          );
        })
      ) {
        setExpandedModules((prev) => ({
          ...prev,
          [item.title]: true,
        }));
      }
    });
  }, [pathname]);

  const toggleModule = (title: string) => {
    if (isCollapsed && onExpand) {
      onExpand();
      setExpandedModules((prev) => ({
        ...prev,
        [title]: true,
      }));
      return;
    }
    setExpandedModules((prev) => ({
      ...prev,
      [title]: !prev[title],
    }));
  };

  // Filter modules based on permission
  const filteredMenuItems = menuItems
    .map((item) => {
      if (!user) return null;
      if (user.roleName === 'Super Admin') return item;

      if (item.children && item.children.length > 0) {
        const permittedChildren = item.children.filter((child) => {
          if (!child.module) return true;
          if (child.href === '/dashboard') return true;
          return hasPermission(child.module, child.submodule, child.action);
        });

        if (permittedChildren.length === 0) {
          return null;
        }

        return {
          ...item,
          children: permittedChildren,
        };
      }

      if (item.module === 'dashboard' || item.module === 'notifications') return item;
      if (hasPermission(item.module, item.submodule, item.action)) {
        return item;
      }

      return null;
    })
    .filter((item): item is MenuItem => item !== null);

  const initials = user
    ? `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || 'U'
    : 'U';

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs md:hidden transition-opacity duration-300"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 shadow-sm transition-all duration-300 ease-in-out md:static md:translate-x-0 overflow-hidden",
          isOpen ? "translate-x-0" : "-translate-x-full",
          isCollapsed ? "md:w-[74px]" : "w-64"
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-slate-200/80 dark:border-slate-800/80 transition-all duration-300",
            isCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link href="/dashboard" className="group flex items-center gap-2.5 min-w-0">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm font-bold text-sm transition-transform duration-200 group-hover:scale-105">
              CR
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-950" />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="font-bold text-sm tracking-tight text-slate-900 dark:text-white leading-none flex items-center gap-1.5">
                  SalesCRM
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800">
                    PRO
                  </span>
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-1">
                  Enterprise Suite
                </span>
              </div>
            )}
          </Link>

          {/* Mobile Close */}
          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation List */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-1">
          {filteredMenuItems.map((item) => {
            const Icon = item.icon;
            const isExpanded = !!expandedModules[item.title];
            const hasChildren = item.children && item.children.length > 0;

            const isChildActive =
              hasChildren &&
              item.children?.some((child) => {
                const basePath = child.href.split('?')[0];
                return (
                  pathname === child.href ||
                  pathname === basePath ||
                  (basePath !== '/dashboard' && pathname.startsWith(basePath))
                );
              });

            return (
              <div key={item.title} className="mb-0.5">
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => toggleModule(item.title)}
                    title={isCollapsed ? item.title : undefined}
                    className={cn(
                      "group flex w-full items-center rounded-xl py-2 text-xs font-semibold tracking-wide transition-all duration-200",
                      isCollapsed ? "justify-center px-2" : "justify-between px-2.5",
                      isChildActive
                        ? "bg-indigo-50/90 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all duration-200",
                          isChildActive
                            ? "bg-indigo-600 text-white shadow-xs"
                            : "bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:group-hover:bg-indigo-950 dark:group-hover:text-indigo-400"
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      {!isCollapsed && (
                        <span className="truncate group-hover:translate-x-0.5 transition-transform duration-200">
                          {item.title}
                        </span>
                      )}
                    </div>
                    {!isCollapsed && (
                      <ChevronRight
                        className={cn(
                          "h-3.5 w-3.5 opacity-60 transition-transform duration-200 shrink-0",
                          isExpanded && "rotate-90 text-indigo-600 dark:text-indigo-400 opacity-100"
                        )}
                      />
                    )}
                  </button>
                ) : (
                  <Link
                    href={item.href || '#'}
                    onClick={() => {
                      if (window.innerWidth < 768) onClose();
                    }}
                    title={isCollapsed ? item.title : undefined}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-xl py-2 text-xs font-semibold tracking-wide transition-all duration-200",
                      isCollapsed ? "justify-center px-2" : "px-2.5",
                      pathname === item.href
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100"
                    )}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-900">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    {!isCollapsed && <span className="truncate">{item.title}</span>}
                  </Link>
                )}

                {/* Smooth Animated Submenu items */}
                {hasChildren && !isCollapsed && (
                  <div
                    className={cn(
                      "grid transition-all duration-250 ease-in-out",
                      isExpanded ? "grid-rows-[1fr] opacity-100 mt-1" : "grid-rows-[0fr] opacity-0"
                    )}
                  >
                    <div className="overflow-hidden">
                      <div className="ml-5 pl-3 border-l border-slate-200 dark:border-slate-800 space-y-0.5 py-0.5">
                        {item.children?.map((child) => {
                          const childParts = child.href.split('?tab=');
                          const childBase = childParts[0];
                          const childTab = childParts[1];

                          const isHub = ['/leads', '/tickets', '/calling/inbound'].includes(childBase);
                          let isActive = false;
                          if (childTab) {
                            isActive = pathname === childBase && currentTab === childTab;
                          } else if (isHub) {
                            isActive =
                              pathname === childBase ||
                              (childBase === '/calling/inbound' &&
                                ['/calling/inbound', '/calling/outbound', '/calling/missed'].includes(pathname));
                          } else {
                            isActive = pathname === childBase;
                          }

                          return (
                            <Link
                              key={child.href}
                              href={child.href}
                              onClick={() => {
                                if (window.innerWidth < 768) onClose();
                              }}
                              className={cn(
                                "group/sub relative flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all duration-150",
                                isActive
                                  ? "bg-indigo-600 text-white font-semibold shadow-xs"
                                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100 hover:translate-x-0.5"
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full shrink-0 transition-all duration-150",
                                  isActive
                                    ? "bg-white scale-110"
                                    : "bg-slate-300 dark:bg-slate-700 group-hover/sub:bg-indigo-500 group-hover/sub:scale-110"
                                )}
                              />
                              <span className="truncate">{child.title}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Bottom User Profile Card */}
        <div className="border-t border-slate-200/80 dark:border-slate-800/80 p-3 bg-slate-50/70 dark:bg-slate-900/40">
          <Link
            href="/settings/general"
            className={cn(
              "group flex items-center gap-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100/80 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 p-2 transition-all duration-200 shadow-2xs",
              isCollapsed && "justify-center p-1.5"
            )}
            title={`${user?.fullName || `${user?.firstName} ${user?.lastName}`} (${user?.roleName})`}
          >
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white font-bold text-xs">
              {initials}
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 animate-pulse" />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {user?.fullName || `${user?.firstName} ${user?.lastName}`}
                </span>
                <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium capitalize truncate">
                  {user?.roleName || 'Employee'}
                </span>
              </div>
            )}
          </Link>
        </div>
      </aside>
    </>
  );
}
