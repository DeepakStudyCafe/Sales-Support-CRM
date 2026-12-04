"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import {
  TrendingUp,
  BarChart3,
  Users,
  PhoneCall,
  Headphones,
  Calendar,
  Award,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import api from '@/services/api';
import Link from 'next/link';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/utils';

const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#3b82f6', '#8b5cf6'];

export default function ReportsHubPage() {
  const [dateRange, setDateRange] = useState('30');
  const [reportData, setReportData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const days = parseInt(dateRange, 10);
      const dateFrom = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const [salesRes, leadsRes, supportRes] = await Promise.all([
        api.get('/reports/sales', { params: { dateFrom } }),
        api.get('/reports/leads', { params: { dateFrom } }),
        api.get('/reports/support', { params: { dateFrom } }),
      ]);

      setReportData({
        sales: salesRes.data?.data || { summary: {}, pipeline: [], byAgent: [] },
        leads: leadsRes.data?.data || { summary: {}, byStatus: [], bySource: [], byAgent: [] },
        support: supportRes.data?.data || { summary: {}, byAgent: [] },
      });
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to load reporting metrics from database';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const salesSummary = reportData?.sales?.summary || {};
  const leadsSummary = reportData?.leads?.summary || {};
  const supportSummary = reportData?.support?.summary || {};
  const pipeline: any[] = reportData?.sales?.pipeline || [];
  const agentPerformance: any[] = reportData?.sales?.byAgent || [];

  const slaComplianceRate = supportSummary.sla_compliance_rate;

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Reports & Analytics Hub"
        subtitle="Live business intelligence, revenue pipeline, lead funnel, and SLA adherence computed from SQL Server"
        breadcrumbs={[
          { label: 'Reports', href: '/reports' },
          { label: 'Analytics Hub' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Select value={dateRange} onValueChange={setDateRange}>
              <SelectTrigger className="w-[140px] h-9 text-xs">
                <Calendar className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Last 7 Days</SelectItem>
                <SelectItem value="30">Last 30 Days</SelectItem>
                <SelectItem value="90">Last 90 Days</SelectItem>
                <SelectItem value="365">Past Year</SelectItem>
              </SelectContent>
            </Select>

            <Button variant="outline" size="sm" className="h-9" onClick={fetchReports} disabled={isLoading}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>

            <ExcelExportButton
              module="opportunities"
              label="Export Revenue (.xlsx)"
            />
          </div>
        }
      />

      {/* Sub-module Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-border pb-1 overflow-x-auto">
        <button
          className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground shadow-sm"
        >
          <BarChart3 className="h-3.5 w-3.5" />
          Executive Overview
        </button>

        <Link href="/reports/sales">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <TrendingUp className="h-3.5 w-3.5" />
            Sales & Revenue
          </button>
        </Link>

        <Link href="/reports/leads">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <Users className="h-3.5 w-3.5" />
            Leads & Sources
          </button>
        </Link>

        <Link href="/reports/calling">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <PhoneCall className="h-3.5 w-3.5" />
            Telephony Metrics
          </button>
        </Link>

        <Link href="/reports/support">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <Headphones className="h-3.5 w-3.5" />
            Support & SLA
          </button>
        </Link>

        <Link href="/reports/follow-ups">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <Calendar className="h-3.5 w-3.5" />
            Follow-ups
          </button>
        </Link>

        <Link href="/reports/performance">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <Award className="h-3.5 w-3.5" />
            Agent Leaderboard
          </button>
        </Link>
      </div>

      {loadError && (
        <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchReports}>Retry</Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border bg-card shadow-sm">
          <span className="text-xs text-muted-foreground font-medium">Total Pipeline Value</span>
          <p className="text-2xl font-bold mt-2 text-foreground">
            {isLoading ? '—' : formatCurrency(Number(salesSummary.total_pipeline_value || 0))}
          </p>
          <span className="text-[11px] text-emerald-600 font-medium">
            {salesSummary.total_deals ?? 0} deals in selected window
          </span>
        </div>

        <div className="p-4 rounded-xl border bg-card shadow-sm">
          <span className="text-xs text-muted-foreground font-medium">Closed Won Revenue</span>
          <p className="text-2xl font-bold mt-2 text-emerald-600">
            {isLoading ? '—' : formatCurrency(Number(salesSummary.won_value || 0))}
          </p>
          <span className="text-[11px] text-muted-foreground">
            {salesSummary.top_deal_title
              ? `Top won: ${salesSummary.top_deal_title}`
              : `${salesSummary.won_deals ?? 0} won deals`}
          </span>
        </div>

        <div className="p-4 rounded-xl border bg-card shadow-sm">
          <span className="text-xs text-muted-foreground font-medium">Lead Conversion Rate</span>
          <p className="text-2xl font-bold mt-2 text-indigo-600">
            {isLoading ? '—' : `${leadsSummary.conversion_rate ?? 0}%`}
          </p>
          <span className="text-[11px] text-indigo-600 font-medium">
            {leadsSummary.converted ?? 0} of {leadsSummary.total ?? 0} leads converted
          </span>
        </div>

        <div className="p-4 rounded-xl border bg-card shadow-sm">
          <span className="text-xs text-muted-foreground font-medium">SLA Compliance Rate</span>
          <p className="text-2xl font-bold mt-2 text-purple-600">
            {isLoading ? '—' : slaComplianceRate !== null && slaComplianceRate !== undefined ? `${slaComplianceRate}%` : 'N/A'}
          </p>
          <span className="text-[11px] text-purple-600 font-medium">
            {supportSummary.sla_tracked
              ? `${supportSummary.sla_met ?? 0} of ${supportSummary.sla_tracked} SLA tickets on track`
              : 'No SLA-tracked tickets in range'}
          </span>
        </div>
      </div>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between">
              <span>Sales Pipeline by Stage (INR)</span>
              <span className="text-xs font-normal text-muted-foreground">Active & Closed Deals</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 flex items-center justify-center">
              {pipeline.length === 0 ? (
                <p className="text-xs text-muted-foreground">No opportunities recorded in this date range.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pipeline}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(val) => `₹${Math.round(val / 100000)}L`} />
                    <Tooltip formatter={(val: any) => formatCurrency(Number(val))} />
                    <Bar dataKey="total_value" fill="#6366f1" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between">
              <span>Deal Volume Distribution</span>
              <span className="text-xs font-normal text-muted-foreground">Deal Counts</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 flex items-center justify-center">
              {pipeline.length === 0 ? (
                <p className="text-xs text-muted-foreground">No opportunity stage distribution available.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pipeline}
                      dataKey="count"
                      nameKey="stage"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={4}
                    >
                      {pipeline.map((_: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Live Representative Revenue Summary */}
      <Card className="shadow-sm">
        <CardHeader className="pb-2 border-b">
          <CardTitle className="text-sm font-bold">Revenue by Sales Representative</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {agentPerformance.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              No sales rep activity found for the selected date range.
            </div>
          ) : (
            <div className="divide-y">
              {agentPerformance.map((row: any, idx: number) => (
                <div key={idx} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <p className="font-semibold text-foreground">{row.agent_name || row.agent}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.won_deals ?? row.won ?? 0} won / {row.total_opportunities ?? row.opportunities ?? 0} total deals
                    </p>
                  </div>
                  <div className="text-right font-mono font-semibold text-emerald-600">
                    {formatCurrency(Number(row.won_value || 0))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
