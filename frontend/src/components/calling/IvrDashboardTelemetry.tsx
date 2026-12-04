"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import api from '@/services/api';
import {
  PhoneIncoming,
  PhoneOutgoing,
  PhoneForwarded,
  Megaphone,
  ShieldCheck,
  GitBranch,
  Tag,
  RefreshCw,
} from 'lucide-react';

export function IvrDashboardTelemetry() {
  const [data, setData] = useState<any>(null);
  const [dids, setDids] = useState<any[]>([]);
  const [didFilter, setDidFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    api.get('/ivr/dids')
      .then((r) => setDids(r.data?.data || []))
      .catch(() => { /* optional DID filter list */ });
  }, []);

  const loadStats = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/ivr/reports/dashboard', {
        params: {
          dateFrom,
          dateTo,
          did: didFilter !== 'all' ? didFilter : undefined,
        },
      });
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch {
      setData(null);
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, didFilter]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const cats = data?.categories || {};
  const acc = data?.accountSummary || {};
  const cc = data?.clickConnect || {};
  const flowReport: any[] = data?.flowReport || [];
  const tagReport: any[] = data?.tagReport || [];

  const categoryCards = [
    {
      title: 'Incoming Calls',
      icon: PhoneIncoming,
      color: 'text-emerald-600 dark:text-emerald-400',
      stats: cats.incoming || {},
    },
    {
      title: 'Outgoing Calls',
      icon: PhoneOutgoing,
      color: 'text-indigo-600 dark:text-indigo-400',
      stats: cats.outgoing || {},
    },
    {
      title: 'Click2Call',
      icon: PhoneForwarded,
      color: 'text-sky-600 dark:text-sky-400',
      stats: cats.click2call || {},
    },
    {
      title: 'Dialer Calls',
      icon: Megaphone,
      color: 'text-amber-600 dark:text-amber-400',
      stats: cats.dialer || {},
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filter Header */}
      <Card className="border-border shadow-xs">
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold">IVR Multi-Channel Category Analytics</CardTitle>
            <CardDescription className="text-xs">
              Live 5-channel IVR performance metrics across Incoming, Outgoing, Click2Call, Dialer, and Number Masking
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={didFilter} onValueChange={setDidFilter}>
              <SelectTrigger className="h-8 text-xs w-36"><SelectValue placeholder="All DIDs" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All DID Numbers</SelectItem>
                {dids.map((d) => <SelectItem key={d.id} value={d.did_number}>{d.did_number}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input type="date" className="h-8 text-xs w-36" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <Input type="date" className="h-8 text-xs w-36" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={loadStats} disabled={isLoading}>
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {/* Account Footprint Mini-Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-border text-xs">
            <div className="p-2.5 rounded-lg bg-muted/40">
              <span className="text-muted-foreground block text-[11px]">Active DIDs</span>
              <span className="font-bold text-sm">{acc.totalDids ?? dids.length}</span>
            </div>
            <div className="p-2.5 rounded-lg bg-muted/40">
              <span className="text-muted-foreground block text-[11px]">Call Flows</span>
              <span className="font-bold text-sm">{acc.totalFlows ?? 0}</span>
            </div>
            <div className="p-2.5 rounded-lg bg-muted/40">
              <span className="text-muted-foreground block text-[11px]">Departments</span>
              <span className="font-bold text-sm">{acc.totalDepartments ?? 0}</span>
            </div>
            <div className="p-2.5 rounded-lg bg-muted/40">
              <span className="text-muted-foreground block text-[11px]">Queues</span>
              <span className="font-bold text-sm">{acc.totalQueues ?? 0}</span>
            </div>
            <div className="p-2.5 rounded-lg bg-muted/40">
              <span className="text-muted-foreground block text-[11px]">Blocked Numbers</span>
              <span className="font-bold text-sm text-rose-600">{acc.blockedNumbers ?? 0}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5 Category Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        {categoryCards.map((c) => {
          const Icon = c.icon;
          const total = c.stats.total ?? 0;
          const answered = c.stats.answered ?? 0;
          const missed = c.stats.missed ?? 0;
          const avgDur = Math.round(c.stats.avgDuration ?? 0);
          return (
            <Card key={c.title} className="border-border shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-xs font-semibold text-muted-foreground">{c.title}</CardTitle>
                <Icon className={`h-4 w-4 ${c.color}`} />
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                <div className="text-2xl font-bold text-foreground">{total}</div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-emerald-600">Ans: <strong>{answered}</strong></span>
                  <span className="text-rose-600">Miss: <strong>{missed}</strong></span>
                  <span className="text-muted-foreground">Avg: <strong>{avgDur}s</strong></span>
                </div>
              </CardContent>
            </Card>
          );
        })}

        {/* 5th Category: Click Connect Number Masking */}
        <Card className="border-border shadow-xs">
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold text-muted-foreground">Click Connect (Masking)</CardTitle>
            <ShieldCheck className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="text-2xl font-bold text-foreground">{cc.total ?? 0}</div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Single: <strong>{cc.single ?? 0}</strong></span>
              <span>Persist: <strong>{cc.persistent ?? 0}</strong></span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Flow & Tag Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-border shadow-xs">
          <CardHeader className="pb-3 border-b border-border">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-indigo-600" /> Call Flow Breakdown
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b bg-muted/40 text-muted-foreground">
                  <th className="p-3 font-semibold">Call Flow</th>
                  <th className="p-3 font-semibold">Total</th>
                  <th className="p-3 font-semibold">Answered</th>
                  <th className="p-3 font-semibold">Missed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {flowReport.length === 0 ? (
                  <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No call flow metrics in range.</td></tr>
                ) : (
                  flowReport.map((f, idx) => (
                    <tr key={idx}>
                      <td className="p-3 font-semibold">{f.flow_name || 'Direct / Unassigned'}</td>
                      <td className="p-3 font-mono">{f.total}</td>
                      <td className="p-3 font-mono text-emerald-600">{f.answered}</td>
                      <td className="p-3 font-mono text-rose-600">{f.missed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card className="border-border shadow-xs">
          <CardHeader className="pb-3 border-b border-border">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Tag className="h-4 w-4 text-emerald-600" /> Call Disposition / Tag Distribution
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 flex flex-wrap gap-2">
            {tagReport.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 w-full text-center">No call tags recorded in selected date window.</p>
            ) : (
              tagReport.map((t, idx) => (
                <Badge key={idx} variant="outline" className="px-3 py-1.5 text-xs gap-2">
                  <span>{t.tag || 'Untagged'}</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{t.total}</span>
                </Badge>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
