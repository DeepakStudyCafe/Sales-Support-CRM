"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Calendar, CheckCircle2, Clock, AlertTriangle, RefreshCw } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

export default function FollowupReportsPage() {
  const [report, setReport] = useState<any>({ summary: {}, byPriority: [], byType: [], byAgent: [] });
  const [dateRange, setDateRange] = useState('30');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchFollowups = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const days = parseInt(dateRange, 10);
      const dateFrom = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const res = await api.get('/reports/follow-ups', { params: { dateFrom } });
      if (res.data?.success && res.data?.data) {
        setReport(res.data.data);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to load follow-up analytics';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    fetchFollowups();
  }, [fetchFollowups]);

  const summary = report.summary || {};
  const totalTasks = summary.total ?? 0;
  const completedTasks = summary.completed ?? 0;
  const pendingTasks = summary.pending ?? 0;
  const overdueTasks = summary.overdue ?? 0;
  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-up & Task Adherence Reports"
        subtitle="Real-time SQL aggregation across all scheduled follow-ups, team adherence, and closure efficiency"
        breadcrumbs={[
          { label: 'Reports', href: '/reports' },
          { label: 'Follow-up Reports' },
        ]}
        actions={
          <div className="flex items-center gap-3">
            <Select value={dateRange} onValueChange={setDateRange}>
              <SelectTrigger className="w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Last 7 Days</SelectItem>
                <SelectItem value="30">Last 30 Days</SelectItem>
                <SelectItem value="90">Last 90 Days</SelectItem>
                <SelectItem value="365">Past Year</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="icon" onClick={fetchFollowups} disabled={isLoading}>
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        }
      />

      {loadError && (
        <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 flex items-center justify-between text-xs text-destructive">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />{loadError}</span>
          <Button variant="outline" size="sm" onClick={fetchFollowups}>Retry</Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-primary" /> Total Tasks
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '—' : totalTasks}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Completed
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">
              {isLoading ? '—' : completedTasks}{' '}
              <span className="text-xs font-normal text-muted-foreground">({completionRate}%)</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-primary" /> Pending Action
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">{isLoading ? '—' : pendingTasks}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-red-500" /> Overdue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-500">{isLoading ? '—' : overdueTasks}</div>
          </CardContent>
        </Card>
      </div>

      {/* Adherence Overview */}
      <Card>
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-base">Team Follow-up Adherence</CardTitle>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-medium">
              <span>Overall Task Closure Rate</span>
              <span className="font-bold text-primary">{completionRate}%</span>
            </div>
            <div className="h-3 w-full bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all"
                style={{ width: `${completionRate}%` }}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Computed dynamically from all matching follow-up records across the selected date range.
          </p>
        </CardContent>
      </Card>

      {/* Breakdown by Representative */}
      <Card>
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-base">Adherence by Team Member</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Team Member</TableHead>
                <TableHead className="text-right">Total Assigned</TableHead>
                <TableHead className="text-right">Completed</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">Completion Rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(report.byAgent || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-6 text-xs text-muted-foreground">
                    No follow-up tasks found in the selected period.
                  </TableCell>
                </TableRow>
              ) : (
                report.byAgent.map((row: any, idx: number) => {
                  const rate = row.total > 0 ? Math.round((row.completed / row.total) * 100) : 0;
                  return (
                    <TableRow key={idx}>
                      <TableCell className="font-medium">{row.agent}</TableCell>
                      <TableCell className="text-right">{row.total}</TableCell>
                      <TableCell className="text-right text-emerald-600">{row.completed}</TableCell>
                      <TableCell className="text-right text-red-500">{row.overdue}</TableCell>
                      <TableCell className="text-right font-semibold">{rate}%</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
