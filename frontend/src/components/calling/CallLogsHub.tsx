"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import {
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Volume2,
  User,
  Search,
  RefreshCw,
  Copy,
  Clock,
  Calendar,
  Headphones,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  PhoneCall,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export interface CallLogsHubProps {
  initialTab?: 'inbound' | 'outbound' | 'missed';
}

export function CallLogsHub({ initialTab = 'inbound' }: CallLogsHubProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabFromQuery = searchParams.get('tab') as 'inbound' | 'outbound' | 'missed' | null;

  const [activeTab, setActiveTab] = useState<'inbound' | 'outbound' | 'missed'>(
    tabFromQuery || initialTab
  );

  const [calls, setCalls] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [pagination, setPagination] = useState({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  // Sync tab change with URL query parameter
  const handleTabChange = (val: string) => {
    const newTab = val as 'inbound' | 'outbound' | 'missed';
    setActiveTab(newTab);
    setPagination((prev) => ({ ...prev, page: 1 }));
    router.replace(`/calling/inbound?tab=${newTab}`);
  };

  // Fetch calls based on activeTab
  const fetchCalls = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: any = {
        page: pagination.page,
        limit: pagination.limit,
      };

      if (searchQuery.trim()) {
        params.search = searchQuery.trim();
      }

      if (activeTab === 'inbound') {
        params.direction = 'inbound';
      } else if (activeTab === 'outbound') {
        params.direction = 'outbound';
      } else if (activeTab === 'missed') {
        params.status = 'missed';
      }

      const res = await api.get('/calls/history', { params });
      if (res.data?.success && res.data?.data) {
        setCalls(res.data.data);
        if (res.data.pagination) {
          setPagination(res.data.pagination);
        }
      }
    } catch {
      toast.error(`Failed to load ${activeTab} call logs`);
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, pagination.page, pagination.limit, searchQuery]);

  useEffect(() => {
    fetchCalls();
  }, [fetchCalls]);

  // Sync CDR logs & recordings from IVR Solutions
  const handleSyncLogs = async () => {
    setIsSyncing(true);
    try {
      const res = await api.post('/calls/sync-logs');
      if (res.data?.success) {
        toast.success(res.data.message || 'Call logs & recordings synced from IVR Solutions');
        fetchCalls();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync logs from IVR Solutions');
    } finally {
      setIsSyncing(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`Copied ${text} to clipboard`);
  };

  const formatDuration = (seconds?: number) => {
    if (!seconds || seconds <= 0) return '-';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${secs < 10 ? `0${secs}` : secs}s`;
  };

  // Compute View User 360 link
  const getViewUserLink = (call: any) => {
    if (call.customer_id || call.resolved_customer_id) {
      return `/contact-360?id=${call.customer_id || call.resolved_customer_id}`;
    }
    if (call.lead_id || call.resolved_lead_id) {
      return `/contact-360?id=${call.lead_id || call.resolved_lead_id}`;
    }
    const phone =
      activeTab === 'outbound'
        ? call.customer_number || call.caller_number
        : call.caller_number || call.customer_number;
    return `/contact-360?phone=${encodeURIComponent(phone || '')}`;
  };

  // Format IST Date & Time
  const formatIST = (dateStr?: string) => {
    if (!dateStr) return { date: '-', time: '-' };
    const d = new Date(dateStr);
    const dateFormatted = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const timeFormatted = d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return { date: dateFormatted, time: `${timeFormatted} IST` };
  };

  // Status renderer with light pastel badge colors
  const renderStatusBadge = (status?: string) => {
    const st = (status || 'initiated').toLowerCase();
    if (st === 'answered' || st === 'completed') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
          Answered
        </span>
      );
    }
    if (st === 'missed') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />
          Missed
        </span>
      );
    }
    if (st === 'busy' || st === 'no-answer' || st === 'no answer') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0" />
          Busy
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">
        <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
        {status || 'Initiated'}
      </span>
    );
  };

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto">
      {/* 1. Page Header */}
      <PageHeader
        title="Telephony Calls Hub"
        subtitle="Unified CDR call records for Inbound, Outbound, and Missed calls with cloud audio recordings and instant User 360 lookup"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling' },
          { label: 'Telephony Calls Hub' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/contact-360">
              <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs font-semibold border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xs">
                <User className="h-3.5 w-3.5 text-indigo-600" /> Client 360 Explorer
              </Button>
            </Link>

            <Button
              size="sm"
              variant="default"
              onClick={handleSyncLogs}
              disabled={isSyncing}
              className="h-9 gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing Logs...' : 'Sync IVR Logs'}
            </Button>
          </div>
        }
      />

      {/* 2. Tabs Bar for Inbound, Outbound, and Missed Calls */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <TabsList className="bg-slate-100 dark:bg-slate-800 p-1 rounded-lg h-auto flex flex-wrap gap-1">
            <TabsTrigger
              value="inbound"
              className="px-4 py-1.5 text-xs font-bold gap-2 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-blue-700 dark:data-[state=active]:text-blue-400 data-[state=active]:shadow-2xs transition-all"
            >
              <PhoneIncoming className="h-3.5 w-3.5 text-blue-600" />
              Inbound Calls
            </TabsTrigger>

            <TabsTrigger
              value="outbound"
              className="px-4 py-1.5 text-xs font-bold gap-2 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-emerald-700 dark:data-[state=active]:text-emerald-400 data-[state=active]:shadow-2xs transition-all"
            >
              <PhoneOutgoing className="h-3.5 w-3.5 text-emerald-600" />
              Outbound Calls
            </TabsTrigger>

            <TabsTrigger
              value="missed"
              className="px-4 py-1.5 text-xs font-bold gap-2 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-rose-700 dark:data-[state=active]:text-rose-400 data-[state=active]:shadow-2xs transition-all"
            >
              <PhoneMissed className="h-3.5 w-3.5 text-rose-600" />
              Missed Calls & Callbacks
            </TabsTrigger>
          </TabsList>

          {/* Search bar inside current tab */}
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              placeholder={`Search ${activeTab} calls by phone, agent, name...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 pl-8 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
            />
          </div>
        </div>

        {/* 3. Enhanced Call Logs Table with 8 Required Columns */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">1. Name</th>
                  <th className="py-3 px-4">2. Phone Number</th>
                  <th className="py-3 px-3">3. Destination DID</th>
                  <th className="py-3 px-3">4. Status</th>
                  <th className="py-3 px-3">5. Duration</th>
                  <th className="py-3 px-4">6. Call Audio Recordings</th>
                  <th className="py-3 px-4">
                    7. {activeTab === 'outbound' ? 'Dialed At (IST)' : 'Received At (IST)'}
                  </th>
                  <th className="py-3 px-4 text-right">8. View User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="py-14 text-center">
                      <LoadingSpinner size="md" text={`Loading ${activeTab} call logs...`} />
                    </td>
                  </tr>
                ) : calls.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-slate-500">
                      <div className="max-w-xs mx-auto space-y-2">
                        <PhoneCall className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                        <p className="font-semibold text-slate-700 dark:text-slate-300">
                          No {activeTab} calls found
                        </p>
                        <p className="text-xs text-slate-400">
                          {searchQuery
                            ? 'No call records matched your search query.'
                            : 'Click "Sync IVR Logs" above to fetch latest CDR entries.'}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  calls.map((c, idx) => {
                    const displayName = c.contact_name || c.customer_name || c.lead_name;
                    const isCustomer = Boolean(c.customer_id || c.customer_name);
                    const isLead = Boolean(c.lead_id || c.lead_name);

                    const phone =
                      activeTab === 'outbound'
                        ? c.customer_number || c.caller_number
                        : c.caller_number || c.customer_number;

                    const did =
                      activeTab === 'outbound'
                        ? c.caller_number || 'Default DID'
                        : c.customer_number || '01140005000';

                    const { date: istDate, time: istTime } = formatIST(c.initiated_at);
                    const viewUserUrl = getViewUserLink(c);

                    // Alternating subtle zebra row background
                    const isEven = idx % 2 === 0;

                    return (
                      <tr
                        key={c.id || idx}
                        className={`transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/50 ${
                          isEven ? 'bg-white dark:bg-slate-900/40' : 'bg-slate-50/30 dark:bg-slate-900/80'
                        }`}
                      >
                        {/* 1. Name */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                isCustomer
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300'
                                  : isLead
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {(displayName?.[0] || 'U').toUpperCase()}
                            </div>
                            <div className="flex flex-col min-w-0">
                              <Link
                                href={viewUserUrl}
                                className="font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline truncate max-w-[160px]"
                                title="Open Client 360° Profile"
                              >
                                {displayName || 'Unknown Contact'}
                              </Link>
                              {(c.contact_email || c.customer_email || c.lead_email) && (
                                <span className="text-[11px] text-slate-500 truncate max-w-[175px]">
                                  {c.contact_email || c.customer_email || c.lead_email}
                                </span>
                              )}
                              <div className="flex items-center gap-1.5 mt-0.5">
                                {isCustomer ? (
                                  <span className="inline-flex items-center px-1.5 py-0 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Customer
                                  </span>
                                ) : isLead ? (
                                  <span className="inline-flex items-center px-1.5 py-0 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    Lead
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0 rounded text-[9px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                    Caller
                                  </span>
                                )}
                                {c.agent_name && (
                                  <span className="text-[11px] text-slate-500 truncate max-w-[110px]" title={c.agent_name}>
                                    • {c.agent_name}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Phone Number */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200 font-semibold text-xs">
                            <span className="bg-slate-100/80 dark:bg-slate-800/80 px-2 py-0.5 rounded border border-slate-200/80 dark:border-slate-700">
                              {phone || '-'}
                            </span>
                            {phone && (
                              <button
                                type="button"
                                onClick={() => copyToClipboard(phone)}
                                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 transition-colors"
                                title="Copy Number"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>

                        {/* 3. Destination DID */}
                        <td className="py-3 px-3">
                          <span className="font-mono text-slate-600 dark:text-slate-400 text-[11px] bg-slate-50 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                            {did}
                          </span>
                        </td>

                        {/* 4. Status */}
                        <td className="py-3 px-3">
                          {renderStatusBadge(c.status)}
                        </td>

                        {/* 5. Duration */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <Clock className="h-3 w-3 text-slate-400" />
                            <span>{formatDuration(c.duration)}</span>
                          </div>
                        </td>

                        {/* 6. Call Audio Recordings */}
                        <td className="py-3 px-4">
                          {c.recording_url ? (
                            <div className="flex items-center gap-1.5">
                              <audio
                                controls
                                src={c.recording_url}
                                className="h-7 w-44 rounded"
                                preload="none"
                              />
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic flex items-center gap-1">
                              <Volume2 className="h-3 w-3 opacity-40" /> No recording
                            </span>
                          )}
                        </td>

                        {/* 7. Received At (IST) */}
                        <td className="py-3 px-4">
                          <div className="flex flex-col text-xs leading-snug">
                            <span className="text-slate-700 dark:text-slate-300 font-medium">
                              {istDate}
                            </span>
                            <span className="text-[11px] text-slate-500 font-mono mt-0.5">
                              {istTime}
                            </span>
                          </div>
                        </td>

                        {/* 8. View User */}
                        <td className="py-3 px-4 text-right">
                          <Link href={viewUserUrl}>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-[11px] font-bold text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 border-indigo-200 dark:border-indigo-800 gap-1 shadow-2xs"
                              title="Inspect full user interaction history and tickets in Contact 360"
                            >
                              <User className="h-3 w-3" />
                              View User
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {pagination.totalPages > 1 && (
            <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Page <span className="font-bold text-slate-800 dark:text-slate-200">{pagination.page}</span> of{' '}
                <span className="font-bold text-slate-800 dark:text-slate-200">{pagination.totalPages}</span> ({pagination.total} total calls)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pagination.page <= 1}
                  onClick={() => setPagination((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
                  className="h-8 px-2.5 text-xs font-semibold"
                >
                  <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPagination((prev) => ({ ...prev, page: Math.min(prev.totalPages, prev.page + 1) }))}
                  className="h-8 px-2.5 text-xs font-semibold"
                >
                  Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      </Tabs>
    </div>
  );
}
