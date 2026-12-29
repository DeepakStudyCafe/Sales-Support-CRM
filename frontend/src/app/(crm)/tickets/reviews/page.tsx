"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/components/layout/PageHeader';
import { ChartCard } from '@/components/dashboard/ChartCard';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { ModernAreaChart, ModernBarChart, ModernDonutChart } from '@/components/charts/ModernChart';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Star,
  ThumbsUp,
  MessageSquareQuote,
  Award,
  AlertTriangle,
  Users,
  RefreshCw,
  Download,
  Ticket,
  Eye,
  Phone,
  Mail,
  X,
  TrendingUp,
  Filter,
  ShieldAlert,
} from 'lucide-react';

interface ReviewsSummary {
  totalReviews: number;
  averageRating: number;
  csatPercentage: number;
  positiveReviews: number;
  neutralReviews: number;
  negativeReviews: number;
  fiveStarCount: number;
  withCommentCount: number;
  resolvedTotal: number;
  feedbackResponseRate: number;
}

interface RatingDistItem {
  rating: number;
  count: number;
  sharePct: number;
}

interface AgentReviewAnalytics {
  agentId: string | null;
  agentName: string;
  agentEmail: string | null;
  teamName: string;
  resolvedTickets: number;
  totalReviews: number;
  responseRate: number;
  avgRating: number;
  csatPct: number;
  positiveCount: number;
  negativeCount: number;
  star5: number;
  star4: number;
  star3: number;
  star2: number;
  star1: number;
  commentCount: number;
  latestReviewAt: string | null;
}

interface CategoryAnalyticsItem {
  categoryId: string | null;
  categoryName: string;
  totalReviews: number;
  avgRating: number;
  csatPct: number;
}

interface DailyTrendItem {
  date: string;
  reviewCount: number;
  avgRating: number;
}

const STAR_COLORS: Record<number, string> = {
  5: '#10b981',
  4: '#06b6d4',
  3: '#f59e0b',
  2: '#f97316',
  1: '#ef4444',
};

const AVATAR_TONES = [
  'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
];

function getIstYmdOffset(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

function getIstMonthRange(monthOffset = 0): { from: string; to: string } {
  const nowYmd = getIstYmdOffset(0);
  const [y, m] = nowYmd.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + monthOffset, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const start = `${ty}-${String(tm + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const end =
    monthOffset === 0
      ? nowYmd
      : `${ty}-${String(tm + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from: start, to: end };
}

function formatIstDateTime(raw?: string | Date | null): { dateStr: string; timeStr: string } | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return {
    dateStr: new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d),
    timeStr: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d),
  };
}

function getRatingTone(score: number): string {
  if (score >= 4) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (score === 3) {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
}

function StarStrip({ score, size = 'sm' }: { score: number; size?: 'sm' | 'md' }) {
  const iconCls = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  const rounded = Math.round(score);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${score} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={cn(
            iconCls,
            i <= rounded
              ? 'fill-amber-400 text-amber-400'
              : 'fill-slate-200 text-slate-300 dark:fill-slate-800 dark:text-slate-700'
          )}
        />
      ))}
    </span>
  );
}

export default function SupportReviewsPage() {
  const { user, isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('tickets', 'all', 'view');
  const isAdminOrSuperAdmin = ['Super Admin', 'Admin'].includes(user?.roleName || '');

  // Filters
  const [agentId, setAgentId] = useState<string>('all');
  const [ratingFilter, setRatingFilter] = useState<string>('all');
  const [commentFilter, setCommentFilter] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('newest');

  // Data
  const [summary, setSummary] = useState<ReviewsSummary>({
    totalReviews: 0,
    averageRating: 0,
    csatPercentage: 0,
    positiveReviews: 0,
    neutralReviews: 0,
    negativeReviews: 0,
    fiveStarCount: 0,
    withCommentCount: 0,
    resolvedTotal: 0,
    feedbackResponseRate: 0,
  });
  const [ratingDist, setRatingDist] = useState<RatingDistItem[]>([]);
  const [agentAnalytics, setAgentAnalytics] = useState<AgentReviewAnalytics[]>([]);
  const [categoryAnalytics, setCategoryAnalytics] = useState<CategoryAnalyticsItem[]>([]);
  const [dailyTrend, setDailyTrend] = useState<DailyTrendItem[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [agentsList, setAgentsList] = useState<any[]>([]);

  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(10, 'limit');
  const [isAnalyticsLoading, setIsAnalyticsLoading] = useState<boolean>(true);
  const [isListLoading, setIsListLoading] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  useEffect(() => {
    if (!isAdminOrSuperAdmin) return;
    api
      .get('/users/assignable')
      .then((res) => {
        const list = res.data?.data || res.data || [];
        setAgentsList(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, [isAdminOrSuperAdmin]);

  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      const ymd = getIstYmdOffset(0);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'yesterday') {
      const ymd = getIstYmdOffset(-1);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'this_week') {
      setDateFrom(getIstYmdOffset(-6));
      setDateTo(getIstYmdOffset(0));
    } else if (preset === 'this_month') {
      const { from, to } = getIstMonthRange(0);
      setDateFrom(from);
      setDateTo(to);
    } else if (preset === 'last_month') {
      const { from, to } = getIstMonthRange(-1);
      setDateFrom(from);
      setDateTo(to);
    }
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const fetchAnalytics = useCallback(async () => {
    if (authLoading || !canView) return;
    setIsAnalyticsLoading(true);
    try {
      const res = await api.get('/tickets/reviews/analytics', {
        params: {
          agentId: isAdminOrSuperAdmin && agentId !== 'all' ? agentId : undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      });
      const d = res.data?.data || {};
      if (d.summary) setSummary(d.summary);
      setRatingDist(Array.isArray(d.ratingDistribution) ? d.ratingDistribution : []);
      setAgentAnalytics(Array.isArray(d.agentAnalytics) ? d.agentAnalytics : []);
      setCategoryAnalytics(Array.isArray(d.categoryAnalytics) ? d.categoryAnalytics : []);
      setDailyTrend(Array.isArray(d.dailyTrend) ? d.dailyTrend : []);
    } catch {
      toast.error('Failed to load review analytics');
    } finally {
      setIsAnalyticsLoading(false);
    }
  }, [authLoading, canView, isAdminOrSuperAdmin, agentId, dateFrom, dateTo]);

  const fetchReviews = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!urlReady || authLoading || !canView) return;
      if (!opts?.silent) setIsListLoading(true);
      try {
        const res = await api.get('/tickets/reviews', {
          params: {
            page: pagination.page,
            limit: pagination.limit,
            agentId: isAdminOrSuperAdmin && agentId !== 'all' ? agentId : undefined,
            rating: ratingFilter !== 'all' ? ratingFilter : undefined,
            hasComment:
              commentFilter === 'with_comment'
                ? 'true'
                : commentFilter === 'rating_only'
                ? 'false'
                : undefined,
            search: searchQuery.trim() || undefined,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
            sortBy,
          },
        });
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setReviews(rows);
        if (res.data?.pagination) {
          applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
        }
      } catch {
        toast.error('Failed to load client reviews');
      } finally {
        if (!opts?.silent) setIsListLoading(false);
      }
    },
    [
      urlReady,
      authLoading,
      canView,
      pagination.page,
      pagination.limit,
      isAdminOrSuperAdmin,
      agentId,
      ratingFilter,
      commentFilter,
      searchQuery,
      dateFrom,
      dateTo,
      sortBy,
      applyServerPagination,
    ]
  );

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  const handleRefresh = () => {
    fetchAnalytics();
    fetchReviews();
  };

  const hasActiveFilters = Boolean(
    agentId !== 'all' ||
      ratingFilter !== 'all' ||
      commentFilter !== 'all' ||
      datePreset !== 'all' ||
      dateFrom ||
      dateTo ||
      searchQuery.trim()
  );

  const resetAllFilters = () => {
    setAgentId('all');
    setRatingFilter('all');
    setCommentFilter('all');
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
    setSortBy('newest');
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const res = await api.get('/tickets/reviews', {
        params: {
          page: 1,
          limit: 500,
          agentId: isAdminOrSuperAdmin && agentId !== 'all' ? agentId : undefined,
          rating: ratingFilter !== 'all' ? ratingFilter : undefined,
          hasComment:
            commentFilter === 'with_comment'
              ? 'true'
              : commentFilter === 'rating_only'
              ? 'false'
              : undefined,
          search: searchQuery.trim() || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          sortBy,
        },
      });
      const reviewRows = Array.isArray(res.data?.data) ? res.data.data : [];
      if (reviewRows.length === 0 && agentAnalytics.length === 0) {
        toast.error('No review data available to export');
        return;
      }

      const wb = XLSX.utils.book_new();

      const reviewSheetRows = reviewRows.map((r: any, idx: number) => {
        const dt = formatIstDateTime(r.csat_submitted_at || r.resolved_at || r.created_at);
        return {
          'S.No': idx + 1,
          'Ticket #': r.ticket_number || '',
          Subject: r.title || '',
          Category: r.category_name || 'General Support',
          'Star Rating': Number(r.csat_score || 0),
          'Client Feedback': r.csat_feedback || '',
          'Client Name': r.customer_name || '',
          'Client Phone': r.customer_phone || '',
          'Client Email': r.customer_email || '',
          'Support Agent': r.agent_name || '',
          Team: r.agent_team || '',
          'Reviewed Date': dt?.dateStr || '',
          'Reviewed Time': dt?.timeStr || '',
        };
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(reviewSheetRows), 'Client Reviews');

      if (agentAnalytics.length > 0) {
        const agentSheetRows = agentAnalytics.map((a, idx) => ({
          Rank: idx + 1,
          'Support Agent': a.agentName,
          Team: a.teamName,
          'Resolved Tickets': a.resolvedTickets,
          'Total Reviews': a.totalReviews,
          'Response Rate %': a.responseRate,
          'Average Rating': a.avgRating,
          'CSAT % (4-5 Star)': a.csatPct,
          '5 Star': a.star5,
          '4 Star': a.star4,
          '3 Star': a.star3,
          '1-2 Star': a.negativeCount,
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(agentSheetRows), 'Support Agent Analytics');
      }

      XLSX.writeFile(wb, `support_reviews_csat_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Exported ${reviewRows.length} reviews & agent analytics`);
    } catch {
      toast.error('Failed to export reviews');
    } finally {
      setIsExporting(false);
    }
  };

  // Merge assignable agent list with any agents present in analytics
  const agentFilterOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const a of agentsList) {
      if (!a.id) continue;
      const name = `${a.first_name || ''} ${a.last_name || ''}`.trim() || a.email;
      const suffix = a.team_name || a.role_name;
      map.set(a.id, { id: a.id, label: suffix ? `${name} (${suffix})` : name });
    }
    for (const a of agentAnalytics) {
      if (a.agentId && !map.has(a.agentId)) {
        map.set(a.agentId, {
          id: a.agentId,
          label: a.teamName ? `${a.agentName} (${a.teamName})` : a.agentName,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [agentsList, agentAnalytics]);

  // Chart series
  const donutSegments = useMemo(
    () =>
      ratingDist.map((item) => ({
        name: `${item.rating} Star`,
        value: item.count,
        color: STAR_COLORS[item.rating] || '#64748b',
      })),
    [ratingDist]
  );

  const trendCategories = useMemo(
    () =>
      dailyTrend.map((d) => {
        const dt = new Date(`${d.date}T00:00:00+05:30`);
        return Number.isNaN(dt.getTime())
          ? d.date
          : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(dt);
      }),
    [dailyTrend]
  );

  const agentChartData = useMemo(() => {
    const reviewedAgents = agentAnalytics.filter((a) => a.totalReviews > 0).slice(0, 10);
    return {
      categories: reviewedAgents.map((a) => a.agentName),
      series: [
        {
          name: 'Positive (4-5★)',
          data: reviewedAgents.map((a) => a.positiveCount),
          color: '#10b981',
        },
        {
          name: 'Neutral (3★)',
          data: reviewedAgents.map((a) => a.star3),
          color: '#f59e0b',
        },
        {
          name: 'Low (1-2★)',
          data: reviewedAgents.map((a) => a.negativeCount),
          color: '#ef4444',
        },
      ],
    };
  }, [agentAnalytics]);

  const dateRangeBadge = useMemo(() => {
    if (dateFrom && dateTo) return `${dateFrom} to ${dateTo}`;
    if (dateFrom) return `From ${dateFrom}`;
    if (dateTo) return `Until ${dateTo}`;
    return 'All Time';
  }, [dateFrom, dateTo]);

  const reviewColumns: ColumnDef<any>[] = [
    {
      key: 'csat_score',
      header: 'Rating',
      render: (r) => {
        const score = Number(r.csat_score || 0);
        return (
          <div className="flex flex-col items-start gap-1 whitespace-nowrap">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold',
                getRatingTone(score)
              )}
            >
              <Star className="h-3 w-3 fill-current" />
              {score}.0 / 5
            </span>
            <StarStrip score={score} size="sm" />
          </div>
        );
      },
    },
    {
      key: 'ticket_number',
      header: 'Ticket & Category',
      render: (r) => (
        <div className="min-w-[180px] max-w-[240px] space-y-1">
          <div className="flex items-center gap-1.5">
            <Link
              href={`/tickets/${r.id}`}
              className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {r.ticket_number}
            </Link>
            <Badge variant="outline" className="text-[10px] font-medium px-1.5 py-0">
              {r.category_name || 'Support'}
            </Badge>
          </div>
          <Link
            href={`/tickets/${r.id}`}
            className="block text-xs font-medium text-foreground hover:text-indigo-600 line-clamp-1"
            title={r.title}
          >
            {r.title}
          </Link>
        </div>
      ),
    },
    {
      key: 'csat_feedback',
      header: 'Client Review / Comment',
      render: (r) =>
        r.csat_feedback && String(r.csat_feedback).trim() ? (
          <div className="min-w-[220px] max-w-[360px] rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-foreground leading-relaxed">
            &ldquo;{String(r.csat_feedback).trim()}&rdquo;
          </div>
        ) : (
          <span className="text-xs italic text-muted-foreground">Rated without written comment</span>
        ),
    },
    {
      key: 'customer_name',
      header: 'Client',
      render: (r) => {
        const name = r.customer_name?.trim() || 'Client';
        const targetId = r.customer_id || r.lead_id;
        const href = targetId
          ? `/contact-360?id=${targetId}${r.customer_phone ? `&phone=${encodeURIComponent(r.customer_phone)}` : ''}`
          : r.customer_phone
          ? `/contact-360?phone=${encodeURIComponent(r.customer_phone)}`
          : null;
        return (
          <div className="min-w-[155px] space-y-0.5">
            {href ? (
              <Link href={href} className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline block line-clamp-1">
                {name}
              </Link>
            ) : (
              <span className="text-xs font-semibold text-foreground block line-clamp-1">{name}</span>
            )}
            {r.customer_phone && (
              <span className="flex items-center gap-1 text-[11px] font-mono text-muted-foreground">
                <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
                {r.customer_phone}
              </span>
            )}
            {r.customer_email && (
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Mail className="h-3 w-3 shrink-0" />
                <span className="truncate max-w-[165px]">{r.customer_email}</span>
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'agent_name',
      header: 'Support Agent',
      render: (r) => (
        <div className="min-w-[140px] space-y-0.5">
          <div className="text-xs font-semibold text-foreground">{r.agent_name || 'Support Team'}</div>
          <Badge variant="secondary" className="text-[10px] font-medium px-1.5 py-0">
            {r.agent_team || 'Support'}
          </Badge>
        </div>
      ),
    },
    {
      key: 'csat_submitted_at',
      header: 'Submitted On',
      render: (r) => {
        const parts = formatIstDateTime(r.csat_submitted_at || r.resolved_at || r.created_at);
        if (!parts) return <span className="text-xs text-muted-foreground">—</span>;
        return (
          <div className="whitespace-nowrap space-y-0.5">
            <div className="text-xs font-medium text-foreground leading-tight">{parts.dateStr}</div>
            <div className="text-xs text-muted-foreground leading-tight">{parts.timeStr}</div>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      render: (r) => (
        <Link href={`/tickets/${r.id}`}>
          <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30">
            <Eye className="h-3.5 w-3.5" />
            View
          </Button>
        </Link>
      ),
    },
  ];

  if (!authLoading && !canView) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Reviews & CSAT Analytics"
          subtitle="Client feedback ratings and support agent CSAT insights"
          breadcrumbs={[
            { label: 'Support Management', href: '/tickets' },
            { label: 'Reviews & CSAT' },
          ]}
        />
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-8 text-center dark:border-rose-900 dark:bg-rose-950/30">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500 mb-3" />
          <h3 className="text-base font-semibold text-foreground">Access Restricted</h3>
          <p className="text-sm text-muted-foreground mt-1">
            You do not have permission to view Support Reviews &amp; Analytics.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reviews & CSAT Analytics"
        subtitle="Track all client feedback ratings, written comments, and support agent CSAT performance"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'Reviews & CSAT' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              disabled={isExporting}
              className="h-9 gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              {isExporting ? 'Exporting...' : 'Export Excel'}
            </Button>
            <Button variant="outline" size="sm" onClick={handleRefresh} className="h-9 gap-1.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Link href="/tickets">
              <Button size="sm" className="h-9 gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                <Ticket className="h-3.5 w-3.5" />
                All Tickets
              </Button>
            </Link>
          </div>
        }
      />

      {/* Global Filter Bar */}
      <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <CardContent className="p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mr-1">
              <Filter className="h-3.5 w-3.5 text-indigo-600" />
              Filters:
            </div>

            {isAdminOrSuperAdmin && (
              <Select
                value={agentId}
                onValueChange={(v) => {
                  setAgentId(v);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <SelectTrigger className="h-9 w-[190px] text-xs">
                  <SelectValue placeholder="All Support Agents" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Support Agents</SelectItem>
                  {agentFilterOptions.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select
              value={ratingFilter}
              onValueChange={(v) => {
                setRatingFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-9 w-[155px] text-xs">
                <SelectValue placeholder="All Ratings" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Ratings</SelectItem>
                <SelectItem value="5">5 Stars</SelectItem>
                <SelectItem value="4">4 Stars</SelectItem>
                <SelectItem value="3">3 Stars</SelectItem>
                <SelectItem value="2">2 Stars</SelectItem>
                <SelectItem value="1">1 Star</SelectItem>
                <SelectItem value="positive">Positive (4–5★)</SelectItem>
                <SelectItem value="critical">Low Rating (1–2★)</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={commentFilter}
              onValueChange={(v) => {
                setCommentFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-9 w-[150px] text-xs">
                <SelectValue placeholder="All Feedback" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Feedback</SelectItem>
                <SelectItem value="with_comment">With Comment</SelectItem>
                <SelectItem value="rating_only">Rating Only</SelectItem>
              </SelectContent>
            </Select>

            <Select value={datePreset} onValueChange={handleDatePresetChange}>
              <SelectTrigger className="h-9 w-[130px] text-xs">
                <SelectValue placeholder="All Time" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="yesterday">Yesterday</SelectItem>
                <SelectItem value="this_week">Last 7 Days</SelectItem>
                <SelectItem value="this_month">This Month</SelectItem>
                <SelectItem value="last_month">Last Month</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDatePreset('all');
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
                className="h-9 w-[132px] text-xs"
                aria-label="From date"
              />
              <span className="text-xs text-muted-foreground">-</span>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setDatePreset('all');
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
                className="h-9 w-[132px] text-xs"
                aria-label="To date"
              />
            </div>

            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetAllFilters} className="h-9 px-2.5 text-xs gap-1">
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Average Rating</span>
              <span className="h-8 w-8 rounded-lg bg-amber-50 dark:bg-amber-950/40 flex items-center justify-center">
                <Star className="h-4 w-4 text-amber-500 fill-amber-400" />
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-foreground tabular-nums">
                {summary.totalReviews > 0 ? summary.averageRating.toFixed(2) : '0.00'}
              </span>
              <span className="text-xs text-muted-foreground">/ 5.0</span>
            </div>
            <StarStrip score={summary.averageRating} size="sm" />
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Overall CSAT Score</span>
              <span className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center">
                <ThumbsUp className="h-4 w-4 text-emerald-600" />
              </span>
            </div>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {summary.csatPercentage}%
            </div>
            <p className="text-[11px] text-muted-foreground">
              {summary.positiveReviews} satisfied (4–5★) reviews
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Total Client Reviews</span>
              <span className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center">
                <MessageSquareQuote className="h-4 w-4 text-indigo-600" />
              </span>
            </div>
            <div className="text-2xl font-bold text-foreground tabular-nums">
              {summary.totalReviews.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {summary.feedbackResponseRate}% of {summary.resolvedTotal} resolved tickets
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">5-Star Ratings</span>
              <span className="h-8 w-8 rounded-lg bg-sky-50 dark:bg-sky-950/40 flex items-center justify-center">
                <Award className="h-4 w-4 text-sky-600" />
              </span>
            </div>
            <div className="text-2xl font-bold text-foreground tabular-nums">
              {summary.fiveStarCount.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {summary.withCommentCount} reviews include written comments
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Needs Attention (1–2★)</span>
              <span className="h-8 w-8 rounded-lg bg-rose-50 dark:bg-rose-950/40 flex items-center justify-center">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
              </span>
            </div>
            <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              {summary.negativeReviews.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {summary.neutralReviews} neutral (3★) ratings logged
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row: Rating Breakdown + Daily Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5">
          <ChartCard
            title="Rating Distribution (1★ – 5★)"
            description="Click any star tier below to filter reviews"
            dateRangeLabel={dateRangeBadge}
            isLoading={isAnalyticsLoading}
          >
            {summary.totalReviews === 0 ? (
              <div className="h-60 flex flex-col items-center justify-center text-center text-xs text-muted-foreground">
                <Star className="h-8 w-8 text-muted-foreground/40 mb-2" />
                No client ratings recorded for this filter range yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <ModernDonutChart
                  labels={donutSegments.map((s) => s.name)}
                  series={donutSegments.map((s) => s.value)}
                  colors={donutSegments.map((s) => s.color)}
                  centerValue={summary.averageRating.toFixed(1)}
                  centerLabel="Avg Stars"
                  height={210}
                  showLegend={false}
                />
                <div className="space-y-2.5">
                  {ratingDist.map((item) => {
                    const isSelected = ratingFilter === String(item.rating);
                    return (
                      <button
                        key={item.rating}
                        type="button"
                        onClick={() => {
                          setRatingFilter((prev) => (prev === String(item.rating) ? 'all' : String(item.rating)));
                          setPagination((prev) => ({ ...prev, page: 1 }));
                        }}
                        className={cn(
                          'w-full text-left rounded-lg px-2 py-1.5 transition-colors border',
                          isSelected
                            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                            : 'border-transparent hover:bg-muted/60'
                        )}
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                            {item.rating}
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          </span>
                          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                            {item.count} ({item.sharePct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, item.sharePct)}%`,
                              backgroundColor: STAR_COLORS[item.rating] || '#64748b',
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </ChartCard>
        </div>

        <div className="lg:col-span-7">
          <ChartCard
            title="Daily Review Activity & Rating Trend"
            description="Reviews submitted per day (IST) with daily average star score"
            dateRangeLabel={dateRangeBadge}
            isLoading={isAnalyticsLoading}
          >
            {dailyTrend.length === 0 ? (
              <div className="h-60 flex flex-col items-center justify-center text-center text-xs text-muted-foreground">
                <TrendingUp className="h-8 w-8 text-muted-foreground/40 mb-2" />
                No daily review trend data in the selected date window.
              </div>
            ) : (
              <ModernAreaChart
                categories={trendCategories}
                series={[
                  {
                    name: 'Reviews Received',
                    data: dailyTrend.map((d) => d.reviewCount),
                    color: '#5d66f7',
                  },
                  {
                    name: 'Avg Rating',
                    data: dailyTrend.map((d) => d.avgRating),
                    color: '#10b981',
                  },
                ]}
                height={235}
                tooltipValueFormatter={(val, seriesName) =>
                  seriesName === 'Avg Rating' ? `${val.toFixed(2)} ★` : `${val} reviews`
                }
              />
            )}
          </ChartCard>
        </div>
      </div>

      {/* Support Agent Analytics & Leaderboard */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5">
          <ChartCard
            title="Support Agent Review Split"
            description="Positive (4–5★), Neutral (3★) & Low (1–2★) ratings per agent"
            dateRangeLabel={dateRangeBadge}
            isLoading={isAnalyticsLoading}
          >
            {agentChartData.categories.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-muted-foreground">
                <Users className="h-8 w-8 text-muted-foreground/40 mb-2" />
                No agent review ratings available yet.
              </div>
            ) : (
              <ModernBarChart
                categories={agentChartData.categories}
                series={agentChartData.series}
                horizontal
                stacked
                height={Math.max(240, agentChartData.categories.length * 42)}
              />
            )}
          </ChartCard>
        </div>

        <div className="xl:col-span-7">
          <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden h-full">
            <CardHeader className="px-4 py-3.5 border-b border-border/60 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold text-foreground">
                  Support Agent Performance &amp; CSAT Scorecard
                </CardTitle>
                <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                  Resolution volume, client feedback rate, average star rating &amp; CSAT % per agent
                </CardDescription>
              </div>
              {categoryAnalytics.length > 0 && (
                <Badge variant="outline" className="text-[11px] font-medium">
                  {agentAnalytics.length} Agents Tracked
                </Badge>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {agentAnalytics.length === 0 ? (
                <div className="py-16 text-center text-xs text-muted-foreground">
                  No support agent analytics data found for this period.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[340px]">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-muted/50 sticky top-0 z-10 border-b border-border/70">
                      <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        <th className="py-2.5 px-4 font-semibold">Support Agent</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Resolved</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Reviews</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Resp %</th>
                        <th className="py-2.5 px-3 font-semibold">Avg Rating</th>
                        <th className="py-2.5 px-3 font-semibold">CSAT %</th>
                        <th className="py-2.5 px-3 font-semibold">Split (5★/4★/3★/≤2★)</th>
                        {isAdminOrSuperAdmin && <th className="py-2.5 px-4 font-semibold text-right">Filter</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 text-xs">
                      {agentAnalytics.map((agent, idx) => {
                        const initial = (agent.agentName || 'S').charAt(0).toUpperCase();
                        const tone = AVATAR_TONES[idx % AVATAR_TONES.length];
                        const selected = agent.agentId && agentId === agent.agentId;
                        return (
                          <tr
                            key={`${agent.agentId || agent.agentName}-${idx}`}
                            className={cn(
                              'hover:bg-muted/40 transition-colors',
                              selected && 'bg-indigo-50/60 dark:bg-indigo-950/30'
                            )}
                          >
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2.5 min-w-[165px]">
                                <span
                                  className={cn(
                                    'h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
                                    tone
                                  )}
                                >
                                  {initial}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-semibold text-foreground truncate">{agent.agentName}</div>
                                  <div className="text-[11px] text-muted-foreground truncate">{agent.teamName}</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-medium tabular-nums">{agent.resolvedTickets}</td>
                            <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{agent.totalReviews}</td>
                            <td className="py-2.5 px-3 text-right text-muted-foreground tabular-nums">
                              {agent.responseRate}%
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {agent.totalReviews > 0 ? (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold tabular-nums',
                                    getRatingTone(agent.avgRating)
                                  )}
                                >
                                  <Star className="h-3 w-3 fill-current" />
                                  {agent.avgRating.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 min-w-[115px]">
                              {agent.totalReviews > 0 ? (
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-emerald-500"
                                      style={{ width: `${Math.min(100, agent.csatPct)}%` }}
                                    />
                                  </div>
                                  <span className="text-[11px] font-semibold tabular-nums">{agent.csatPct}%</span>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-[11px] font-medium">
                              <span className="text-emerald-600">{agent.star5}</span>
                              {' / '}
                              <span className="text-cyan-600">{agent.star4}</span>
                              {' / '}
                              <span className="text-amber-600">{agent.star3}</span>
                              {' / '}
                              <span className="text-rose-600">{agent.negativeCount}</span>
                            </td>
                            {isAdminOrSuperAdmin && (
                              <td className="py-2.5 px-4 text-right">
                                {agent.agentId ? (
                                  <Button
                                    size="sm"
                                    variant={selected ? 'default' : 'outline'}
                                    onClick={() => {
                                      setAgentId((prev) => (prev === agent.agentId ? 'all' : agent.agentId!));
                                      setPagination((prev) => ({ ...prev, page: 1 }));
                                    }}
                                    className="h-7 px-2.5 text-[11px]"
                                  >
                                    {selected ? 'Selected' : 'View'}
                                  </Button>
                                ) : null}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Category CSAT Mini Strip (when categories exist) */}
      {categoryAnalytics.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {categoryAnalytics.slice(0, 4).map((cat) => (
            <Card key={cat.categoryName} className="border-slate-200/80 dark:border-slate-800">
              <CardContent className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-foreground truncate">{cat.categoryName}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {cat.totalReviews} reviews · {cat.csatPct}% CSAT
                  </div>
                </div>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold shrink-0 tabular-nums',
                    getRatingTone(cat.avgRating)
                  )}
                >
                  <Star className="h-3 w-3 fill-current" />
                  {cat.avgRating.toFixed(1)}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Client Reviews Table */}
      <DataTable
        columns={reviewColumns}
        data={reviews}
        pagination={pagination}
        isLoading={isListLoading}
        onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
        onLimitChange={(limit) => setPagination((prev) => ({ ...prev, page: 1, limit }))}
        search={{
          value: searchQuery,
          onChange: (value) => {
            setSearchQuery(value);
            setPagination((prev) => ({ ...prev, page: 1 }));
          },
          placeholder: 'Search ticket #, client, email, agent, or comment...',
        }}
        filterSlot={
          <Select
            value={sortBy}
            onValueChange={(v) => {
              setSortBy(v);
              setPagination((prev) => ({ ...prev, page: 1 }));
            }}
          >
            <SelectTrigger className="h-9 w-[160px] text-xs">
              <SelectValue placeholder="Sort Order" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest First</SelectItem>
              <SelectItem value="oldest">Oldest First</SelectItem>
              <SelectItem value="highest">Highest Rating</SelectItem>
              <SelectItem value="lowest">Lowest Rating</SelectItem>
            </SelectContent>
          </Select>
        }
        emptyState={{
          icon: Star,
          title: 'No client reviews found',
          description: 'When clients submit their 5-star rating on resolved tickets, all reviews and feedback comments appear here.',
        }}
      />
    </div>
  );
}
