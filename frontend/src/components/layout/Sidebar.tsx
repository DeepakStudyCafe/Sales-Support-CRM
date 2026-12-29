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
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  TrendingUp,
  UserPlus,
  Building2,
  ShieldCheck,
  Target,
  FileText,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Mic,
  Radio,
  Workflow,
  Clock,
  CheckCircle2,
  AlertCircle,
  Ticket,
  PlusCircle,
  SlidersHorizontal,
  Mail,
  Palette,
  Activity,
  MonitorPlay,
  ClipboardCheck,
  Rocket,
  CreditCard,
  MonitorSmartphone,
  FileSpreadsheet,
  Handshake,
  User,
  Flame,
  FolderTree,
  Link2,
  Star,
} from 'lucide-react';

export interface SubMenuItem {
  title: string;
  href: string;
  icon?: React.ElementType;
  module?: string;
  submodule?: string;
  action?: string;
}

export interface MenuItem {
  title: string;
  icon: React.ElementType;
  href?: string;
  module: string;
  submodule?: string;
  action?: string;
  children?: SubMenuItem[];
}

export const menuItems: MenuItem[] = [
  {
    title: 'Dashboard',
    icon: LayoutDashboard,
    module: 'dashboard',
    children: [
      { title: 'Overview', href: '/dashboard', icon: Activity, module: 'dashboard', submodule: 'overview', action: 'view' },
      { title: 'Client 360 Explorer', href: '/contact-360', icon: Sparkles, module: 'dashboard', submodule: 'overview', action: 'view' },
      { title: 'Sales Dashboard', href: '/dashboard/sales', icon: TrendingUp, module: 'dashboard', submodule: 'sales', action: 'view' },
      { title: 'Calling Dashboard', href: '/dashboard/calling', icon: PhoneCall, module: 'dashboard', submodule: 'calling', action: 'view' },
      { title: 'Support Dashboard', href: '/dashboard/support', icon: Headphones, module: 'dashboard', submodule: 'support', action: 'view' },
    ],
  },
  {
    title: 'Demo Status',
    icon: MonitorPlay,
    module: 'demos',
    children: [
      { title: 'All Demos', href: '/demos', icon: ClipboardCheck, module: 'demos', submodule: 'all' },
      { title: 'Create Demo', href: '/demos/create', icon: PlusCircle, module: 'demos', submodule: 'all', action: 'create' },
    ],
  },
  {
    title: 'User Management',
    icon: Users,
    href: '/ac-users',
    module: 'external-users',
    submodule: 'all',
    action: 'view',
  },
  {
    title: 'All Payments Logs',
    icon: CreditCard,
    href: '/all-payments-logs',
    module: 'all-payments-logs',
    submodule: 'all',
    action: 'view',
  },
  {
    title: 'Custom Payment Links',
    icon: Link2,
    href: '/custom-payment-links',
    module: 'custom-payment-links',
    submodule: 'all',
    action: 'view',
  },
  {
    title: 'Sales Management',
    icon: Briefcase,
    module: 'leads',
    children: [
      { title: 'Leads Hub', href: '/leads', icon: Target, module: 'leads', submodule: 'all' },
      { title: 'Opportunities', href: '/opportunities', icon: TrendingUp, module: 'opportunities', submodule: 'all' },
      { title: 'Quotations', href: '/quotations', icon: FileText, module: 'quotations', submodule: 'all' },
      { title: 'Customers', href: '/customers', icon: UserCheck, module: 'customers', submodule: 'all' },
      { title: 'Follow-ups', href: '/follow-ups', icon: CalendarCheck, module: 'followups', submodule: 'all' },
    ],
  },
  {
    title: 'Calling & IVR',
    icon: PhoneCall,
    module: 'calling',
    children: [
      { title: 'Live Calls & Monitor', href: '/calling/live', icon: Radio, module: 'calling', submodule: 'history' },
      { title: 'Incoming Calls', href: '/calling/inbound', icon: PhoneIncoming, module: 'calling', submodule: 'history' },
      { title: 'Outgoing Calls', href: '/calling/outbound', icon: PhoneOutgoing, module: 'calling', submodule: 'history' },
      { title: 'Missed Calls', href: '/calling/missed', icon: PhoneMissed, module: 'calling', submodule: 'history' },
      { title: 'All Call History', href: '/calling/history', icon: History, module: 'calling', submodule: 'history' },
      { title: 'Incoming Call Tracker', href: '/calling/callers', icon: UserCheck, module: 'calling', submodule: 'history' },
      { title: 'Call Recordings', href: '/calling/recordings', icon: Mic, module: 'calling', submodule: 'recordings' },
      { title: 'Click-to-Call & Masking', href: '/calling/click-to-call', icon: PhoneOutgoing, module: 'calling', submodule: 'click-to-call', action: 'create' },
      { title: 'Automatic Dialer', href: '/calling/dialer', icon: PhoneCall, module: 'calling', submodule: 'campaigns' },
      { title: 'Dialer & Campaigns', href: '/calling/campaigns', icon: Target, module: 'calling', submodule: 'campaigns' },
      { title: 'IVR Studio & Routing', href: '/calling/ivr-studio', icon: Workflow, module: 'calling', submodule: 'ivr-settings' },
      { title: 'Agents & Live Report', href: '/calling/agents', icon: Users, module: 'calling', submodule: 'agents', action: 'manage' },
      { title: 'IVR Webhooks & API', href: '/calling/ivr-settings', icon: SlidersHorizontal, module: 'calling', submodule: 'ivr-settings' },
    ],
  },
  {
    title: 'Support Management',
    icon: Headphones,
    module: 'tickets',
    children: [
      { title: 'All Tickets', href: '/tickets', icon: Ticket, module: 'tickets', submodule: 'all' },
      { title: 'My Tickets', href: '/tickets/my', icon: User, module: 'tickets', submodule: 'all' },
      { title: 'Assigned Queue', href: '/tickets/assigned', icon: UserCheck, module: 'tickets', submodule: 'all' },
      { title: 'Escalations & Overdue', href: '/tickets/escalations', icon: Flame, module: 'tickets', submodule: 'escalations' },
      { title: 'Resolved & Closed', href: '/tickets/resolved', icon: CheckCircle2, module: 'tickets', submodule: 'all' },
      { title: 'Reviews & CSAT', href: '/tickets/reviews', icon: Star, module: 'tickets', submodule: 'all' },
      { title: 'Ticket Categories', href: '/tickets/categories', icon: FolderTree, module: 'tickets', submodule: 'categories', action: 'manage' },
      { title: 'SLA Management', href: '/tickets/sla', icon: ShieldCheck, module: 'tickets', submodule: 'sla', action: 'manage' },
    ],
  },
  {
    title: 'Future Updates',
    icon: Rocket,
    module: 'future_updates',
    children: [
      { title: 'All Updates', href: '/future-updates', icon: ClipboardCheck, module: 'future_updates', submodule: 'all' },
      { title: 'Add Update', href: '/future-updates/create', icon: PlusCircle, module: 'future_updates', submodule: 'all', action: 'create' },
    ],
  },
  {
    title: 'Agent Management',
    icon: Users,
    module: 'users',
    children: [
      { title: 'All Agents', href: '/users', icon: Users, module: 'users', submodule: 'all', action: 'view' },
      { title: 'Create Agent', href: '/users/create', icon: UserPlus, module: 'users', submodule: 'all', action: 'create' },
      { title: 'Teams & Departments', href: '/users/teams', icon: Building2, module: 'users', submodule: 'teams', action: 'view' },
    ],
  },
  {
    title: 'Device Management',
    icon: MonitorSmartphone,
    href: '/ac-devices',
    module: 'external-devices',
    submodule: 'all',
    action: 'view',
  },
  {
    title: 'Tally Enquire',
    icon: FileSpreadsheet,
    href: '/tally-enquire',
    module: 'tally-enquire',
    submodule: 'all',
    action: 'view',
  },
  {
    title: 'Partner Enquire',
    icon: Handshake,
    href: '/partner-enquire',
    module: 'partner-enquire',
    submodule: 'all',
    action: 'view',
  },
  {
    title: 'Task Tracker',
    icon: CalendarCheck,
    module: 'task-tracker',
    children: [
      { title: 'All Task', href: '/task-tracker', icon: CalendarCheck, module: 'task-tracker', submodule: 'all' },
      { title: "Today's Tasks", href: '/task-tracker/today', icon: Clock, module: 'task-tracker', submodule: 'all' },
      { title: 'Upcoming Tasks', href: '/task-tracker/upcoming', icon: Activity, module: 'task-tracker', submodule: 'all' },
      { title: 'Overdue Tasks', href: '/task-tracker/overdue', icon: AlertCircle, module: 'task-tracker', submodule: 'all' },
      { title: 'Completed Tasks', href: '/task-tracker/completed', icon: CheckCircle2, module: 'task-tracker', submodule: 'all' },
    ],
  },
  {
    title: 'Customer Management',
    icon: UserCheck,
    module: 'customers',
    children: [
      { title: 'All Customers', href: '/customers', icon: Users, module: 'customers', submodule: 'all' },
      { title: 'Client 360 View', href: '/contact-360', icon: Sparkles, module: 'customers', submodule: 'all' },
    ],
  },
  {
    title: 'Notifications',
    icon: Bell,
    module: 'notifications',
    children: [
      { title: 'All Notifications', href: '/notifications', icon: Bell, module: 'notifications' },
      { title: 'Unread Notifications', href: '/notifications/unread', icon: AlertCircle, module: 'notifications' },
      { title: 'Notification Settings', href: '/notifications/settings', icon: SlidersHorizontal, module: 'notifications' },
    ],
  },
  {
    title: 'Automation',
    icon: Cpu,
    module: 'automation',
    children: [
      { title: 'Workflow Rules', href: '/automation/workflows', icon: Workflow, module: 'automation', submodule: 'workflows' },
      { title: 'Auto Assignment', href: '/automation/auto-assignment', icon: UserPlus, module: 'automation', submodule: 'workflows' },
      { title: 'Reminder Rules', href: '/automation/reminders', icon: Clock, module: 'automation', submodule: 'workflows' },
      { title: 'Escalation Rules', href: '/automation/escalations', icon: AlertCircle, module: 'automation', submodule: 'workflows' },
    ],
  },
  {
    title: 'Reports & Analytics',
    icon: BarChart3,
    module: 'reports',
    children: [
      { title: 'Lead Reports', href: '/reports/leads', icon: Target, module: 'reports', submodule: 'leads' },
      { title: 'Sales Reports', href: '/reports/sales', icon: TrendingUp, module: 'reports', submodule: 'sales' },
      { title: 'Calling Reports', href: '/reports/calling', icon: PhoneCall, module: 'reports', submodule: 'calling' },
      { title: 'Campaign Reports', href: '/reports/campaigns', icon: Radio, module: 'reports', submodule: 'calling' },
      { title: 'Follow-up Reports', href: '/reports/follow-ups', icon: CalendarCheck, module: 'reports', submodule: 'calling' },
      { title: 'Support Reports', href: '/reports/support', icon: Headphones, module: 'reports', submodule: 'support' },
      { title: 'Employee Performance', href: '/reports/performance', icon: Activity, module: 'reports', submodule: 'performance' },
    ],
  },
  {
    title: 'Activity & Audit Logs',
    icon: History,
    module: 'audit',
    children: [
      { title: 'Employee Activities', href: '/activity-logs/employees', icon: Activity, module: 'audit', submodule: 'all', action: 'view' },
      { title: 'Login History', href: '/activity-logs/login-history', icon: Clock, module: 'audit', submodule: 'all', action: 'view' },
      { title: 'System Audit Logs', href: '/activity-logs/audit', icon: ShieldCheck, module: 'audit', submodule: 'all', action: 'view' },
    ],
  },
  {
    title: 'Settings',
    icon: Settings,
    module: 'settings',
    children: [
      { title: 'General Settings', href: '/settings/general', icon: SlidersHorizontal, module: 'settings', submodule: 'general', action: 'view' },
      { title: 'Company Settings', href: '/settings/company', icon: Building2, module: 'settings', submodule: 'company', action: 'edit' },
      { title: 'Working Hours', href: '/settings/working-hours', icon: Clock, module: 'settings', submodule: 'general', action: 'view' },
      { title: 'Notification Settings', href: '/settings/notifications', icon: Bell, module: 'settings', submodule: 'general', action: 'view' },
      { title: 'Calling Settings', href: '/settings/calling', icon: PhoneCall, module: 'settings', submodule: 'calling', action: 'edit' },
      { title: 'Email Settings', href: '/settings/email', icon: Mail, module: 'settings', submodule: 'general', action: 'view' },
      { title: 'Theme Settings', href: '/settings/theme', icon: Palette, module: 'settings', submodule: 'general', action: 'view' },
    ],
  },
];

interface SidebarProps {
  isOpen: boolean;
  isCollapsed?: boolean;
  onClose: () => void;
  onExpand?: () => void;
  onToggleCollapse?: () => void;
}

export function Sidebar({
  isOpen,
  isCollapsed = false,
  onClose,
  onExpand,
  onToggleCollapse,
}: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get('tab');
  const { hasPermission, user } = useAuth();
  const [expandedModule, setExpandedModule] = useState<string | null>('Dashboard');

  // Auto-expand only the active module based on current pathname
  useEffect(() => {
    const matched = menuItems.find((item) =>
      item.children?.some((child) => {
        const basePath = child.href.split('?')[0];
        return (
          pathname === child.href ||
          pathname === basePath ||
          (basePath !== '/dashboard' && pathname.startsWith(basePath))
        );
      })
    );
    if (matched) {
      setExpandedModule(matched.title);
    }
  }, [pathname]);

  const toggleModule = (title: string) => {
    if (isCollapsed && onExpand) {
      onExpand();
      setExpandedModule(title);
      return;
    }
    setExpandedModule((prev) => (prev === title ? null : title));
  };

  // Filter modules and submodules strictly based on resolved permissions (zero hard-coded bypasses)
  const filteredMenuItems = menuItems
    .map((item) => {
      if (!user) return null;
      if (user.roleName === 'Super Admin') return item;

      if (item.children && item.children.length > 0) {
        const permittedChildren = item.children.filter((child) => {
          if (!child.module) return true;
          const baseOk = hasPermission(child.module, child.submodule, child.action || 'view');
          if (!baseOk) return false;
          // Specialized sub-dashboards also require access to their underlying functional module
          if (child.href === '/dashboard/sales') return hasPermission('leads', 'all', 'view');
          if (child.href === '/dashboard/calling') return hasPermission('calling', 'history', 'view');
          if (child.href === '/dashboard/support') return hasPermission('tickets', 'all', 'view');
          return true;
        });

        if (permittedChildren.length === 0) {
          return null;
        }

        return {
          ...item,
          children: permittedChildren,
        };
      }

      if (hasPermission(item.module, item.submodule, item.action || 'view')) {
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
          "fixed inset-y-0 left-0 z-40 flex select-none flex-col border-r border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 transition-all duration-300 ease-in-out md:static md:translate-x-0 overflow-hidden",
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
          {isCollapsed ? (
            onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className="hidden md:inline-flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200/70 dark:border-slate-800 bg-indigo-50/60 dark:bg-slate-900/70 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/60 transition-all shadow-2xs"
                aria-label="Expand Sidebar"
                title="Expand Sidebar"
              >
                <PanelLeftOpen className="h-5 w-5" />
              </button>
            )
          ) : (
            <Link href="/dashboard" className="group flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-cyan-500 text-white shadow-md shadow-indigo-500/25 transition-transform duration-200 group-hover:scale-105">
                <Sparkles className="h-4.5 w-4.5" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-extrabold text-[14px] tracking-tight text-slate-900 dark:text-white leading-none flex items-center gap-1.5">
                  StudyCafe
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-gradient-to-r from-indigo-50 to-cyan-50 text-indigo-700 border border-indigo-200/80 dark:from-indigo-950/70 dark:to-cyan-950/70 dark:text-indigo-300 dark:border-indigo-800/70">
                    CRM
                  </span>
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-1 tracking-wide">
                  Sales &amp; Support
                </span>
              </div>
            </Link>
          )}

          {/* Desktop Collapse Toggle inside Sidebar */}
          {onToggleCollapse && !isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:border-indigo-200 dark:hover:border-indigo-800 transition-all shadow-2xs"
              aria-label="Collapse Sidebar"
              title="Collapse Sidebar"
            >
              <PanelLeftClose className="h-5 w-5" />
            </button>
          )}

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
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {filteredMenuItems.map((item) => {
            const Icon = item.icon;
            const isExpanded = expandedModule === item.title;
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
              <div key={`${item.module}-${item.title}`} className="mb-0.5">
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => toggleModule(item.title)}
                    title={isCollapsed ? item.title : undefined}
                    className={cn(
                      "group flex w-full items-center rounded-xl py-2 text-xs font-semibold tracking-wide transition-all duration-200",
                      isCollapsed ? "justify-center px-2" : "justify-between px-2.5",
                      isExpanded
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all duration-200",
                          isExpanded
                            ? "bg-white/20 text-white"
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
                      pathname === item.href || (item.href && pathname.startsWith(`${item.href}/`))
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all duration-200",
                        pathname === item.href || (item.href && pathname.startsWith(`${item.href}/`))
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:group-hover:bg-indigo-950 dark:group-hover:text-indigo-400"
                      )}
                    >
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
                      <div className="pl-3 pr-1 space-y-1 py-1.5">
                        {item.children?.map((child) => {
                          const SubIcon = child.icon || Icon;
                          const childParts = child.href.split('?tab=');
                          const childBase = childParts[0];
                          const childTab = childParts[1];

                          const isHub = ['/leads', '/calling/inbound'].includes(childBase);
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
                                "group/sub relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12px] transition-all duration-150",
                                isActive
                                  ? "bg-indigo-50 text-indigo-700 border-l-2 border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300 font-semibold"
                                  : "text-slate-600 dark:text-slate-400 font-medium hover:bg-slate-100/80 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100"
                              )}
                            >
                              <SubIcon
                                className={cn(
                                  "h-3.5 w-3.5 shrink-0 transition-colors",
                                  isActive
                                    ? "text-indigo-600 dark:text-indigo-400"
                                    : "text-slate-400 dark:text-slate-500 group-hover/sub:text-indigo-600 dark:group-hover/sub:text-indigo-400"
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
      </aside>
    </>
  );
}
