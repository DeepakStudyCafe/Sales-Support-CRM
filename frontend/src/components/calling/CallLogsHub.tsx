"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import {
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Volume2,
  RefreshCw,
  Search,
  User,
  Copy,
} from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export interface CallLogsHubProps {
  initialTab?: 'inbound' | 'outbound' | 'missed';
}

export function CallLogsHub({ initialTab = 'inbound' }: CallLogsHubProps) {
  const searchParams = useSearchParams();
  const router = useRouter();

  // Tab state: 'inbound' | 'outbound' | 'missed'
  const paramTab = searchParams.get('tab') as 'inbound' | 'outbound' | 'missed' | null;
  const [activeTab, setActiveTab] = useState<'inbound' | 'outbound' | 'missed'>(
    paramTab || initialTab
  );

  const [calls, setCalls] = useState<any[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Keep active tab in sync with URL
  useEffect(() => {
    if (paramTab && (paramTab === 'inbound' || paramTab === 'outbound' || paramTab === 'missed')) {
      setActiveTab(paramTab);
    }
  }, [paramTab]);

  const handleTabChange = (val: string) => {
    const newTab = val as 'inbound' | 'outbound' | 'missed';
    setActiveTab(newTab);
    setSearchQuery('');
    setPagination(p => ({ ...p, page: 1 }));
    router.replace(`/calling/inbound?tab=${newTab}`, { scroll: false });
  };

  // Fetch call logs based on active tab
  const fetchCalls = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: any = {
        page: pagination.page,
        limit: pagination.limit,
        search: searchQuery || undefined,
      };

      if (activeTab === 'inbound') {
        params.direction = 'inbound';
      } else if (activeTab === 'outbound') {
        params.direction = 'outbound';
      } else if (activeTab === 'missed') {
        params.status = 'missed';
      }

      const res = await api.get('/calls/history', { params });
      if (res.data.success && res.data.data) {
        setCalls(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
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
      toast.error(err.response?.data?.message || 'Failed to sync logs from IVR Solutions');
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
    // If no direct ID, open 360 profile by phone
    const phone = activeTab === 'outbound' ? (call.customer_number || call.caller_number) : (call.caller_number || call.customer_number);
    return `/contact-360?phone=${encodeURIComponent(phone || '')}`;
  };

  // The 8 requested columns:
  // 1. Name
  // 2. Phone Number
  // 3. Destination DID
  // 4. Status
  // 5. Duration
  // 6. Call Audio Recordings
  // 7. Received At (IST)
  // 8. View User
  const columns: ColumnDef<any>[] = [
    // 1. Name
    {
      key: 'name',
      header: 'Name',
      render: (c) => {
        const displayName = c.contact_name || c.customer_name || c.lead_name;
        const isCustomer = !!(c.customer_id || c.customer_name);
        const isLead = !!(c.lead_id || c.lead_name);

        return (
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-foreground text-sm">
              {displayName || (
                <span className="text-muted-foreground italic text-xs">Unknown / New Contact</span>
              )}
            </span>
            <div className="flex items-center gap-1.5">
              {isCustomer ? (
                <Badge variant="outline" className="text-[10px] h-4 bg-emerald-500/10 text-emerald-600 border-emerald-500/20 px-1 py-0">
                  Customer
                </Badge>
              ) : isLead ? (
                <Badge variant="outline" className="text-[10px] h-4 bg-blue-500/10 text-blue-600 border-blue-500/20 px-1 py-0">
                  Lead
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] h-4 bg-muted text-muted-foreground border-border px-1 py-0">
                  Unmatched
                </Badge>
              )}
              {c.agent_name && (
                <span className="text-[11px] text-muted-foreground truncate max-w-[120px]">
                  • {c.agent_name}
                </span>
              )}
            </div>
          </div>
        );
      },
    },

    // 2. Phone Number
    {
      key: 'phone',
      header: 'Phone Number',
      render: (c) => {
        const phone = activeTab === 'outbound'
          ? (c.customer_number || c.caller_number)
          : (c.caller_number || c.customer_number);

        return (
          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
            <span>{phone || '-'}</span>
            {phone && (
              <button
                type="button"
                onClick={() => copyToClipboard(phone)}
                className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
                title="Copy Number"
              >
                <Copy className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      },
    },

    // 3. Destination DID
    {
      key: 'destination_did',
      header: 'Destination DID',
      render: (c) => {
        const did = activeTab === 'outbound'
          ? (c.caller_number || 'Default DID')
          : (c.customer_number || '01140005000');

        return (
          <div className="flex items-center gap-1 text-xs">
            <span className="font-mono text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded border border-border/60">
              {did}
            </span>
          </div>
        );
      },
    },

    // 4. Status
    {
      key: 'status',
      header: 'Status',
      render: (c) => {
        const st = (c.status || 'initiated').toLowerCase();
        return <StatusBadge status={st} />;
      },
    },

    // 5. Duration
    {
      key: 'duration',
      header: 'Duration',
      render: (c) => (
        <span className="text-xs font-mono text-foreground font-medium">
          {formatDuration(c.duration)}
        </span>
      ),
    },

    // 6. Call Audio Recordings
    {
      key: 'recording',
      header: 'Call Audio Recordings',
      render: (c) => {
        if (c.recording_url) {
          return (
            <div className="flex items-center gap-2">
              <audio
                controls
                src={c.recording_url}
                className="h-7 w-44 rounded"
                preload="none"
              />
            </div>
          );
        }
        return (
          <span className="text-xs text-muted-foreground/60 italic flex items-center gap-1">
            <Volume2 className="h-3 w-3 opacity-40" /> No recording
          </span>
        );
      },
    },

    // 7. Received At (IST)
    {
      key: 'received_at',
      header: activeTab === 'outbound' ? 'Dialed At (IST)' : 'Received At (IST)',
      render: (c) => {
        if (!c.initiated_at) return <span className="text-xs text-muted-foreground">-</span>;
        const d = new Date(c.initiated_at);
        const dateStr = d.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
        const timeStr = d.toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });

        return (
          <div className="flex flex-col text-xs leading-snug">
            <span className="text-muted-foreground/90 font-medium">{dateStr}</span>
            <span className="text-[11px] text-muted-foreground/60 font-mono mt-0.5">{timeStr}</span>
          </div>
        );
      },
    },

    // 8. View User
    {
      key: 'view_user',
      header: 'View User',
      render: (c) => {
        const url = getViewUserLink(c);
        return (
          <Link href={url}>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs font-semibold gap-1.5 text-primary hover:bg-primary/10 hover:text-primary transition-colors border-primary/30"
              title="Open full interaction history, tickets, and user details"
            >
              <User className="h-3.5 w-3.5 text-primary" />
              View User
            </Button>
          </Link>
        );
      },
    },
  ];

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Telephony Calls Hub"
        subtitle="Consolidated CDR records for Inbound, Outbound, and Missed Calls with recordings and User 360 lookup"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling' },
          { label: 'Telephony Calls' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/contact-360">
              <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs font-semibold shadow-2xs">
                <User className="h-3.5 w-3.5 text-primary" /> Client 360 Explorer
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

      {/* Tabs for Inbound Calls, Outbound Calls, and Missed Calls & Callbacks */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3">
          <TabsList className="bg-muted/70 p-1 rounded-xl h-auto flex flex-wrap gap-1">
            <TabsTrigger
              value="inbound"
              className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
            >
              <PhoneIncoming className="h-3.5 w-3.5 text-blue-500" />
              Inbound Calls
            </TabsTrigger>

            <TabsTrigger
              value="outbound"
              className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
            >
              <PhoneOutgoing className="h-3.5 w-3.5 text-emerald-500" />
              Outbound Calls
            </TabsTrigger>

            <TabsTrigger
              value="missed"
              className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
            >
              <PhoneMissed className="h-3.5 w-3.5 text-rose-500" />
              Missed Calls & Callbacks
            </TabsTrigger>
          </TabsList>

          {/* Search bar inside current tab */}
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder={`Search ${activeTab} by phone, name...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 pl-8 text-xs bg-card"
            />
          </div>
        </div>

        {/* Tab 1: Inbound Calls */}
        <TabsContent value="inbound" className="m-0 space-y-4">
          <DataTable
            columns={columns}
            data={calls}
            pagination={pagination}
            isLoading={isLoading}
            onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
            onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
          />
        </TabsContent>

        {/* Tab 2: Outbound Calls */}
        <TabsContent value="outbound" className="m-0 space-y-4">
          <DataTable
            columns={columns}
            data={calls}
            pagination={pagination}
            isLoading={isLoading}
            onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
            onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
          />
        </TabsContent>

        {/* Tab 3: Missed Calls & Callbacks */}
        <TabsContent value="missed" className="m-0 space-y-4">
          <DataTable
            columns={columns}
            data={calls}
            pagination={pagination}
            isLoading={isLoading}
            onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
            onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
