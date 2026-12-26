"use client";

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AccessRestrictedCard } from '@/components/external/AccessRestrictedCard';
import { copyToClipboard, formatIstDateTimeParts } from '@/components/external/externalFormat';
import { useAuth } from '@/contexts/AuthContext';
import { usePersistedTableScroll, useUrlPageState } from '@/hooks/useUrlPageState';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  MonitorSmartphone,
  Users,
  CalendarCheck,
  TrendingUp,
  Search,
  X,
  Download,
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Server,
  Monitor,
  Globe,
  Layers,
  ChevronLeft,
  ChevronRight,
  Loader2,
  User as UserIcon,
} from 'lucide-react';

interface ExternalDeviceRecord {
  DeviceID: string | number;
  UserID: string | number;
  HardwareID?: string | null;
  DeviceName?: string | null;
  DeviceType?: 'Server' | 'Client' | 'Remote' | string | null;
  ServerUrl?: string | null;
  LastSeenUtc?: string | null;
  AddedAt?: string | null;
  AppVersion?: string | null;
  FullName?: string | null;
  Email?: string | null;
  Mobile?: string | null;
  AllowedDeviceLimit?: number | null;
  UserIsActive?: boolean | number | null;
  UserDeviceCount?: number | null;
}

interface DeviceStatsData {
  summary: {
    TotalDevices: number;
    UniqueUsers: number;
    RegisteredToday: number;
    RegisteredThisWeek: number;
  };
  topVersions: Array<{ AppVersion: string; Count: number; UserCount: number }>;
  distinctVersions: string[];
}

function DeviceRoleBadge({ type }: { type?: string | null }) {
  const t = String(type || 'Client');
  const cls =
    t === 'Server'
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800'
      : t === 'Remote'
        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  const Icon = t === 'Server' ? Server : t === 'Remote' ? Globe : Monitor;

  return (
    <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold', cls)}>
      <Icon className="h-3 w-3" />
      {t}
    </span>
  );
}

function DevicesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlUserId = searchParams.get('userId') || '';

  const { user, isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('external-devices', 'all', 'view');
  const canEdit = hasPermission('external-devices', 'all', 'edit');
  const canExport = hasPermission('external-devices', 'all', 'export');
  const canDelete = user?.roleName === 'Super Admin' || hasPermission('external-devices', 'all', 'delete');

  const [devices, setDevices] = useState<ExternalDeviceRecord[]>([]);
  const [stats, setStats] = useState<DeviceStatsData | null>(null);
  const { pagination, setPagination, urlReady } = useUrlPageState(20, 'pageSize');
  const page = pagination.page;
  const pageSize = pagination.limit;
  const setPage = useCallback(
    (val: number | ((p: number) => number)) =>
      setPagination((prev) => ({
        ...prev,
        page: typeof val === 'function' ? val(prev.page) : val,
      })),
    [setPagination]
  );
  const setPageSize = useCallback(
    (val: number) => setPagination((prev) => ({ ...prev, limit: val })),
    [setPagination]
  );
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalRecords, setTotalRecords] = useState<number>(0);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [appVersionFilter, setAppVersionFilter] = useState<string>('all');
  const [deviceTypeFilter, setDeviceTypeFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  // Versions breakdown drawer
  const [showVersionsPanel, setShowVersionsPanel] = useState<boolean>(false);
  const [versionsData, setVersionsData] = useState<any>(null);
  const [versionsLoading, setVersionsLoading] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExternalDeviceRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const tableScrollRef = usePersistedTableScroll('ac-devices', page, !isLoading && devices.length > 0);

  const fetchStats = useCallback(async () => {
    if (authLoading || !canView) return;
    try {
      const res = await api.get('/external-devices/stats');
      if (res.data?.success && res.data?.data) {
        setStats(res.data.data);
      }
    } catch {
      // Non-fatal
    }
  }, [authLoading, canView]);

  const fetchDevices = useCallback(async (opts?: { silent?: boolean }) => {
    if (authLoading || !canView || !urlReady) return;
    if (!opts?.silent) setIsLoading(true);
    try {
      const params: Record<string, any> = { page, pageSize };
      if (appliedSearch.trim()) params.search = appliedSearch.trim();
      if (appVersionFilter !== 'all') params.appVersion = appVersionFilter;
      if (deviceTypeFilter !== 'all') params.deviceType = deviceTypeFilter;
      if (urlUserId.trim()) params.userId = urlUserId.trim();
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/external-devices', { params });
      if (res.data?.success) {
        setDevices(Array.isArray(res.data.data) ? res.data.data : []);
        const pg = res.data.pagination || {};
        setTotalRecords(Number(pg.total ?? 0));
        setTotalPages(Math.max(1, Number(pg.totalPages ?? 1)));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load devices');
    } finally {
      if (!opts?.silent) setIsLoading(false);
    }
  }, [authLoading, canView, urlReady, page, pageSize, appliedSearch, appVersionFilter, deviceTypeFilter, urlUserId, dateFrom, dateTo]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  const fetchVersionsBreakdown = useCallback(async () => {
    if (!canView) return;
    setVersionsLoading(true);
    try {
      const params: Record<string, any> = {};
      if (appVersionFilter !== 'all') params.appVersion = appVersionFilter;
      if (appliedSearch.trim()) params.search = appliedSearch.trim();
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      const res = await api.get('/external-devices/versions', { params });
      if (res.data?.success) {
        setVersionsData(res.data.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load app version analytics');
    } finally {
      setVersionsLoading(false);
    }
  }, [canView, appVersionFilter, appliedSearch, dateFrom, dateTo]);

  useEffect(() => {
    if (showVersionsPanel) {
      fetchVersionsBreakdown();
    }
  }, [showVersionsPanel, fetchVersionsBreakdown]);

  const handleCopy = async (text: string | null | undefined, key: string, label: string) => {
    if (await copyToClipboard(text)) {
      setCopiedKey(key);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    }
  };

  const handleRoleChange = async (device: ExternalDeviceRecord, newType: 'Server' | 'Client' | 'Remote') => {
    if (!canEdit) return;
    const idStr = String(device.DeviceID);
    setUpdatingRoleId(idStr);
    try {
      const res = await api.patch(`/external-devices/${idStr}/type`, { deviceType: newType });
      toast.success(res.data?.message || `Device role updated to ${newType}`);
      await fetchDevices({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update device role');
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/external-devices/${deleteTarget.DeviceID}`);
      toast.success('Device unlinked successfully');
      setDeleteTarget(null);
      await Promise.all([fetchDevices({ silent: true }), fetchStats()]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to unlink device');
    }
  };

  const handleExportExcel = async () => {
    if (!canExport || isExporting) return;
    setIsExporting(true);
    try {
      const params: Record<string, any> = {};
      if (appliedSearch.trim()) params.search = appliedSearch.trim();
      if (appVersionFilter !== 'all') params.appVersion = appVersionFilter;
      if (deviceTypeFilter !== 'all') params.deviceType = deviceTypeFilter;
      if (urlUserId.trim()) params.userId = urlUserId.trim();
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/external-devices/export', { params });
      const rows: ExternalDeviceRecord[] = Array.isArray(res.data?.data) ? res.data.data : [];
      if (rows.length === 0) {
        toast.info('No devices matched your export filters');
        return;
      }

      const sheetRows = rows.map((r) => ({
        'Device ID': r.DeviceID,
        'User ID': r.UserID,
        'User Name': r.FullName || '',
        Email: r.Email || '',
        Mobile: r.Mobile || '',
        'Hardware ID': r.HardwareID || '',
        'Device Name': r.DeviceName || '',
        'Device Type': r.DeviceType || 'Client',
        'App Version': r.AppVersion || '',
        'Last Seen (IST)': r.LastSeenUtc ? formatIstDateTimeParts(r.LastSeenUtc).dateStr : '-',
        'Registered At (IST)': r.AddedAt ? formatIstDateTimeParts(r.AddedAt).dateStr : '-',
      }));

      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Devices');
      XLSX.writeFile(wb, `automationcafe_devices_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Exported ${sheetRows.length} device record(s)`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to export devices');
    } finally {
      setIsExporting(false);
    }
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setAppVersionFilter('all');
    setDeviceTypeFilter('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
    if (urlUserId) router.push('/ac-devices');
  };

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Verifying permissions..." />
      </div>
    );
  }

  if (!canView) {
    return <AccessRestrictedCard moduleLabel="Device Management" />;
  }

  const hasFilters =
    Boolean(appliedSearch.trim()) ||
    appVersionFilter !== 'all' ||
    deviceTypeFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(urlUserId);

  const startRec = totalRecords === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRec = Math.min(page * pageSize, totalRecords);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Device Management"
        subtitle="Manage registered AutomationCafe desktop devices, Server/Client/Remote roles, and app versions"
        breadcrumbs={[{ label: 'Device Management' }]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant={showVersionsPanel ? 'default' : 'outline'}
              size="sm"
              onClick={() => setShowVersionsPanel((v) => !v)}
              className={cn('h-9 gap-1.5 text-xs', showVersionsPanel && 'bg-indigo-600 text-white')}
            >
              <Layers className="h-3.5 w-3.5" />
              Version Breakdown
            </Button>
            {canExport && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                disabled={isExporting}
                className="h-9 gap-1.5 text-xs border-emerald-600/35 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/25"
              >
                {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Export Excel
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                fetchStats();
                fetchDevices();
              }}
              className="h-9 gap-1.5 text-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
              Refresh
            </Button>
          </div>
        }
      />

      {/* Per-user Devices Banner when navigated from User Management */}
      {urlUserId && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 text-xs">
          <div className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-indigo-600" />
            <span>
              Viewing registered devices for User ID <strong className="font-mono">{urlUserId}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link href={`/ac-users/${urlUserId}`}>
              <Button size="sm" variant="outline" className="h-7 text-xs">
                Open User Profile
              </Button>
            </Link>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => router.push('/ac-devices')}
              className="h-7 text-xs text-indigo-700 dark:text-indigo-300"
            >
              Show All Devices
            </Button>
          </div>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Devices"
          value={Number(stats?.summary?.TotalDevices ?? 0).toLocaleString('en-IN')}
          subtext="All registered workstations"
          icon={MonitorSmartphone}
          iconColor="text-indigo-600"
          isLoading={!stats}
        />
        <StatsCard
          title="Unique Users"
          value={Number(stats?.summary?.UniqueUsers ?? 0).toLocaleString('en-IN')}
          subtext="Accounts with linked hardware"
          icon={Users}
          iconColor="text-blue-600"
          isLoading={!stats}
        />
        <StatsCard
          title="Registered Today"
          value={Number(stats?.summary?.RegisteredToday ?? 0).toLocaleString('en-IN')}
          subtext="New devices added today"
          icon={CalendarCheck}
          iconColor="text-emerald-600"
          isLoading={!stats}
        />
        <StatsCard
          title="Registered This Week"
          value={Number(stats?.summary?.RegisteredThisWeek ?? 0).toLocaleString('en-IN')}
          subtext="Last 7 days activations"
          icon={TrendingUp}
          iconColor="text-amber-600"
          isLoading={!stats}
        />
      </div>

      {/* Top App Versions Quick Pills */}
      {stats?.topVersions && stats.topVersions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className="text-[11px] font-semibold text-muted-foreground mr-1">Top Versions:</span>
          {stats.topVersions.slice(0, 8).map((v) => {
            const active = appVersionFilter === v.AppVersion;
            return (
              <button
                key={v.AppVersion}
                type="button"
                onClick={() => {
                  setAppVersionFilter(active ? 'all' : v.AppVersion);
                  setPage(1);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors',
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-card hover:bg-muted/60 text-foreground border-border'
                )}
              >
                <span>{v.AppVersion}</span>
                <span className={cn('text-[10px] tabular-nums', active ? 'text-white/80' : 'text-muted-foreground')}>
                  {v.Count} ({v.UserCount}u)
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Optional App Version Breakdown Drawer */}
      {showVersionsPanel && (
        <Card className="border-slate-200/80 dark:border-slate-800 shadow-none">
          <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-semibold">App Version Telemetry &amp; User Breakdown</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setShowVersionsPanel(false)} className="h-7 px-2 text-xs">
              Close
            </Button>
          </CardHeader>
          <CardContent className="p-4">
            {versionsLoading ? (
              <div className="py-6 flex justify-center">
                <LoadingSpinner text="Loading version telemetry..." />
              </div>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-card border-b text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2 px-3 font-semibold">App Version</th>
                      <th className="py-2 px-3 text-right font-semibold">Devices</th>
                      <th className="py-2 px-3 text-right font-semibold">Unique Users</th>
                      <th className="py-2 px-3 font-semibold">First Seen</th>
                      <th className="py-2 px-3 font-semibold">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {(versionsData?.versions || []).map((v: any) => (
                      <tr key={v.AppVersion} className="hover:bg-muted/30">
                        <td className="py-2 px-3 font-semibold text-foreground">{v.AppVersion}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{v.DeviceCount}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{v.UserCount}</td>
                        <td className="py-2 px-3 text-muted-foreground">{formatIstDateTimeParts(v.FirstSeen).dateStr}</td>
                        <td className="py-2 px-3 text-muted-foreground">{formatIstDateTimeParts(v.LastSeen).dateStr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Filters Toolbar */}
      <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-none hover:shadow-none">
        <CardContent className="p-3.5 flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedSearch(searchInput.trim());
            }}
            className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-md"
          >
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search User ID, Device ID, Hardware ID, Device Name, Email, Mobile..."
                className="h-9 pl-8 pr-8 text-xs bg-background"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    if (appliedSearch) {
                      setAppliedSearch('');
                      setPage(1);
                    }
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button type="submit" size="sm" className="h-9 px-3.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white">
              Search
            </Button>
          </form>

          <Select
            value={appVersionFilter}
            onValueChange={(v) => {
              setAppVersionFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-[160px] text-xs bg-background">
              <SelectValue placeholder="All App Versions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All App Versions</SelectItem>
              {(stats?.distinctVersions || []).map((ver) => (
                <SelectItem key={ver} value={ver}>
                  {ver}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={deviceTypeFilter}
            onValueChange={(v) => {
              setDeviceTypeFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-[140px] text-xs bg-background">
              <SelectValue placeholder="Device Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Roles</SelectItem>
              <SelectItem value="Server">Server</SelectItem>
              <SelectItem value="Client">Client</SelectItem>
              <SelectItem value="Remote">Remote</SelectItem>
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              title="Registered From Date"
              className="h-9 w-[135px] text-xs bg-background"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              title="Registered To Date"
              className="h-9 w-[135px] text-xs bg-background"
            />
          </div>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="h-9 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 gap-1"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Devices Table */}
      <Card className="relative overflow-hidden border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {isLoading && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-100 dark:bg-blue-950 overflow-hidden z-20">
            <div className="h-full w-full bg-blue-600 animate-pulse" />
          </div>
        )}

        <div ref={tableScrollRef} className="overflow-x-auto h-[calc(100vh-195px)] min-h-[560px] overflow-y-auto">
          <table className="w-full text-[13px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">User</th>
                <th className="px-4 py-3 font-semibold">Device &amp; Hardware ID</th>
                <th className="px-4 py-3 font-semibold">App Version</th>
                <th className="px-4 py-3 font-semibold">Device Role</th>
                <th className="px-4 py-3 font-semibold">Last Seen / Added</th>
                {canDelete && <th className="px-4 py-3 font-semibold text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {devices.length === 0 && !isLoading ? (
                <tr>
                  <td colSpan={canDelete ? 6 : 5} className="px-4 py-16 text-center text-xs text-muted-foreground">
                    No registered devices found matching your filters.
                  </td>
                </tr>
              ) : (
                devices.map((d) => {
                  const lastSeen = formatIstDateTimeParts(d.LastSeenUtc);
                  const added = formatIstDateTimeParts(d.AddedAt);
                  const devRole = (d.DeviceType || 'Client') as 'Server' | 'Client' | 'Remote';
                  return (
                    <tr key={String(d.DeviceID)} className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors">
                      {/* User */}
                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/ac-users/${d.UserID}`}
                              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              {d.FullName || `User #${d.UserID}`}
                            </Link>
                            {d.UserDeviceCount !== undefined && d.AllowedDeviceLimit !== undefined && (
                              <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
                                {d.UserDeviceCount}/{d.AllowedDeviceLimit}
                              </span>
                            )}
                          </div>
                          <span className="text-[11.5px] text-muted-foreground">
                            {d.Email || '-'} {d.Mobile ? `• ${d.Mobile}` : ''}
                          </span>
                        </div>
                      </td>

                      {/* Device Name & Hardware ID */}
                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-col gap-0.5">
                          <div className="group/dn flex items-center gap-1.5">
                            <span className="font-medium text-foreground">{d.DeviceName || `Device #${d.DeviceID}`}</span>
                            {d.DeviceName && (
                              <button
                                type="button"
                                onClick={() => handleCopy(d.DeviceName, `dn:${d.DeviceID}`, 'Device Name')}
                                className="opacity-0 group-hover/dn:opacity-100 p-0.5 rounded text-muted-foreground hover:text-foreground"
                              >
                                {copiedKey === `dn:${d.DeviceID}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              </button>
                            )}
                          </div>
                          <div className="group/hw flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                            <span className="truncate max-w-[230px]">{d.HardwareID || '-'}</span>
                            {d.HardwareID && (
                              <button
                                type="button"
                                onClick={() => handleCopy(d.HardwareID, `hw:${d.DeviceID}`, 'Hardware ID')}
                                className="opacity-0 group-hover/hw:opacity-100 p-0.5 rounded text-muted-foreground hover:text-foreground"
                              >
                                {copiedKey === `hw:${d.DeviceID}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* App Version */}
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <Badge variant="outline" className="text-[11px] font-medium bg-sky-50/70 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800">
                          {d.AppVersion || 'Unknown'}
                        </Badge>
                      </td>

                      {/* Device Role */}
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        {canEdit ? (
                          <Select
                            value={devRole}
                            disabled={updatingRoleId === String(d.DeviceID)}
                            onValueChange={(val) => handleRoleChange(d, val as 'Server' | 'Client' | 'Remote')}
                          >
                            <SelectTrigger className="h-8 w-[120px] text-xs bg-background">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Server">Server</SelectItem>
                              <SelectItem value="Client">Client</SelectItem>
                              <SelectItem value="Remote">Remote</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <DeviceRoleBadge type={devRole} />
                        )}
                      </td>

                      {/* Last Seen / Added */}
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <div className="flex flex-col text-[12px] leading-tight gap-0.5">
                          <span className="font-medium text-foreground">
                            {lastSeen.dateStr} {lastSeen.timeStr}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            Added: {added.dateStr}
                          </span>
                        </div>
                      </td>

                      {/* Actions */}
                      {canDelete && (
                        <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(d)}
                            className="h-8 px-2.5 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Unlink
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-muted/15">
          <div className="text-muted-foreground">
            Displaying <strong className="text-foreground tabular-nums">{startRec.toLocaleString('en-IN')}</strong> –{' '}
            <strong className="text-foreground tabular-nums">{endRec.toLocaleString('en-IN')}</strong> of{' '}
            <strong className="text-foreground tabular-nums">{totalRecords.toLocaleString('en-IN')}</strong> devices
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Rows:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  setPageSize(Number(v));
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[70px] text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || isLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2 text-xs gap-1"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </Button>
              <span className="px-2 text-xs font-medium tabular-nums">
                Page {page} of {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages || isLoading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2 text-xs gap-1"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Unlink Device"
        description={`Are you sure you want to unlink "${deleteTarget?.DeviceName || deleteTarget?.HardwareID}" from ${deleteTarget?.FullName || 'this user'}?`}
        confirmLabel="Unlink Device"
        variant="destructive"
      />
    </div>
  );
}

export default function ExternalDevicesPage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex justify-center">
          <LoadingSpinner text="Loading Device Management..." />
        </div>
      }
    >
      <DevicesContent />
    </Suspense>
  );
}
