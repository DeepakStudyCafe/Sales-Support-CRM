"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AccessRestrictedCard } from '@/components/external/AccessRestrictedCard';
import { UserActionModal } from '@/components/external/UserMembershipModals';
import {
  copyToClipboard,
  formatDurationSeconds,
  formatIstDate,
  formatIstDayTime24,
  formatIstDateTimeParts,
  getInitials,
} from '@/components/external/externalFormat';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Pencil,
  Crown,
  Clock,
  Ban,
  CheckCircle2,
  Mail,
  Phone,
  Copy,
  Check,
  MonitorSmartphone,
  Activity,
  Network,
  Calendar,
  Trash2,
  MapPin,
  Briefcase,
  Shield,
  User as UserIcon,
  LogIn,
  FileText,
  Landmark,
  Sparkles,
  Settings,
  Star,
  ArrowUpRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';

const CATEGORY_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#64748b'];
const TOOL_BAR_COLORS = ['#6366f1', '#06b6d4', '#10b981', '#f43f5e', '#f59e0b', '#8b5cf6'];

function formatMinutesCompact(totalSeconds?: number | null): string {
  const secs = Math.max(0, Math.floor(Number(totalSeconds || 0)));
  if (secs === 0) return '0m';
  if (secs < 60) return `${secs}s`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`;
}

export default function ExternalUserDetailPage() {
  const params = useParams<{ id: string }>();
  const userId = params?.id;

  const { user: authUser, isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('external-users', 'all', 'view');
  const canEdit = hasPermission('external-users', 'all', 'edit');
  const canMembership = hasPermission('external-users', 'all', 'membership');
  const canDeleteDevice = authUser?.roleName === 'Super Admin' || hasPermission('external-users', 'all', 'delete');

  const [profile, setProfile] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const router = useRouter();
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [actionModalMode, setActionModalMode] = useState<'grant' | 'extend' | null>(null);
  const [showBanConfirm, setShowBanConfirm] = useState<boolean>(false);
  const [updatingDevId, setUpdatingDevId] = useState<string | null>(null);
  const [removeDevTarget, setRemoveDevTarget] = useState<any>(null);

  const fetchDetail = useCallback(async () => {
    if (!userId || authLoading || !canView) return;
    setIsLoading(true);
    try {
      const res = await api.get(`/external-users/${userId}`);
      if (res.data?.success) {
        setProfile(res.data.data || null);
        setDevices(Array.isArray(res.data.devices) ? res.data.devices : []);
        setAnalytics(res.data.analytics || null);
        const logs = res.data.recentLogs || res.data.analytics?.recentLogs || [];
        setRecentLogs(Array.isArray(logs) ? logs : []);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load user details');
    } finally {
      setIsLoading(false);
    }
  }, [userId, authLoading, canView]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  const handleCopy = async (text: string | null | undefined, key: string, label: string) => {
    if (await copyToClipboard(text)) {
      setCopiedKey(key);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    }
  };

  const handleToggleStatus = async () => {
    if (!profile || !canEdit) return;
    try {
      const res = await api.patch(`/external-users/${profile.UserID}/toggle-status`);
      toast.success(res.data?.message || 'User status updated');
      setShowBanConfirm(false);
      await fetchDetail();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to toggle user status');
    }
  };

  const handleDeviceRoleChange = async (deviceId: string | number, deviceType: 'Server' | 'Client' | 'Remote') => {
    if (!canEdit || !profile) return;
    setUpdatingDevId(String(deviceId));
    try {
      await api.patch(`/external-users/${profile.UserID}/devices/${deviceId}/type`, { deviceType });
      toast.success(`Device role set to ${deviceType}`);
      await fetchDetail();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to change device role');
    } finally {
      setUpdatingDevId(null);
    }
  };

  const handleConfirmRemoveDevice = async () => {
    if (!removeDevTarget || !profile || !canDeleteDevice) return;
    try {
      await api.delete(`/external-users/${profile.UserID}/devices/${removeDevTarget.DeviceID}`);
      toast.success('Device removed from user');
      setRemoveDevTarget(null);
      await fetchDetail();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to remove device');
    }
  };

  const categoryChartData = useMemo(() => {
    const raw = Array.isArray(analytics?.categories) ? analytics.categories : [];
    const total = Number(analytics?.totalRuns ?? 0);
    return raw
      .map((c: any, idx: number) => {
        const count = Number(c.count ?? c.RunCount ?? c.runs ?? 0);
        const pct =
          c.percentage !== undefined && c.percentage !== null
            ? Number(c.percentage)
            : total > 0
              ? Math.round((count / total) * 100)
              : 0;
        return {
          name: String(c.moduleName ?? c.Suite ?? c.Category ?? c.name ?? ''),
          value: count,
          percentage: pct,
          color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
        };
      })
      .filter((item: any) => item.name && item.value > 0);
  }, [analytics]);

  const topToolsData = useMemo(() => {
    const raw = Array.isArray(analytics?.topTools) ? analytics.topTools : [];
    const total = Number(analytics?.totalRuns ?? 0);
    const items = raw
      .map((t: any, idx: number) => {
        const count = Number(t.count ?? t.RunCount ?? t.runs ?? 0);
        const pct =
          t.percentage !== undefined && t.percentage !== null
            ? Number(t.percentage)
            : total > 0
              ? Math.round((count / total) * 100)
              : 0;
        return {
          toolName: String(t.toolName ?? t.ToolName ?? t.name ?? ''),
          moduleName: t.moduleName ?? t.Suite ?? '',
          count,
          percentage: pct,
          color: TOOL_BAR_COLORS[idx % TOOL_BAR_COLORS.length],
        };
      })
      .filter((item: any) => item.toolName);
    const maxCount = items.reduce((m: number, x: any) => Math.max(m, x.count), 0) || 1;
    return items.map((item: any) => ({
      ...item,
      barWidthPct: Math.max(8, Math.round((item.count / maxCount) * 100)),
    }));
  }, [analytics]);

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Verifying permissions..." />
      </div>
    );
  }

  if (!canView) {
    return <AccessRestrictedCard moduleLabel="User Details" />;
  }

  if (isLoading && !profile) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Loading user profile & telemetry..." />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="py-16 text-center space-y-3">
        <p className="text-sm font-semibold">User record not found</p>
        <Link href="/ac-users">
          <Button size="sm" variant="outline" className="text-xs">
            Back to Users
          </Button>
        </Link>
      </div>
    );
  }

  const active = Boolean(profile.IsActive);
  const premium = Boolean(profile.IsPremium);
  const expired = Boolean(profile.IsExpired);
  const isLifetime = premium && !profile.TrialExpiryDate;

  const totalRuns = Number(analytics?.totalRuns ?? 0);
  const totalScansUsed =
    Number(profile.PDFScanned ?? 0) +
    Number(profile.BankPDFScanned ?? 0) +
    Number(profile.BankPDFPlumberScanned ?? 0);
  const deviceLimit = Math.max(1, Number(profile.AllowedDeviceLimit ?? 1));
  const deviceRatioPct = Math.min(100, Math.round((devices.length / deviceLimit) * 100));

  return (
    <div className="space-y-5 pb-10">
      {/* Top Signature Teal Banner + Profile Header Card */}
      <Card className="overflow-hidden border-slate-200/80 dark:border-slate-800 shadow-none">
        <div
          className="px-5 py-3.5 flex items-center justify-between text-white"
          style={{
            backgroundColor: '#00aeb5',
            backgroundImage:
              'radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(135deg, #00aeb5 0%, #008f95 100%)',
            backgroundSize: '16px 16px, 100% 100%',
          }}
        >
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              let target = '/ac-users';
              try {
                target = sessionStorage.getItem('ac_users_return_url') || '/ac-users';
              } catch {}
              router.push(target);
            }}
            className="h-8 px-3 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 hover:text-white gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Users
          </Button>
          <span className="text-[11px] font-bold tracking-[0.14em] uppercase text-white/90">
            USER PROFILE &amp; TELEMETRY
          </span>
        </div>

        <CardContent className="p-5">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="h-14 w-14 rounded-xl bg-[#00aeb5] text-white flex items-center justify-center text-lg font-bold shadow-xs shrink-0">
                {getInitials(profile.FullName || profile.Username)}
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold text-foreground tracking-tight">
                    {profile.FullName || profile.Username}
                  </h1>
                  <Badge
                    variant="outline"
                    className={
                      active
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300'
                    }
                  >
                    {active ? 'Active' : 'Banned'}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={
                      premium
                        ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300'
                        : expired
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                    }
                  >
                    {profile.PlanName || (premium ? 'All Tools' : expired ? 'Expired' : 'Trial')}
                  </Badge>
                  <Badge variant="secondary" className="text-[11px]">
                    {isLifetime
                      ? 'Lifetime'
                      : profile.DaysRemaining !== null && profile.DaysRemaining !== undefined
                        ? expired
                          ? 'Expired'
                          : `${profile.DaysRemaining}d left`
                        : 'Trial'}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>@{profile.Username} &middot; #{profile.UserID}</span>
                  {profile.Profession && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted text-foreground font-medium text-[11px]">
                      <Briefcase className="h-3 w-3 text-[#00aeb5]" />
                      {profile.Profession}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canEdit && (
                <Link href={`/ac-users/create?id=${profile.UserID}`}>
                  <Button size="sm" className="h-9 px-3.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white gap-1.5">
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                </Link>
              )}
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setShowBanConfirm(true)}
                  className={cn(
                    'h-9 px-3.5 text-xs font-semibold text-white gap-1.5',
                    active ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'
                  )}
                >
                  {active ? <Ban className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  {active ? 'Ban' : 'Unban'}
                </Button>
              )}
              {canMembership && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setActionModalMode('extend')}
                    className="h-9 px-3.5 text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white gap-1.5"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Extend Trial
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setActionModalMode('grant')}
                    className="h-9 px-3.5 text-xs font-semibold bg-[#00aeb5] hover:bg-[#008f95] text-white gap-1.5"
                  >
                    <Crown className="h-3.5 w-3.5" />
                    {premium ? 'Manage Membership' : 'Grant Membership'}
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2-Column Layout Matching Screenshot 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sticky Column (1/3) */}
        <div className="lg:col-span-4 lg:sticky lg:top-4 space-y-4">
          {/* ACCOUNT Card */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-none">
            <CardHeader className="py-3 px-4 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <UserIcon className="h-3.5 w-3.5 text-slate-400" />
                ACCOUNT
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-slate-400" /> Email
                </span>
                {profile.Email ? (
                  <button
                    type="button"
                    onClick={() => handleCopy(profile.Email, 'email', 'Email')}
                    className="font-semibold text-foreground hover:text-blue-600 inline-flex items-center gap-1.5 truncate max-w-[210px]"
                  >
                    <span className="truncate">{profile.Email}</span>
                    {copiedKey === 'email' ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                  </button>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400" /> Mobile
                </span>
                {profile.Mobile ? (
                  <button
                    type="button"
                    onClick={() => handleCopy(profile.Mobile, 'mobile', 'Mobile')}
                    className="font-semibold text-foreground hover:text-blue-600 inline-flex items-center gap-1.5"
                  >
                    <span>{profile.Mobile}</span>
                    {copiedKey === 'mobile' ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                  </button>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Briefcase className="h-3.5 w-3.5 text-slate-400" /> Profession
                </span>
                <span className="font-semibold text-foreground">{profile.Profession || '—'}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" /> State
                </span>
                <span className="font-semibold text-foreground">{profile.State || '—'}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" /> Joined
                </span>
                <span className="font-semibold text-foreground">{formatIstDate(profile.CreatedAt)}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <LogIn className="h-3.5 w-3.5 text-slate-400" /> Last Login
                </span>
                <span className="font-semibold text-foreground">{formatIstDayTime24(profile.LastLogin)}</span>
              </div>

              {(profile.MyReferralCode || profile.ReferralCode) && (
                <div className="border-t pt-2.5 space-y-2">
                  {profile.MyReferralCode && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">My Referral Code</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(profile.MyReferralCode, 'myref', 'Referral Code')}
                        className="font-semibold text-[#00aeb5] inline-flex items-center gap-1"
                      >
                        <span>{profile.MyReferralCode}</span>
                        {copiedKey === 'myref' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      </button>
                    </div>
                  )}
                  {profile.ReferralCode && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Referred By</span>
                      <span className="font-semibold text-foreground">{profile.ReferralCode}</span>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* SUBSCRIPTION Card (Exact Screenshot 2 Layout: Plan, Status, Expiry, Granted By, Razorpay ID, Device Slots, Total Scans + 3 scan rows) */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-none">
            <CardHeader className="py-3 px-4 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-slate-400" />
                SUBSCRIPTION
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Plan</span>
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-md text-[11px] font-semibold',
                    premium
                      ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                  )}
                >
                  {profile.PlanName || (premium ? 'Membership' : 'Trial')}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Status</span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-semibold',
                    !active
                      ? 'text-rose-600'
                      : expired
                        ? 'text-rose-600'
                        : premium
                          ? 'text-emerald-600'
                          : 'text-amber-600'
                  )}
                >
                  <Star className="h-3.5 w-3.5 fill-current" />
                  {!active ? 'Banned' : expired ? 'Expired' : premium ? 'Active' : 'Trialing'}
                </span>
              </div>

              <div className="flex items-start justify-between gap-2">
                <span className="text-slate-500">Expiry</span>
                <div className="text-right">
                  <div className="font-semibold text-foreground">
                    {isLifetime ? 'Lifetime' : formatIstDate(profile.TrialExpiryDate)}
                  </div>
                  {!isLifetime && profile.DaysRemaining !== null && profile.DaysRemaining !== undefined && (
                    <div className={cn('text-[11px]', expired ? 'text-rose-600 font-medium' : 'text-slate-400')}>
                      ({expired ? 'Expired' : `${profile.DaysRemaining}d left`})
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Granted By</span>
                <span className="font-medium text-foreground">{profile.GrantorName || '—'}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Razorpay ID</span>
                <span className="font-medium text-foreground">{profile.RazorpayPaymentID || '—'}</span>
              </div>

              {Boolean(profile.IsPartialPayment) && (
                <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px]">
                  <strong>Partial Payment:</strong> {profile.PartialPaymentDetails || 'Marked as partial'}
                </div>
              )}

              {/* Device Slots */}
              <div className="border-t pt-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300 font-medium flex items-center gap-1.5">
                    <MonitorSmartphone className="h-3.5 w-3.5 text-emerald-600" />
                    Device Slots
                  </span>
                  <span className="font-bold text-emerald-600 tabular-nums">
                    {devices.length}/{deviceLimit}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all"
                    style={{ width: `${deviceRatioPct}%` }}
                  />
                </div>
              </div>

              {/* Total Scans & Quotas */}
              <div className="border-t pt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">Total Scans</span>
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-bold tabular-nums text-[11px]">
                    {totalScansUsed}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-rose-500" />
                    General PDF Scans
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {profile.PDFScanned ?? 0} / {profile.PDFScannedLimit ?? 0}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-indigo-500" />
                    Bank PDF Scans
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {profile.BankPDFScanned ?? 0} / {profile.BankPDFScannedLimit ?? 0}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Bank PDF Plumber Scans
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {profile.BankPDFPlumberScanned ?? 0}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column (2/3) */}
        <div className="lg:col-span-8 space-y-4">
          {/* Unified Card: Tool Usage & Telemetry Analytics */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-none">
            <CardHeader className="py-3.5 px-5 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                <Activity className="h-4 w-4 text-indigo-600" />
                Tool Usage &amp; Telemetry Analytics
              </CardTitle>
              <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-[11px] font-semibold tabular-nums">
                {totalRuns.toLocaleString('en-IN')} Executions
              </span>
            </CardHeader>

            <CardContent className="p-5 space-y-4">
              {/* 4 Mini Telemetry KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 bg-card">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-indigo-600">
                    <Activity className="h-3.5 w-3.5" />
                    TOTAL RUNS
                  </div>
                  <p className="text-2xl font-bold text-indigo-600 mt-1.5 tabular-nums">
                    {totalRuns.toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 bg-card">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-600">
                    <Clock className="h-3.5 w-3.5" />
                    TIME SPENT
                  </div>
                  <p className="text-2xl font-bold text-emerald-600 mt-1.5 tabular-nums">
                    {formatMinutesCompact(analytics?.totalSeconds)}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 bg-card">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-sky-600">
                    <Network className="h-3.5 w-3.5" />
                    LAN DEVICES
                  </div>
                  <p className="text-2xl font-bold text-sky-600 mt-1.5 tabular-nums">
                    {analytics?.lanDevices ?? devices.length}
                  </p>
                </div>

                <div className="rounded-xl border border-amber-200/70 dark:border-amber-900/60 p-3.5 bg-amber-50/25 dark:bg-amber-950/10">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-amber-600">
                    <Calendar className="h-3.5 w-3.5" />
                    LAST ACTIVE
                  </div>
                  <p className="text-base font-bold text-foreground mt-2 tabular-nums">
                    {analytics?.lastActive ? formatIstDayTime24(analytics.lastActive) : 'No activity'}
                  </p>
                </div>
              </div>

              {/* 2 Sub-Cards: Category Distribution Donut + Top Tools Used Progress Bars */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Category Distribution Donut */}
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-foreground mb-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                    Category Distribution
                  </div>

                  {categoryChartData.length === 0 ? (
                    <div className="h-48 flex items-center justify-center text-xs text-muted-foreground">
                      No module telemetry recorded yet
                    </div>
                  ) : (
                    <>
                      <div className="relative h-44 w-full">
                        <ResponsiveContainer width="100%" height={176}>
                          <PieChart>
                            <Pie
                              data={categoryChartData}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              innerRadius={52}
                              outerRadius={76}
                              paddingAngle={1}
                              stroke="none"
                            >
                              {categoryChartData.map((entry: any) => (
                                <Cell key={entry.name} fill={entry.color} />
                              ))}
                            </Pie>
                            <Tooltip
                              formatter={(val: any, name: any) => [`${val} runs`, name]}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                          <span className="text-xl font-bold text-foreground leading-none tabular-nums">
                            {totalRuns}
                          </span>
                          <span className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
                            RUNS
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2">
                        {categoryChartData.map((c: any) => (
                          <div key={c.name} className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2 text-foreground font-medium truncate">
                              <span
                                className="h-2.5 w-2.5 rounded-[3px] shrink-0"
                                style={{ backgroundColor: c.color }}
                              />
                              <span className="truncate">{c.name}</span>
                            </span>
                            <span className="tabular-nums shrink-0">
                              <strong className="text-foreground">{c.value}</strong>
                              <span className="text-muted-foreground ml-1">({c.percentage}%)</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Top Tools Used (Horizontal Colored Progress Bars matching Screenshot 2) */}
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-foreground mb-3">
                    <Settings className="h-3.5 w-3.5 text-blue-600" />
                    Top Tools Used
                  </div>

                  {topToolsData.length === 0 ? (
                    <div className="h-48 flex items-center justify-center text-xs text-muted-foreground">
                      No tool runs recorded yet
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {topToolsData.slice(0, 6).map((t: any, idx: number) => (
                        <div key={`${t.toolName}-${idx}`} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                              {t.toolName}
                            </span>
                            <span className="tabular-nums shrink-0">
                              <strong className="text-foreground">{t.count}</strong>
                              <span className="text-muted-foreground ml-1">({t.percentage}%)</span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${t.barWidthPct}%`,
                                backgroundColor: t.color,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Recent Usage Logs Table */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-none overflow-hidden">
            <CardHeader className="py-3.5 px-5 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                <Activity className="h-4 w-4 text-indigo-600" />
                Recent Usage Logs
              </CardTitle>
              <Link href={`/ac-devices?userId=${profile.UserID}`}>
                <Button size="sm" variant="outline" className="h-7 px-2.5 text-[11px] gap-1 text-blue-600 border-blue-200 hover:bg-blue-50">
                  Open Devices
                  <ArrowUpRight className="h-3 w-3" />
                </Button>
              </Link>
            </CardHeader>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50/95 dark:bg-slate-900/95 border-b text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Log ID</th>
                    <th className="py-2.5 px-4">Suite / Category</th>
                    <th className="py-2.5 px-4">Tool Name</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Time (IST)</th>
                    <th className="py-2.5 px-4 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {recentLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        No recent tool execution logs available.
                      </td>
                    </tr>
                  ) : (
                    recentLogs.map((log, i) => (
                      <tr key={log.LogID ?? i} className="hover:bg-muted/20">
                        <td className="py-2.5 px-4 text-muted-foreground tabular-nums">#{log.LogID || i + 1}</td>
                        <td className="py-2.5 px-4">
                          <Badge variant="outline" className="text-[10.5px] bg-blue-50/70 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300">
                            {log.Suite || '-'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-foreground">{log.ToolName || '-'}</td>
                        <td className="py-2.5 px-4">
                          <Badge variant="secondary" className="text-[10.5px]">
                            {log.Action || '-'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                          {formatIstDayTime24(log.Time)}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-muted-foreground">
                          {log.Duration !== null && log.Duration !== undefined ? formatDurationSeconds(log.Duration) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Registered Devices Table */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-none overflow-hidden">
            <CardHeader className="py-3.5 px-5 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between">
              <div className="flex items-center gap-2">
                <MonitorSmartphone className="h-4 w-4 text-[#00aeb5]" />
                <CardTitle className="text-sm font-bold">
                  Registered Devices ({devices.length} / {profile.AllowedDeviceLimit ?? 1})
                </CardTitle>
              </div>
              <Link href={`/ac-devices?userId=${profile.UserID}`}>
                <Button size="sm" variant="outline" className="h-7 text-xs">
                  Manage All Devices
                </Button>
              </Link>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px] text-left border-collapse">
                <thead className="bg-slate-50/95 dark:bg-slate-900/95 border-b text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Device Name &amp; Hardware ID</th>
                    <th className="py-2.5 px-4">App Version</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Last Seen / Added</th>
                    {canDeleteDevice && <th className="py-2.5 px-4 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {devices.length === 0 ? (
                    <tr>
                      <td colSpan={canDeleteDevice ? 5 : 4} className="py-8 text-center text-xs text-muted-foreground">
                        No devices registered for this user.
                      </td>
                    </tr>
                  ) : (
                    devices.map((d) => {
                      const lastSeen = formatIstDateTimeParts(d.LastSeenUtc);
                      const added = formatIstDateTimeParts(d.AddedAt);
                      return (
                        <tr key={String(d.DeviceID)} className="hover:bg-muted/20">
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-foreground">{d.DeviceName || `Device #${d.DeviceID}`}</div>
                            <div className="text-[11px] text-muted-foreground">{d.HardwareID || '-'}</div>
                          </td>
                          <td className="py-2.5 px-4">
                            <Badge variant="outline" className="text-[11px]">{d.AppVersion || 'Unknown'}</Badge>
                          </td>
                          <td className="py-2.5 px-4">
                            {canEdit ? (
                              <Select
                                value={d.DeviceType || 'Client'}
                                disabled={updatingDevId === String(d.DeviceID)}
                                onValueChange={(val) => handleDeviceRoleChange(d.DeviceID, val as 'Server' | 'Client' | 'Remote')}
                              >
                                <SelectTrigger className="h-8 w-[115px] text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Server">Server</SelectItem>
                                  <SelectItem value="Client">Client</SelectItem>
                                  <SelectItem value="Remote">Remote</SelectItem>
                                </SelectContent>
                              </Select>
                            ) : (
                              <span>{d.DeviceType || 'Client'}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-xs">
                            <div>{lastSeen.dateStr} {lastSeen.timeStr}</div>
                            <div className="text-[11px] text-muted-foreground">Added: {added.dateStr}</div>
                          </td>
                          {canDeleteDevice && (
                            <td className="py-2.5 px-4 text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setRemoveDevTarget(d)}
                                className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 gap-1"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Remove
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
          </Card>
        </div>
      </div>

      {/* Unified Grant Membership / Extend Trial Modal */}
      <UserActionModal
        user={actionModalMode ? profile : null}
        initialMode={actionModalMode || 'grant'}
        onClose={() => setActionModalMode(null)}
        onSuccess={fetchDetail}
      />

      <ConfirmDialog
        open={showBanConfirm}
        onOpenChange={setShowBanConfirm}
        onConfirm={handleToggleStatus}
        title={active ? 'Ban User' : 'Activate User'}
        description={`Are you sure you want to ${active ? 'ban' : 'unban'} ${profile.FullName || profile.Username}?`}
        confirmLabel={active ? 'Ban User' : 'Unban User'}
        variant={active ? 'destructive' : 'default'}
      />

      <ConfirmDialog
        open={!!removeDevTarget}
        onOpenChange={(open) => !open && setRemoveDevTarget(null)}
        onConfirm={handleConfirmRemoveDevice}
        title="Remove Device"
        description={`Unlink "${removeDevTarget?.DeviceName || removeDevTarget?.HardwareID}" from this user?`}
        confirmLabel="Remove Device"
        variant="destructive"
      />
    </div>
  );
}
