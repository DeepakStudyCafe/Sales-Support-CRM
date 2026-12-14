"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import { Webhook, Plus, Trash2, RefreshCw, ScrollText, Database } from 'lucide-react';

export function IvrWebhooksAndLogs() {
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [apiLogs, setApiLogs] = useState<any[]>([]);
  const [logTypeFilter, setLogTypeFilter] = useState('all');
  const [syncingItem, setSyncingItem] = useState<string | null>(null);

  const [whModalOpen, setWhModalOpen] = useState(false);
  const [whForm, setWhForm] = useState({
    url: '',
    secret_key: '',
    eventsText: 'call.initiated,call.answered,call.completed,call.missed',
  });

  const loadData = useCallback(async () => {
    try {
      const [whRes, logRes] = await Promise.all([
        api.get('/ivr/webhooks'),
        api.get('/ivr/api-logs', {
          params: { logType: logTypeFilter !== 'all' ? logTypeFilter : undefined },
        }),
      ]);
      setWebhooks(whRes.data?.data || []);
      setApiLogs(logRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load IVR webhooks or API logs');
    }
  }, [logTypeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveWebhook = async () => {
    if (!whForm.url.trim()) {
      toast.error('Webhook URL is required');
      return;
    }
    try {
      await api.post('/ivr/webhooks', {
        url: whForm.url.trim(),
        secret_key: whForm.secret_key.trim(),
        events: whForm.eventsText.split(',').map((e) => e.trim()).filter(Boolean),
      });
      toast.success('Webhook endpoint saved & subscribed');
      setWhModalOpen(false);
      setWhForm({ url: '', secret_key: '', eventsText: 'call.initiated,call.answered,call.completed,call.missed' });
      loadData();
    } catch {
      toast.error('Failed to add webhook');
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    try {
      await api.delete(`/ivr/webhooks/${id}`);
      toast.success('Webhook deleted');
      loadData();
    } catch {
      toast.error('Failed to remove webhook');
    }
  };

  const triggerSync = async (key: string, endpoint: string, label: string) => {
    setSyncingItem(key);
    try {
      const res = await api.post(endpoint);
      toast.success(res.data?.message || `${label} synced cleanly`);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || `Failed to sync ${label}`);
    } finally {
      setSyncingItem(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Provider Sync Hub */}
      <Card className="border-border shadow-xs">
        <CardHeader className="pb-3 border-b border-border">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Database className="h-4 w-4 text-indigo-600" /> One-Click IVR Provider Sync Hub
          </CardTitle>
          <CardDescription className="text-xs">
            Pull real-time DIDs, Call Flows, Audio Prompts, Agents, and Call CDR history directly from IVR Solutions
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 flex flex-wrap gap-2">
          {[
            { key: 'dids', endpoint: '/ivr/dids/sync', label: 'Sync DIDs' },
            { key: 'flows', endpoint: '/ivr/call-flows/sync', label: 'Sync Call Flows' },
            { key: 'audios', endpoint: '/ivr/audios/sync', label: 'Sync Audios' },
            { key: 'agents', endpoint: '/ivr/agents/sync', label: 'Sync Agents' },
            { key: 'cc', endpoint: '/ivr/click-connect/sync', label: 'Sync Click Connect' },
            { key: 'cdr', endpoint: '/calls/sync-logs', label: 'Sync CDR Logs' },
          ].map((item) => (
            <Button
              key={item.key}
              size="sm"
              variant="outline"
              disabled={syncingItem === item.key}
              onClick={() => triggerSync(item.key, item.endpoint, item.label)}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingItem === item.key ? 'animate-spin' : ''}`} />
              {item.label}
            </Button>
          ))}
        </CardContent>
      </Card>

      {/* Outbound Webhooks Manager */}
      <Card className="border-border shadow-xs">
        <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Webhook className="h-4 w-4 text-emerald-600" /> Custom IVR Event Webhooks
            </CardTitle>
            <CardDescription className="text-xs">
              Forward Call Logs & Live Call Events to downstream CRM automations or analytics endpoints
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setWhModalOpen(true)} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
            <Plus className="h-3.5 w-3.5" /> Add Webhook
          </Button>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b bg-muted/40 text-muted-foreground">
                <th className="p-3 font-semibold">Target URL</th>
                <th className="p-3 font-semibold">Subscribed Events</th>
                <th className="p-3 font-semibold">Status</th>
                <th className="p-3 font-semibold text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {webhooks.length === 0 ? (
                <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No outbound webhooks registered.</td></tr>
              ) : (
                webhooks.map((w) => (
                  <tr key={w.id}>
                    <td className="p-3 font-mono text-indigo-600 dark:text-indigo-400">{w.url}</td>
                    <td className="p-3 text-muted-foreground">{w.events_json || 'All Call Events'}</td>
                    <td className="p-3">
                      <Badge variant="outline" className="text-[10px]">Active</Badge>
                    </td>
                    <td className="p-3 text-right">
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-600" onClick={() => handleDeleteWebhook(w.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* IVR API & Webhook Execution Logs */}
      <Card className="border-border shadow-xs">
        <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-sky-600" /> IVR API & Webhook Audit Logs
            </CardTitle>
            <CardDescription className="text-xs">
              Live request/response traces for CallFlow, After Call, API calls, and inbound webhooks
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select value={logTypeFilter} onValueChange={setLogTypeFilter}>
              <SelectTrigger className="h-8 text-xs w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Log Types</SelectItem>
                <SelectItem value="Api">API Calls</SelectItem>
                <SelectItem value="Webhook">Inbound Webhook</SelectItem>
                <SelectItem value="CallFlow">CallFlow API Logs</SelectItem>
                <SelectItem value="After Call">After Call API Logs</SelectItem>
                <SelectItem value="FunctionsCall">FunctionsCall Logs</SelectItem>
                <SelectItem value="ConditionCheck">Condition Check Logs</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={loadData}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b bg-muted/40 text-muted-foreground">
                <th className="p-3 font-semibold">Timestamp</th>
                <th className="p-3 font-semibold">Type</th>
                <th className="p-3 font-semibold">Method & Endpoint</th>
                <th className="p-3 font-semibold">Status</th>
                <th className="p-3 font-semibold">Payload Snippet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {apiLogs.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No API or webhook execution logs recorded yet.</td></tr>
              ) : (
                apiLogs.slice(0, 50).map((log) => (
                  <tr key={log.id} className="hover:bg-muted/20">
                    <td className="p-3 whitespace-nowrap text-muted-foreground">
                      {log.created_at ? new Date(log.created_at).toLocaleString() : '-'}
                    </td>
                    <td className="p-3"><Badge variant="outline" className="text-[10px]">{log.log_type}</Badge></td>
                    <td className="p-3 font-mono text-[11px]">{log.method} {log.endpoint}</td>
                    <td className="p-3">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${Number(log.status_code) < 400 ? 'text-emerald-600 border-emerald-200' : 'text-rose-600 border-rose-200'}`}
                      >
                        {log.status_code}
                      </Badge>
                    </td>
                    <td className="p-3 font-mono text-[11px] max-w-xs truncate text-muted-foreground">
                      {log.response_payload || log.request_payload || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Add Webhook Dialog */}
      <Dialog open={whModalOpen} onOpenChange={setWhModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Register Outbound IVR Webhook</DialogTitle></DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">Receiver URL *</Label>
              <Input value={whForm.url} onChange={(e) => setWhForm({ ...whForm, url: e.target.value })} placeholder="https://example.com/webhooks/ivr" className="font-mono" />
            </div>
            <div>
              <Label className="text-xs">Signing Secret (optional)</Label>
              <Input value={whForm.secret_key} onChange={(e) => setWhForm({ ...whForm, secret_key: e.target.value })} placeholder="whsec_..." />
            </div>
            <div>
              <Label className="text-xs">Events (CSV)</Label>
              <Input value={whForm.eventsText} onChange={(e) => setWhForm({ ...whForm, eventsText: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setWhModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={handleSaveWebhook}>Save Webhook</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
