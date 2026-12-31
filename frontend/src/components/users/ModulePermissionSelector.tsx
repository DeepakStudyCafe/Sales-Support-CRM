"use client";

import React, { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Briefcase,
  Users,
  PhoneCall,
  CalendarCheck,
  Headphones,
  Cpu,
  BarChart3,
  Settings,
  Shield,
  Lock,
  MonitorPlay,
  Rocket,
  CreditCard,
  MonitorSmartphone,
  FileSpreadsheet,
  Handshake,
  FileText,
  TrendingUp,
  History,
  LayoutDashboard,
  RefreshCw,
  Bell,
  Link2,
} from 'lucide-react';

export interface PermissionCatalogItem {
  id: string;
  module: string;
  submodule: string | null;
  action: string;
  description?: string | null;
}

const MODULE_UI_META: Record<string, { name: string; description: string; icon: React.ElementType }> = {
  dashboard: {
    name: 'Dashboard & Overview',
    description: 'Overview dashboard, Client 360 Explorer, and role dashboards',
    icon: LayoutDashboard,
  },
  demos: {
    name: 'Demo Status',
    description: 'Schedule demos, upload Excel, and view demo analytics',
    icon: MonitorPlay,
  },
  'external-users': {
    name: 'User Management (AC)',
    description: 'AutomationCafe user directory, plans, and scan quotas',
    icon: Users,
  },
  'all-payments-logs': {
    name: 'All Payments Logs',
    description: 'View live Razorpay payment logs and export records',
    icon: CreditCard,
  },
  'custom-payment-links': {
    name: 'Custom Payment Links',
    description: 'Generate, track, and cancel external custom payment links',
    icon: Link2,
  },
  leads: {
    name: 'Sales — Leads Hub',
    description: 'Manage sales leads, pipelines, and Excel import/export',
    icon: Briefcase,
  },
  opportunities: {
    name: 'Sales — Opportunities',
    description: 'Track active sales deals and revenue forecasts',
    icon: TrendingUp,
  },
  quotations: {
    name: 'Sales — Quotations',
    description: 'Create and track client price quotations',
    icon: FileText,
  },
  customers: {
    name: 'Customer Management',
    description: 'All Customers and Client 360 View',
    icon: Users,
  },
  followups: {
    name: 'Sales — Follow-ups',
    description: 'Sales callbacks and lead follow-up scheduling',
    icon: CalendarCheck,
  },
  calling: {
    name: 'Calling & IVR',
    description: 'Live calls, incoming/outgoing history, recordings, and IVR',
    icon: PhoneCall,
  },
  tickets: {
    name: 'Support Management',
    description: 'Handle support tickets, SLA timers, and escalations',
    icon: Headphones,
  },
  future_updates: {
    name: 'Future Updates',
    description: 'Track upcoming tools and website feature roadmap',
    icon: Rocket,
  },
  users: {
    name: 'Employees Management',
    description: 'All Agents, Create Agent, and Teams & Departments',
    icon: Users,
  },
  'external-devices': {
    name: 'Device Management',
    description: 'Manage registered desktop/remote user devices',
    icon: MonitorSmartphone,
  },
  'tally-enquire': {
    name: 'Tally Enquire',
    description: 'Manage Tally partner inquiries and response notes',
    icon: FileSpreadsheet,
  },
  'partner-enquire': {
    name: 'Partner Enquire',
    description: 'Manage partner program inquiries and outreach',
    icon: Handshake,
  },
  'task-tracker': {
    name: 'Task Tracker',
    description: 'All Task, Today, Upcoming, Overdue & Completed internal team tasks',
    icon: CalendarCheck,
  },
  notifications: {
    name: 'Notifications',
    description: 'All Notifications, Unread alerts, and Notification Settings',
    icon: Bell,
  },
  automation: {
    name: 'Automation',
    description: 'Workflow rules, auto assignment, reminders, and escalations',
    icon: Cpu,
  },
  reports: {
    name: 'Reports & Analytics',
    description: 'Lead, sales, calling, campaign, support & performance reports',
    icon: BarChart3,
  },
  audit: {
    name: 'Activity & Audit Logs',
    description: 'Employee activities, login history, and system audit logs',
    icon: History,
  },
  settings: {
    name: 'Settings',
    description: 'General, company, working hours, calling, email & theme settings',
    icon: Settings,
  },
};

const MODULE_SORT_ORDER = Object.keys(MODULE_UI_META);

function formatModuleTitle(mod: string): string {
  if (MODULE_UI_META[mod]) return MODULE_UI_META[mod].name;
  return mod.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface ModulePermissionSelectorProps {
  permissionsCatalog: PermissionCatalogItem[];
  defaultPermissionIds: string[];
  selectedPermissionIds: string[];
  onChange: (permissionIds: string[]) => void;
  roleName: string;
  isLoading?: boolean;
  readOnly?: boolean;
}

export function ModulePermissionSelector({
  permissionsCatalog,
  defaultPermissionIds,
  selectedPermissionIds,
  onChange,
  roleName,
  isLoading = false,
  readOnly = false,
}: ModulePermissionSelectorProps) {
  const selectedSet = useMemo(() => new Set(selectedPermissionIds), [selectedPermissionIds]);
  const defaultSet = useMemo(() => new Set(defaultPermissionIds), [defaultPermissionIds]);

  const nonDeleteCatalog = useMemo(
    () => permissionsCatalog.filter((p) => p.action !== 'delete'),
    [permissionsCatalog]
  );

  // Dynamically group DB permissions into clean module cards
  const moduleCards = useMemo(() => {
    const map = new Map<string, PermissionCatalogItem[]>();
    for (const p of nonDeleteCatalog) {
      const list = map.get(p.module) || [];
      list.push(p);
      map.set(p.module, list);
    }

    return Array.from(map.keys())
      .sort((a, b) => {
        const ia = MODULE_SORT_ORDER.indexOf(a);
        const ib = MODULE_SORT_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      })
      .map((mod) => {
        const perms = map.get(mod)!;
        const meta = MODULE_UI_META[mod];
        const permIds = perms.map((p) => p.id);
        const isSelected = permIds.some((id) => selectedSet.has(id));
        const isDefault = permIds.some((id) => defaultSet.has(id));
        return {
          id: mod,
          name: formatModuleTitle(mod),
          description:
            meta?.description ||
            perms.find((p) => p.description)?.description ||
            `Access to ${formatModuleTitle(mod)} module`,
          icon: meta?.icon || Shield,
          permIds,
          isSelected,
          isDefault,
        };
      });
  }, [nonDeleteCatalog, selectedSet, defaultSet]);

  const selectedModulesCount = moduleCards.filter((m) => m.isSelected).length;

  const toggleModule = (permIds: string[], currentlySelected: boolean) => {
    if (readOnly) return;
    const next = new Set(selectedSet);
    for (const id of permIds) {
      if (currentlySelected) next.delete(id);
      else next.add(id);
    }
    onChange(Array.from(next));
  };

  const selectAll = () => {
    if (readOnly) return;
    onChange(nonDeleteCatalog.map((p) => p.id));
  };

  const selectDefaults = () => {
    if (readOnly) return;
    onChange([...defaultPermissionIds]);
  };

  const clearAll = () => {
    if (readOnly) return;
    onChange([]);
  };

  return (
    <div className="space-y-3 pt-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-2.5">
        <div>
          <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <Shield className="h-4 w-4 text-primary" /> Module Access Permissions ({selectedModulesCount} of {moduleCards.length} enabled)
          </Label>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Default modules for <strong>{roleName}</strong> are pre-selected from database. Enable any extra modules below.
          </p>
        </div>

        {!readOnly && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={selectDefaults}
              className="text-[11px] font-semibold text-primary hover:underline"
            >
              Reset to {roleName} Defaults
            </button>
            <span className="text-muted-foreground">•</span>
            <button
              type="button"
              onClick={selectAll}
              className="text-[11px] font-semibold text-foreground hover:underline"
            >
              Select All
            </button>
            <span className="text-muted-foreground">•</span>
            <button
              type="button"
              onClick={clearAll}
              className="text-[11px] font-semibold text-destructive hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground border rounded-lg">
          <RefreshCw className="h-4 w-4 animate-spin text-primary" />
          Loading module permissions...
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {moduleCards.map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.id}
                onClick={() => toggleModule(mod.permIds, mod.isSelected)}
                className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left cursor-pointer transition-all ${
                  mod.isSelected
                    ? 'border-primary/70 bg-primary/5 text-foreground shadow-2xs'
                    : 'border-border bg-card hover:bg-muted/30 text-muted-foreground opacity-80'
                }`}
              >
                <input
                  type="checkbox"
                  checked={mod.isSelected}
                  disabled={readOnly}
                  onChange={() => {}}
                  className="rounded mt-0.5 text-primary h-3.5 w-3.5 shrink-0"
                />
                <div className="space-y-0.5 flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${mod.isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                      <span className={`text-xs font-semibold truncate ${mod.isSelected ? 'text-foreground' : ''}`}>
                        {mod.name}
                      </span>
                    </div>
                    {mod.isDefault ? (
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4 shrink-0">
                        Default
                      </Badge>
                    ) : mod.isSelected ? (
                      <Badge className="text-[9px] px-1.5 py-0 h-4 shrink-0 bg-indigo-600 text-white">
                        Extra
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-[10.5px] text-muted-foreground leading-snug line-clamp-2">
                    {mod.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs text-amber-800 dark:text-amber-300">
        <Lock className="h-4 w-4 shrink-0 text-amber-600" />
        <span>
          <strong>Security Policy:</strong> Delete permissions across all CRM modules remain permanently restricted to Super Admin only.
        </span>
      </div>
    </div>
  );
}
