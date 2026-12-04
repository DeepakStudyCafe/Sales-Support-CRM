"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useSocket } from '@/contexts/SocketContext';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Radio,
  RefreshCw,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneCall,
  Users,
  Headphones,
  Mic,
  ShieldAlert,
  ExternalLink,
  Clock,
  Activity,
} from 'lucide-react';

export default function LiveCallsPage() {
  const { socket } = useSocket();
  const { user } = useAuth();
  const [liveCalls, setLiveCalls] = useState<any[]>([]);
  const [providerLiveCalls, setProviderLiveCalls] = useState<any[]>([]);
  const [recentCalls, setRecentCalls] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('all');

  // Supervisor Spy / Listen / Whisper / Barge modal
  const [spyModalOpen, setSpyModalOpen] = useState(false);
  const [spyMode, setSpyMode] = useState<'listen' | 'whisper' | 'barge'>('listen');
  const [spyTarget, setSpyTarget] = useState<any>(null);
  const [supervisorExt, setSupervisorExt] = useState(user?.ivrExtension || '');
  useEffect(() => {
    if (user?.ivrExtension) setSupervisorExt((prev) => prev || user.ivrExtension || '');
  }, [user]);

  const fetchLive = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);
    try {
      const res = await api.get('/calls/live');
      if (res.data?.success && res.data?.data) {
        setLiveCalls(res.data.data.liveCalls || []);
        setProviderLiveCalls(res.data.data.providerLiveCalls || []);
        setRecentCalls(res.data.data.recentCalls || []);
        setAgents(res.data.data.agents || []);
      }
    } catch {
      if (!silent) toast.error('Failed to fetch live call monitor state');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchLive(false);
    const interval = setInterval(() => fetchLive(true), 8000);
    return () => clearInterval(interval);
  }, [fetchLive]);

  useEffect(() => {
    if (!socket) return;
    const onCallEvent = () => {
      fetchLive(true);
    };
    socket.on('ivr:call_event', onCallEvent);
    socket.on('ivr:agent_status', onCallEvent);
    return () => {
      socket.off('ivr:call_event', onCallEvent);
      socket.off('ivr:agent_status', onCallEvent);
    };
  }, [socket, fetchLive]);

  const combinedLive = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const c of liveCalls) {
      const key = String(c.ivr_call_id || c.id);
      map.set(key, { ...c, source: 'crm' });
    }
    for (const p of providerLiveCalls) {
      const key = String(p.call_id || p.recordid || p.id || Math.random());
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          ivr_call_id: key,
          direction: String(p.call_type || p.type || 'inbound').toLowerCase().includes('out')
            ? 'outbound'
            : 'inbound',
          call_type: p.call_type || p.type || 'Incoming',
          status: p.call_status || p.status || 'live',
          caller_phone: p.client_no || p.caller_number || p.from,
          callee_phone: p.did_no || p.agent_no || p.to || p.customer_number,
          caller_number: p.caller_number || p.client_no || p.from,
          customer_number: p.customer_number || p.did_no || p.to,
          did_number: p.did_no || p.did,
          agent_extension: p.ext_no || p.agent_ext,
          agent_name: p.attended_by || p.agent_name,
          created_at: p.call_time || p.start_time || p.initiated_at || new Date().toISOString(),
          initiated_at: p.call_time || p.start_time || p.initiated_at || new Date().toISOString(),
          source: 'provider',
        });
      }
    }
    return Array.from(map.values());
  }, [liveCalls, providerLiveCalls]);

  const filteredLive = React.useMemo(() => {
    if (activeTab === 'all') return combinedLive;
    return combinedLive.filter((c) => {
      const dir = (c.direction || '').toLowerCase();
      const ct = (c.call_type || '').toLowerCase();
      if (activeTab === 'incoming') return dir === 'inbound' && !ct.includes('ctc') && !ct.includes('dial');
      if (activeTab === 'outgoing') return dir === 'outbound' && !ct.includes('ctc') && !ct.includes('dial');
      if (activeTab === 'click2call') return ct.includes('ctc') || ct.includes('click');
      if (activeTab === 'dialer') return ct.includes('dial');
      return true;
    });
  }, [combinedLive, activeTab]);

  const onlineAgentsCount = agents.filter(
    (a) => a.is_online || a.ivr_online_status === 'online' || a.availability_status === 'available'
  ).length;

  const openSpyModal = (call: any, mode: 'listen' | 'whisper' | 'barge') => {
    setSpyTarget(call);
    setSpyMode(mode);
    setSpyModalOpen(true);
  };

  const handleInitiateSpy = async () => {
    if (!supervisorExt.trim()) {
      toast.error('Please enter your supervisor SIP/WebRTC extension');
      return;
    }
    try {
      const targetPhone = spyTarget?.caller_phone || spyTarget?.callee_phone || '';
      const targetDid = spyTarget?.did_number || '';
      await api.post('/calls/click-to-call', {
        agentExtension: supervisorExt.trim(),
        customerPhone: targetPhone,
        did: targetDid || undefined,
      });
      toast.success(`Bridge call triggered to extension ${supervisorExt.trim()} (${spyMode.toUpperCase()})`);
      setSpyModalOpen(false);
    } catch {
      toast.info(
        `Dial feature code from SIP phone (Ext ${supervisorExt.trim()}): Listen *55, Whisper *56, Barge *57 targeting Ext ${spyTarget?.agent_extension || 'N/A'}`
      );
      setSpyModalOpen(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Live Calls & Supervisor Monitor"
        subtitle="Real-time telemetry of active IVR calls, channel breakdowns, agent availability, and live call supervision."
        actions={
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="gap-1.5 px-2.5 py-1 text-xs border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              Auto-Sync 8s
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchLive(true)}
              disabled={isRefreshing}
              className="gap-1.5"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh Now
            </Button>
          </div>
        }
      />

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-border shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">Active Live Calls</p>
              <p className="text-2xl font-bold text-foreground mt-1">{combinedLive.length}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
              <Radio className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-border shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">Inbound Active</p>
              <p className="text-2xl font-bold text-foreground mt-1">
                {combinedLive.filter((c) => (c.direction || '').toLowerCase() === 'inbound').length}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400">
              <PhoneIncoming className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-border shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">Outbound / Click2Call</p>
              <p className="text-2xl font-bold text-foreground mt-1">
                {combinedLive.filter((c) => (c.direction || '').toLowerCase() === 'outbound').length}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400">
              <PhoneOutgoing className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-border shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">Agents Online / Total</p>
              <p className="text-2xl font-bold text-foreground mt-1">
                {onlineAgentsCount} <span className="text-sm font-normal text-muted-foreground">/ {agents.length}</span>
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
              <Users className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Live Calls Feed (2/3 width) */}
        <div className="lg:col-span-2 space-y-4">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Activity className="h-4 w-4 text-emerald-600" /> Active Channels
                </CardTitle>
                <CardDescription className="text-xs">
                  Calls currently ringing or bridged across IVR Solutions trunks
                </CardDescription>
              </div>
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="h-8">
                  <TabsTrigger value="all" className="text-xs h-7 px-2.5">All ({combinedLive.length})</TabsTrigger>
                  <TabsTrigger value="incoming" className="text-xs h-7 px-2.5">Incoming</TabsTrigger>
                  <TabsTrigger value="outgoing" className="text-xs h-7 px-2.5">Outgoing</TabsTrigger>
                  <TabsTrigger value="click2call" className="text-xs h-7 px-2.5">Click2Call</TabsTrigger>
                  <TabsTrigger value="dialer" className="text-xs h-7 px-2.5">Dialer</TabsTrigger>
                </TabsList>
              </Tabs>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <div className="p-10 text-center text-sm text-muted-foreground">Loading live call monitor...</div>
              ) : filteredLive.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <PhoneCall className="h-9 w-9 mx-auto text-muted-foreground/50" />
                  <p className="text-sm font-semibold text-foreground">No Active Live Calls Right Now</p>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Active inbound, outbound, Click2Call, and automated dialer sessions will appear here automatically in real time.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {filteredLive.map((call, idx) => {
                    const isInbound = (call.direction || '').toLowerCase() === 'inbound';
                    const phone = isInbound
                      ? (call.caller_number || call.caller_phone || call.customer_number || call.callee_phone || 'Unknown')
                      : (call.customer_number || call.callee_phone || call.caller_number || call.caller_phone || 'Unknown');
                    const targetContactId = call.customer_id || call.resolved_customer_id || call.lead_id || call.resolved_lead_id;
                    return (
                      <div
                        key={call.id || idx}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`p-2 rounded-lg mt-0.5 ${
                              isInbound
                                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400'
                            }`}
                          >
                            {isInbound ? <PhoneIncoming className="h-4 w-4" /> : <PhoneOutgoing className="h-4 w-4" />}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm text-foreground">
                                {call.contact_name || phone}
                              </span>
                              <Badge variant="outline" className="text-[10px] capitalize">
                                {call.status || 'Live'}
                              </Badge>
                              <Badge variant="secondary" className="text-[10px]">
                                {call.call_type || (isInbound ? 'Incoming' : 'Outgoing')}
                              </Badge>
                            </div>
                            <div className="text-xs text-muted-foreground mt-1 flex items-center gap-3 flex-wrap">
                              <span className="font-mono">{phone}</span>
                              {call.did_number && <span>DID: <span className="font-mono">{call.did_number}</span></span>}
                              <span>
                                Agent: <strong>{call.agent_name || (call.agent_extension ? `Ext ${call.agent_extension}` : 'Queue / Routing')}</strong>
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1"
                            onClick={() => openSpyModal(call, 'listen')}
                          >
                            <Headphones className="h-3 w-3" /> Listen
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1"
                            onClick={() => openSpyModal(call, 'whisper')}
                          >
                            <Mic className="h-3 w-3" /> Whisper
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1"
                            onClick={() => openSpyModal(call, 'barge')}
                          >
                            <ShieldAlert className="h-3 w-3" /> Barge
                          </Button>
                          {targetContactId && (
                            <Link href={`/contact-360?id=${targetContactId}`}>
                              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1">
                                <ExternalLink className="h-3 w-3" /> 360
                              </Button>
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent Completed Calls Strip */}
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Clock className="h-4 w-4 text-muted-foreground" /> Recent Activity Feed
                </CardTitle>
              </div>
              <Link href="/calling/inbound">
                <Button variant="ghost" size="sm" className="text-xs h-7">
                  Open Call Logs Hub
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {recentCalls.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">No recent call telemetry yet.</div>
              ) : (
                <div className="divide-y divide-border">
                  {recentCalls.slice(0, 8).map((rc, i) => {
                    const rcPhone = (rc.direction || '').toLowerCase() === 'outbound'
                      ? (rc.customer_number || rc.callee_phone || rc.caller_number)
                      : (rc.caller_number || rc.caller_phone || rc.customer_number);
                    const dur = rc.duration ?? rc.duration_seconds ?? 0;
                    return (
                      <div key={rc.id || i} className="px-4 py-2.5 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Badge variant="outline" className="text-[10px] capitalize shrink-0">
                            {rc.direction || 'call'}
                          </Badge>
                          <span className="font-medium text-foreground truncate">
                            {rc.contact_name || rcPhone || 'Unknown'}
                          </span>
                          <span className="text-muted-foreground font-mono hidden sm:inline">
                            {rcPhone}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 text-muted-foreground">
                          <span>{rc.agent_name || rc.attended_by || (rc.agent_extension ? `Ext ${rc.agent_extension}` : '-')}</span>
                          <span className="font-mono">{dur ? `${dur}s` : '0s'}</span>
                          <Badge variant="secondary" className="text-[10px] capitalize">
                            {rc.status || 'logged'}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Agent Presence Sidebar (1/3 width) */}
        <Card className="border-border shadow-xs h-fit">
          <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Users className="h-4 w-4 text-indigo-600" /> Agent Status Board
              </CardTitle>
              <CardDescription className="text-xs">Live availability & SIP extensions</CardDescription>
            </div>
            <Link href="/calling/agents">
              <Button variant="ghost" size="sm" className="h-7 text-xs">
                Manage
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0 max-h-[540px] overflow-y-auto">
            {agents.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">No agents configured.</div>
            ) : (
              <div className="divide-y divide-border">
                {agents.map((ag) => {
                  const status = String(
                    ag.ivr_online_status || ag.availability_status || (ag.is_online ? 'online' : 'offline')
                  ).toLowerCase();
                  const isOnline = status === 'online' || status === 'available';
                  const isOnCall = status.includes('call') || status === 'busy';
                  return (
                    <div key={ag.id} className="px-4 py-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">{ag.full_name || ag.name}</p>
                        <p className="text-[11px] text-muted-foreground font-mono truncate">
                          Ext: {ag.agent_extension || ag.extension || 'Unassigned'} {ag.voip_type ? `• ${ag.voip_type}` : ''}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-[10px] capitalize shrink-0 ${
                          isOnCall
                            ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300'
                            : isOnline
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {status}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Supervisor Spy Modal */}
      <Dialog open={spyModalOpen} onOpenChange={setSpyModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="capitalize">{spyMode} Live Call</DialogTitle>
            <DialogDescription className="text-xs">
              Supervise active call with <strong>{spyTarget?.caller_phone || 'Caller'}</strong> (Agent Ext{' '}
              {spyTarget?.agent_extension || 'N/A'}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="p-3 rounded-lg bg-muted/50 border border-border space-y-1 text-muted-foreground">
              <p className="font-semibold text-foreground">Mode: {spyMode.toUpperCase()}</p>
              {spyMode === 'listen' && <p>Silent monitor: hear both parties without being heard.</p>}
              {spyMode === 'whisper' && <p>Coach mode: speak directly to the agent without the caller hearing.</p>}
              {spyMode === 'barge' && <p>3-way conference: join both agent and caller on the line.</p>}
            </div>
            <div className="space-y-1.5">
              <label className="font-medium text-foreground block">Your Supervisor Extension / Phone</label>
              <Input
                placeholder="e.g. 100 or 98XXXXXXXX"
                value={supervisorExt}
                onChange={(e) => setSupervisorExt(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSpyModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={handleInitiateSpy}>
              Start {spyMode}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
