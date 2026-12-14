"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  PhoneCall,
  Phone,
  CheckCircle,
  Delete,
  ShieldCheck,
  ListChecks,
  Ban,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import api from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

export default function ClickToCallPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('dialpad');

  // Reference Data
  const [dids, setDids] = useState<any[]>([]);
  const [dialLists, setDialLists] = useState<any[]>([]);
  const [clickConnectLogs, setClickConnectLogs] = useState<any[]>([]);
  const [blockedNumbers, setBlockedNumbers] = useState<any[]>([]);

  // Dial Pad State (bound to authenticated user's mapped IVR extension, never silently defaulting to 101)
  const [agentExtension, setAgentExtension] = useState<string>(
    user?.ivrExtension || (user as any)?.ivr_extension || ''
  );
  useEffect(() => {
    const ext = user?.ivrExtension || (user as any)?.ivr_extension;
    if (ext) {
      setAgentExtension((prev: string) => prev || ext);
    }
  }, [user]);
  const [customerPhone, setCustomerPhone] = useState('');
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qp = new URLSearchParams(window.location.search).get('phone');
      if (qp) setCustomerPhone(qp);
    }
  }, []);
  const [selectedDid, setSelectedDid] = useState('');
  const [isCalling, setIsCalling] = useState(false);

  // Active Call & Disposition State
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [disposition, setDisposition] = useState('Interested');
  const [dispositionNotes, setDispositionNotes] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [followUpDate, setFollowUpDate] = useState('');
  const [isSavingDisposition, setIsSavingDisposition] = useState(false);

  // Dial Lists Modal
  const [listModalOpen, setListModalOpen] = useState(false);
  const [listForm, setListForm] = useState({ name: '', description: '', numbersText: '' });

  // Click Connect (Masking) Form
  const [ccForm, setCcForm] = useState({
    first_phone: '',
    second_phone: '',
    did: '',
    mode: 'single',
    expiry_seconds: 3600,
  });
  const [isConnectingMask, setIsConnectingMask] = useState(false);
  const [isSyncingCc, setIsSyncingCc] = useState(false);

  // Block Caller Form
  const [blockPhone, setBlockPhone] = useState('');
  const [blockReason, setBlockReason] = useState('');

  const loadIvrResources = useCallback(async () => {
    try {
      const [dRes, dlRes, ccRes, blkRes, myCfgRes] = await Promise.all([
        api.get('/ivr/dids'),
        api.get('/ivr/dial-lists'),
        api.get('/ivr/click-connect'),
        api.get('/ivr/blocked-numbers'),
        api.get('/calls/my-agent-config').catch(() => ({ data: { success: false, data: null } })),
      ]);
      const myCfg = myCfgRes.data?.data;
      if (myCfg?.ivrExtension) {
        setAgentExtension((prev: string) => prev || myCfg.ivrExtension);
      }
      let fetchedDids = dRes.data?.data || [];
      if (fetchedDids.length === 0 && myCfg?.didNumber) {
        fetchedDids = [{ id: 'mapped-did', did_number: myCfg.didNumber, label: 'Assigned Agent DID' }];
      }
      setDids(fetchedDids);
      const preferredDid = myCfg?.didNumber || fetchedDids[0]?.did_number || '';
      if (preferredDid) {
        setSelectedDid((prev) => prev || preferredDid);
        setCcForm((prev) => ({ ...prev, did: prev.did || preferredDid }));
      }
      setDialLists(dlRes.data?.data || []);
      setClickConnectLogs(ccRes.data?.data || []);
      setBlockedNumbers(blkRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load IVR calling resources');
    }
  }, []);

  useEffect(() => {
    loadIvrResources();
  }, [loadIvrResources]);

  const handleDigitClick = (digit: string) => {
    setCustomerPhone((prev) => prev + digit);
  };

  const handleBackspace = () => {
    setCustomerPhone((prev) => prev.slice(0, -1));
  };

  const handleCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentExtension.trim() || !customerPhone.trim()) {
      toast.error('Please specify both Agent Extension and Customer Phone');
      return;
    }

    setIsCalling(true);
    try {
      const res = await api.post('/calls/click-to-call', {
        agentExtension: agentExtension.trim(),
        customerPhone: customerPhone.trim(),
        did: selectedDid || undefined,
      });

      if (res.data?.success) {
        toast.success('Bridge call initiated! Your extension will ring shortly.');
        setActiveCallId(res.data.data?.callId || null);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate bridge call');
    } finally {
      setIsCalling(false);
    }
  };

  const handleSaveDisposition = async () => {
    if (!activeCallId) {
      toast.error('Initiate a call first to record call disposition');
      return;
    }

    setIsSavingDisposition(true);
    try {
      const res = await api.post(`/calls/${activeCallId}/disposition`, {
        disposition,
        notes: dispositionNotes,
        followUpRequired,
        followUpDatetime: followUpRequired && followUpDate ? followUpDate : undefined,
      });

      if (res.data?.success) {
        toast.success('Call disposition & notes saved!');
        setActiveCallId(null);
        setDispositionNotes('');
        setFollowUpRequired(false);
        setFollowUpDate('');
      }
    } catch {
      toast.error('Failed to save call disposition');
    } finally {
      setIsSavingDisposition(false);
    }
  };

  const handleCreateDialList = async () => {
    if (!listForm.name.trim()) {
      toast.error('Dial list name is required');
      return;
    }
    const numbers = listForm.numbersText
      .split(/[\n,]+/)
      .map((n) => n.trim())
      .filter(Boolean);
    if (!numbers.length) {
      toast.error('Add at least one phone number');
      return;
    }
    try {
      await api.post('/ivr/dial-lists', {
        name: listForm.name.trim(),
        description: listForm.description.trim(),
        numbers,
      });
      toast.success(`Dial list created with ${numbers.length} numbers`);
      setListModalOpen(false);
      setListForm({ name: '', description: '', numbersText: '' });
      loadIvrResources();
    } catch {
      toast.error('Failed to save dial list');
    }
  };

  const handleDeleteDialList = async (id: string) => {
    try {
      await api.delete(`/ivr/dial-lists/${id}`);
      toast.success('Dial list deleted');
      loadIvrResources();
    } catch {
      toast.error('Failed to delete dial list');
    }
  };

  const handleInitiateMasking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ccForm.first_phone.trim() || !ccForm.second_phone.trim() || !ccForm.did.trim()) {
      toast.error('First party, second party, and DID number are required');
      return;
    }
    setIsConnectingMask(true);
    try {
      await api.post('/ivr/click-connect', ccForm);
      toast.success('Click Connect masked session initiated');
      setCcForm((p) => ({ ...p, first_phone: '', second_phone: '' }));
      loadIvrResources();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate number masking call');
    } finally {
      setIsConnectingMask(false);
    }
  };

  const handleSyncMasking = async () => {
    setIsSyncingCc(true);
    try {
      const res = await api.post('/ivr/click-connect/sync');
      toast.success(res.data?.message || 'Synced Click Connect masking logs');
      loadIvrResources();
    } catch {
      toast.error('Failed to sync Click Connect logs');
    } finally {
      setIsSyncingCc(false);
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockPhone.trim()) {
      toast.error('Phone number is required');
      return;
    }
    try {
      await api.post('/ivr/blocked-numbers', { phone: blockPhone.trim(), reason: blockReason.trim() || 'Spam / Manual Block' });
      toast.success(`Blocked ${blockPhone.trim()}`);
      setBlockPhone('');
      setBlockReason('');
      loadIvrResources();
    } catch {
      toast.error('Failed to add blocked number');
    }
  };

  const handleUnblock = async (id: string) => {
    try {
      await api.delete(`/ivr/blocked-numbers/${id}`);
      toast.success('Number unblocked');
      loadIvrResources();
    } catch {
      toast.error('Failed to unblock number');
    }
  };

  const dialFromList = (num: string) => {
    setCustomerPhone(num);
    setActiveTab('dialpad');
    toast.info(`Loaded ${num} into Dial Pad`);
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Click-to-Call, Masking & Blocklist"
        subtitle="Outbound dialer, dial lists, and masking"
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="w-fit max-w-full flex flex-wrap items-center justify-start h-auto gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-3.5 [&_[role=tab]]:py-2 [&_[role=tab]]:text-xs [&_[role=tab]]:font-semibold [&_[role=tab]]:text-muted-foreground [&_[role=tab]:hover]:bg-muted/70 [&_[role=tab]:hover]:text-foreground [&_[role=tab][data-state=active]]:bg-primary [&_[role=tab][data-state=active]]:text-primary-foreground [&_[role=tab][data-state=active]]:shadow-sm [&_[role=tab][data-state=active]_svg]:text-primary-foreground">
          <TabsTrigger value="dialpad" className="text-xs gap-1.5">
            <PhoneCall className="h-3.5 w-3.5" /> Dial Pad & Disposition
          </TabsTrigger>
          <TabsTrigger value="dial-lists" className="text-xs gap-1.5">
            <ListChecks className="h-3.5 w-3.5" /> Dial Lists ({dialLists.length})
          </TabsTrigger>
          <TabsTrigger value="masking" className="text-xs gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Click Connect (Masking)
          </TabsTrigger>
          <TabsTrigger value="blocked" className="text-xs gap-1.5">
            <Ban className="h-3.5 w-3.5" /> Blocked Numbers ({blockedNumbers.length})
          </TabsTrigger>
        </TabsList>

        {/* 1. DIAL PAD */}
        <TabsContent value="dialpad">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
            <Card className="shadow-xs border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <PhoneCall className="h-4 w-4 text-emerald-600" /> Virtual Dial Pad
                </CardTitle>
                <CardDescription className="text-xs">
                  Select DID, verify extension, and enter customer number to initiate bridge call
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCall} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="agentExt" className="text-xs">Your Agent Extension *</Label>
                      <Input
                        id="agentExt"
                        value={agentExtension}
                        onChange={(e) => setAgentExtension(e.target.value)}
                        placeholder="e.g. 101"
                        className="h-9 font-mono text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Outbound Caller ID (DID)</Label>
                      <Select value={selectedDid || 'default'} onValueChange={(v) => setSelectedDid(v === 'default' ? '' : v)}>
                        <SelectTrigger className="h-9 text-xs font-mono"><SelectValue placeholder="Default DID" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="default">Default Account DID</SelectItem>
                          {dids.map((d) => <SelectItem key={d.id} value={d.did_number}>{d.did_number}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="custPhone" className="text-xs">Destination Customer Phone *</Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="custPhone"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="e.g. +91 9876543210"
                        className="h-10 font-mono text-base font-semibold tracking-wider"
                      />
                      <Button type="button" variant="outline" size="icon" onClick={handleBackspace} title="Backspace">
                        <Delete className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 py-2 max-w-[260px] mx-auto">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((digit) => (
                      <Button
                        key={digit}
                        type="button"
                        variant="outline"
                        className="h-10 text-base font-bold rounded-xl hover:bg-muted"
                        onClick={() => handleDigitClick(digit)}
                      >
                        {digit}
                      </Button>
                    ))}
                  </div>

                  <Button
                    type="submit"
                    className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 text-sm"
                    isLoading={isCalling}
                  >
                    <Phone className="h-4 w-4" /> Connect Bridge Call
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="shadow-xs border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <CheckCircle className="h-4 w-4 text-indigo-600" /> Call Disposition & Feedback
                </CardTitle>
                <CardDescription className="text-xs">
                  Log conversation outcome, notes, and schedule automated callback
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {activeCallId ? (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle className="h-4 w-4 shrink-0" />
                    <span>Call session active. Complete disposition below when done.</span>
                  </div>
                ) : (
                  <div className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                    Dial a customer to activate the disposition logger.
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs">Call Outcome</Label>
                  <Select value={disposition} onValueChange={setDisposition}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Interested">Interested</SelectItem>
                      <SelectItem value="Not Interested">Not Interested</SelectItem>
                      <SelectItem value="No Answer">No Answer</SelectItem>
                      <SelectItem value="Busy">Busy</SelectItem>
                      <SelectItem value="Call Back Required">Call Back Required</SelectItem>
                      <SelectItem value="Follow-up Required">Follow-up Required</SelectItem>
                      <SelectItem value="Converted">Converted to Client</SelectItem>
                      <SelectItem value="Wrong Number">Wrong Number</SelectItem>
                      <SelectItem value="Voicemail">Voicemail</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Call Summary & Discussion Notes</Label>
                  <Textarea
                    rows={3}
                    placeholder="Key talking points, client feedback, price objections..."
                    value={dispositionNotes}
                    onChange={(e) => setDispositionNotes(e.target.value)}
                    className="text-xs"
                  />
                </div>

                <div className="border-t pt-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="fuReq"
                      checked={followUpRequired}
                      onChange={(e) => setFollowUpRequired(e.target.checked)}
                      className="rounded border-border h-4 w-4"
                    />
                    <Label htmlFor="fuReq" className="text-xs font-medium cursor-pointer">
                      Schedule automated callback task
                    </Label>
                  </div>
                  {followUpRequired && (
                    <Input
                      type="datetime-local"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                      className="h-9 text-xs"
                    />
                  )}
                </div>

                <Button
                  className="w-full h-10 font-semibold"
                  disabled={!activeCallId}
                  onClick={handleSaveDisposition}
                  isLoading={isSavingDisposition}
                >
                  Save Call Outcome & Notes
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* 2. DIAL LISTS */}
        <TabsContent value="dial-lists">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Click2Call Dial Lists</CardTitle>
                <CardDescription className="text-xs">Prepare calling queues for quick sequential agent dialing</CardDescription>
              </div>
              <Button size="sm" onClick={() => setListModalOpen(true)} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" /> Create Dial List
              </Button>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              {dialLists.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">No dial lists created yet.</div>
              ) : (
                dialLists.map((dl) => {
                  let nums: string[] = [];
                  try {
                    nums = JSON.parse(dl.numbers_json || '[]');
                  } catch {}
                  return (
                    <div key={dl.id} className="p-4 rounded-xl border border-border space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="font-semibold text-sm">{dl.name}</h4>
                          <p className="text-xs text-muted-foreground">{dl.description || `${nums.length} numbers queued`}</p>
                        </div>
                        <Button size="sm" variant="ghost" className="text-rose-600 h-7 w-7 p-0" onClick={() => handleDeleteDialList(dl.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {nums.map((n, idx) => (
                          <Button key={idx} size="sm" variant="outline" className="h-7 text-xs font-mono gap-1.5" onClick={() => dialFromList(n)}>
                            <Phone className="h-3 w-3 text-emerald-600" /> {n}
                          </Button>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. CLICK CONNECT (NUMBER MASKING) */}
        <TabsContent value="masking" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="border-border shadow-xs">
              <CardHeader className="pb-3 border-b border-border">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-indigo-600" /> New Masked Bridge
                </CardTitle>
                <CardDescription className="text-xs">
                  Connect two parties via virtual DID while hiding both real phone numbers
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <form onSubmit={handleInitiateMasking} className="space-y-3 text-xs">
                  <div>
                    <Label className="text-xs">Party A Number *</Label>
                    <Input value={ccForm.first_phone} onChange={(e) => setCcForm({ ...ccForm, first_phone: e.target.value })} placeholder="98XXXXXXXX" className="font-mono" />
                  </div>
                  <div>
                    <Label className="text-xs">Party B Number *</Label>
                    <Input value={ccForm.second_phone} onChange={(e) => setCcForm({ ...ccForm, second_phone: e.target.value })} placeholder="99XXXXXXXX" className="font-mono" />
                  </div>
                  <div>
                    <Label className="text-xs">Masking Virtual DID *</Label>
                    <Input value={ccForm.did} onChange={(e) => setCcForm({ ...ccForm, did: e.target.value })} placeholder="01140005000" className="font-mono" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">Masking Mode</Label>
                      <Select value={ccForm.mode} onValueChange={(v) => setCcForm({ ...ccForm, mode: v })}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="single">Single Call</SelectItem>
                          <SelectItem value="persistent">Persistent Bridge</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">Expiry (seconds)</Label>
                      <Input type="number" value={ccForm.expiry_seconds} onChange={(e) => setCcForm({ ...ccForm, expiry_seconds: Number(e.target.value) || 3600 })} />
                    </div>
                  </div>
                  <Button type="submit" isLoading={isConnectingMask} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white">
                    Initiate Masked Connection
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2 border-border shadow-xs">
              <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold">Click Connect Session Logs</CardTitle>
                  <CardDescription className="text-xs">History of masked dual-party calls & synced provider sessions</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={handleSyncMasking} disabled={isSyncingCc} className="gap-1.5 text-xs">
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncingCc ? 'animate-spin' : ''}`} /> Sync Masking Logs
                </Button>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-muted-foreground">
                      <th className="p-3 font-semibold">Party A -&gt; Party B</th>
                      <th className="p-3 font-semibold">Virtual DID</th>
                      <th className="p-3 font-semibold">Mode</th>
                      <th className="p-3 font-semibold">Status</th>
                      <th className="p-3 font-semibold">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {clickConnectLogs.length === 0 ? (
                      <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No masked bridge sessions yet.</td></tr>
                    ) : (
                      clickConnectLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="p-3 font-mono">{l.first_phone} &lt;-&gt; {l.second_phone}</td>
                          <td className="p-3 font-mono">{l.did}</td>
                          <td className="p-3 capitalize"><Badge variant="outline" className="text-[10px]">{l.mode}</Badge></td>
                          <td className="p-3 capitalize">{l.status}</td>
                          <td className="p-3 text-muted-foreground">{l.created_at ? new Date(l.created_at).toLocaleString() : '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* 4. BLOCKED NUMBERS */}
        <TabsContent value="blocked">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="border-border shadow-xs">
              <CardHeader className="pb-3 border-b border-border">
                <CardTitle className="text-base font-semibold">Block Caller Number</CardTitle>
                <CardDescription className="text-xs">Blocks outbound bridge dialing & flags inbound webhooks</CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <form onSubmit={handleAddBlock} className="space-y-3 text-xs">
                  <div>
                    <Label className="text-xs">Phone Number *</Label>
                    <Input value={blockPhone} onChange={(e) => setBlockPhone(e.target.value)} placeholder="98XXXXXXXX" className="font-mono" />
                  </div>
                  <div>
                    <Label className="text-xs">Reason</Label>
                    <Input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} placeholder="Spam / DND Request" />
                  </div>
                  <Button type="submit" variant="destructive" className="w-full">Add to Blocklist</Button>
                </form>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2 border-border shadow-xs">
              <CardHeader className="pb-3 border-b border-border">
                <CardTitle className="text-base font-semibold">Active Blocklist</CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-muted-foreground">
                      <th className="p-3 font-semibold">Blocked Phone</th>
                      <th className="p-3 font-semibold">Reason</th>
                      <th className="p-3 font-semibold">Added On</th>
                      <th className="p-3 font-semibold text-right">Unblock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {blockedNumbers.length === 0 ? (
                      <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">No blocked numbers.</td></tr>
                    ) : (
                      blockedNumbers.map((b) => (
                        <tr key={b.id}>
                          <td className="p-3 font-mono font-semibold">{b.phone}</td>
                          <td className="p-3 text-muted-foreground">{b.reason || '-'}</td>
                          <td className="p-3 text-muted-foreground">{b.created_at ? new Date(b.created_at).toLocaleDateString() : '-'}</td>
                          <td className="p-3 text-right">
                            <Button size="sm" variant="ghost" className="h-7 text-xs text-rose-600" onClick={() => handleUnblock(b.id)}>
                              Unblock
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Dial List Dialog */}
      <Dialog open={listModalOpen} onOpenChange={setListModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Click2Call Dial List</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">List Name *</Label>
              <Input value={listForm.name} onChange={(e) => setListForm({ ...listForm, name: e.target.value })} placeholder="Morning Follow-up Batch" />
            </div>
            <div>
              <Label className="text-xs">Description</Label>
              <Input value={listForm.description} onChange={(e) => setListForm({ ...listForm, description: e.target.value })} placeholder="Hot leads requiring callback" />
            </div>
            <div>
              <Label className="text-xs">Phone Numbers (comma or newline separated) *</Label>
              <Textarea rows={4} value={listForm.numbersText} onChange={(e) => setListForm({ ...listForm, numbersText: e.target.value })} placeholder={'9876543210\n9812345678'} className="font-mono" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setListModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={handleCreateDialList}>Save List</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
