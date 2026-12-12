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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Phone,
  GitBranch,
  Building2,
  ListOrdered,
  Volume2,
  Plus,
  RefreshCw,
  Trash2,
  Edit3,
  BarChart3,
  Clock,
  Route,
  Music,
  ArrowUp,
  ArrowDown,
  Layers,
} from 'lucide-react';

const TTS_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi-IN', label: 'Hindi (India)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'ta-IN', label: 'Tamil (India)' },
  { code: 'te-IN', label: 'Telugu (India)' },
  { code: 'kn-IN', label: 'Kannada (India)' },
  { code: 'ml-IN', label: 'Malayalam (India)' },
  { code: 'mr-IN', label: 'Marathi (India)' },
  { code: 'gu-IN', label: 'Gujarati (India)' },
  { code: 'bn-IN', label: 'Bengali (India)' },
  { code: 'pa-IN', label: 'Punjabi (India)' },
  { code: 'ur-IN', label: 'Urdu (India)' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
];

const QUEUE_STRATEGIES = [
  'Ring All',
  'Round Robin',
  'Random',
  'Round Robin Memory',
  'Fewest Calls',
  'Linear',
];

const FLOW_NODE_TYPES = [
  'Greeting Audio',
  'DTMF Menu',
  'Speed Dial',
  'Voice Input',
  'Department',
  'Agent',
  'Dedicated Agent',
  'Call Queue',
  'Voicemail',
  'Conference',
  'AI Voice Bot',
  'API Integration',
  'Time Condition',
  'Hangup',
];

const DEFAULT_WEEKLY_SCHEDULE = [
  { day: 'Monday', enabled: true, start: '09:30', end: '18:30', breakStart: '13:30', breakEnd: '14:00' },
  { day: 'Tuesday', enabled: true, start: '09:30', end: '18:30', breakStart: '13:30', breakEnd: '14:00' },
  { day: 'Wednesday', enabled: true, start: '09:30', end: '18:30', breakStart: '13:30', breakEnd: '14:00' },
  { day: 'Thursday', enabled: true, start: '09:30', end: '18:30', breakStart: '13:30', breakEnd: '14:00' },
  { day: 'Friday', enabled: true, start: '09:30', end: '18:30', breakStart: '13:30', breakEnd: '14:00' },
  { day: 'Saturday', enabled: true, start: '10:00', end: '16:00', breakStart: '', breakEnd: '' },
  { day: 'Sunday', enabled: false, start: '00:00', end: '00:00', breakStart: '', breakEnd: '' },
];

export default function IVRStudioPage() {
  const [activeTab, setActiveTab] = useState('dids');
  const [dids, setDids] = useState<any[]>([]);
  const [routers, setRouters] = useState<any[]>([]);
  const [flows, setFlows] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [queues, setQueues] = useState<any[]>([]);
  const [audios, setAudios] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  // DID Modal
  const [didModalOpen, setDidModalOpen] = useState(false);
  const [editingDid, setEditingDid] = useState<any>(null);
  const [didForm, setDidForm] = useState({
    did_number: '',
    label: '',
    region: 'IN',
    timezone: 'Asia/Kolkata',
    working_hours_flow_id: '',
    non_working_flow_id: '',
    break_hours_flow_id: '',
    holiday_flow_id: '',
    forwarding_type: 'none',
    forwarding_target: '',
    holidaysText: '',
  });
  const [didSchedule, setDidSchedule] = useState<any[]>(DEFAULT_WEEKLY_SCHEDULE);

  // Call Router Modal
  const [routerModalOpen, setRouterModalOpen] = useState(false);
  const [routerForm, setRouterForm] = useState({
    caller_number: '',
    did_number: '',
    action_type: 'department',
    action_value: '',
    priority: 1,
  });

  // Flow Builder Modal
  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [editingFlow, setEditingFlow] = useState<any>(null);
  const [flowForm, setFlowForm] = useState({
    name: '',
    description: '',
    flow_type: 'basic',
    welcome_audio_id: '',
    has_menu: false,
    routing_target_type: 'department',
    routing_target_value: '',
    trigger_keywords: '',
  });
  const [flowNodes, setFlowNodes] = useState<Array<{ id: string; type: string; label: string; dtmfKey?: string; target?: string }>>([
    { id: 'n1', type: 'Greeting Audio', label: 'Welcome Greeting', target: '' },
    { id: 'n2', type: 'Department', label: 'Route to Sales', target: '' },
  ]);

  // Department Modal & Report Modal
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<any>(null);
  const [deptForm, setDeptForm] = useState({
    name: '',
    description: '',
    call_type: 'Parallel',
    sticky_agent: false,
    ringing_time: 30,
    reporting_manager_id: '',
    agent_ids: [] as string[],
  });
  const [deptReportModalOpen, setDeptReportModalOpen] = useState(false);
  const [deptReportData, setDeptReportData] = useState<any>(null);

  // Queue Modal
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [editingQueue, setEditingQueue] = useState<any>(null);
  const [queueForm, setQueueForm] = useState({
    name: '',
    strategy: 'Ring All',
    max_queue_length: 10,
    retry_time: 15,
    agent_rest_time: 10,
    agent_ring_time: 30,
    agent_ids: [] as string[],
  });

  // Audio / TTS Modal
  const [audioModalOpen, setAudioModalOpen] = useState(false);
  const [audioForm, setAudioForm] = useState({
    name: '',
    category: 'greeting',
    source_type: 'tts',
    language_code: 'en-IN',
    tts_text: '',
    file_url: '',
    is_moh_enabled: false,
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [dRes, rRes, fRes, depRes, qRes, aRes, agRes] = await Promise.all([
        api.get('/ivr/dids'),
        api.get('/ivr/call-routers'),
        api.get('/ivr/call-flows'),
        api.get('/ivr/departments'),
        api.get('/ivr/queues'),
        api.get('/ivr/audios'),
        api.get('/ivr/agents'),
      ]);
      setDids(dRes.data?.data || []);
      setRouters(rRes.data?.data || []);
      setFlows(fRes.data?.data || []);
      setDepartments(depRes.data?.data || []);
      setQueues(qRes.data?.data || []);
      setAudios(aRes.data?.data || []);
      setAgents(agRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load IVR Studio configuration');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSync = async (resource: 'dids' | 'call-flows' | 'audios') => {
    setIsSyncing(true);
    try {
      const res = await api.post(`/ivr/${resource}/sync`);
      toast.success(res.data?.message || `Synced ${resource} from IVR provider`);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || `Failed to sync ${resource}`);
    } finally {
      setIsSyncing(false);
    }
  };

  // --- DID Handlers ---
  const openDidModal = (did?: any) => {
    if (did) {
      setEditingDid(did);
      let parsedSched = DEFAULT_WEEKLY_SCHEDULE;
      try {
        if (did.schedule_json) parsedSched = JSON.parse(did.schedule_json);
      } catch {}
      let holidayStr = '';
      try {
        if (did.holidays_json) {
          const arr = JSON.parse(did.holidays_json);
          holidayStr = Array.isArray(arr) ? arr.join(', ') : '';
        }
      } catch {}
      setDidSchedule(Array.isArray(parsedSched) ? parsedSched : DEFAULT_WEEKLY_SCHEDULE);
      setDidForm({
        did_number: did.did_number || '',
        label: did.label || '',
        region: did.region || 'IN',
        timezone: did.timezone || 'Asia/Kolkata',
        working_hours_flow_id: did.working_hours_flow_id || '',
        non_working_flow_id: did.non_working_flow_id || '',
        break_hours_flow_id: did.break_hours_flow_id || '',
        holiday_flow_id: did.holiday_flow_id || '',
        forwarding_type: did.forwarding_type || 'none',
        forwarding_target: did.forwarding_target || '',
        holidaysText: holidayStr,
      });
    } else {
      setEditingDid(null);
      setDidSchedule(DEFAULT_WEEKLY_SCHEDULE);
      setDidForm({
        did_number: '',
        label: '',
        region: 'IN',
        timezone: 'Asia/Kolkata',
        working_hours_flow_id: '',
        non_working_flow_id: '',
        break_hours_flow_id: '',
        holiday_flow_id: '',
        forwarding_type: 'none',
        forwarding_target: '',
        holidaysText: '',
      });
    }
    setDidModalOpen(true);
  };

  const saveDid = async () => {
    if (!didForm.did_number.trim()) {
      toast.error('DID number is required');
      return;
    }
    try {
      const payload = {
        ...didForm,
        working_hours_flow_id: didForm.working_hours_flow_id || null,
        non_working_flow_id: didForm.non_working_flow_id || null,
        break_hours_flow_id: didForm.break_hours_flow_id || null,
        holiday_flow_id: didForm.holiday_flow_id || null,
        schedule_json: JSON.stringify(didSchedule),
        holidays_json: JSON.stringify(
          didForm.holidaysText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        ),
      };
      if (editingDid) {
        await api.put(`/ivr/dids/${editingDid.id}`, payload);
        toast.success('DID configuration updated');
      } else {
        await api.post('/ivr/dids', payload);
        toast.success('DID number added');
      }
      setDidModalOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save DID');
    }
  };

  const deleteDid = async (id: string) => {
    try {
      await api.delete(`/ivr/dids/${id}`);
      toast.success('DID deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete DID');
    }
  };

  // --- Call Router Handlers ---
  const saveRouter = async () => {
    if (!routerForm.caller_number.trim() || !routerForm.action_value.trim()) {
      toast.error('Caller number and target value are required');
      return;
    }
    try {
      await api.post('/ivr/call-routers', routerForm);
      toast.success('Call router rule saved');
      setRouterModalOpen(false);
      setRouterForm({ caller_number: '', did_number: '', action_type: 'department', action_value: '', priority: 1 });
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save call router');
    }
  };

  const deleteRouter = async (id: string) => {
    try {
      await api.delete(`/ivr/call-routers/${id}`);
      toast.success('Call router rule deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete rule');
    }
  };

  // --- Call Flow Handlers ---
  const openFlowModal = (flow?: any) => {
    if (flow) {
      setEditingFlow(flow);
      let parsedNodes = [
        { id: 'n1', type: 'Greeting Audio', label: 'Welcome Greeting', target: '' },
      ];
      try {
        if (flow.nodes_json) {
          const arr = JSON.parse(flow.nodes_json);
          if (Array.isArray(arr) && arr.length > 0) parsedNodes = arr;
        }
      } catch {}
      setFlowNodes(parsedNodes);
      setFlowForm({
        name: flow.name || '',
        description: flow.description || '',
        flow_type: flow.flow_type || 'basic',
        welcome_audio_id: flow.welcome_audio_id || '',
        has_menu: !!flow.has_menu,
        routing_target_type: flow.routing_target_type || 'department',
        routing_target_value: flow.routing_target_value || '',
        trigger_keywords: flow.trigger_keywords || '',
      });
    } else {
      setEditingFlow(null);
      setFlowNodes([
        { id: 'n1', type: 'Greeting Audio', label: 'Welcome Greeting', target: '' },
        { id: 'n2', type: 'DTMF Menu', label: 'Press 1 Sales / 2 Support', dtmfKey: '1,2', target: '' },
      ]);
      setFlowForm({
        name: '',
        description: '',
        flow_type: 'basic',
        welcome_audio_id: '',
        has_menu: false,
        routing_target_type: 'department',
        routing_target_value: '',
        trigger_keywords: '',
      });
    }
    setFlowModalOpen(true);
  };

  const saveFlow = async () => {
    if (!flowForm.name.trim()) {
      toast.error('Flow name is required');
      return;
    }
    try {
      const payload = {
        ...flowForm,
        welcome_audio_id: flowForm.welcome_audio_id || null,
        nodes_json: JSON.stringify(flowNodes),
        edges_json: JSON.stringify(
          flowNodes.slice(0, -1).map((n, idx) => ({ from: n.id, to: flowNodes[idx + 1].id }))
        ),
      };
      if (editingFlow) {
        await api.put(`/ivr/call-flows/${editingFlow.id}`, payload);
        toast.success('Call flow updated');
      } else {
        await api.post('/ivr/call-flows', payload);
        toast.success('Call flow created');
      }
      setFlowModalOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save call flow');
    }
  };

  const deleteFlow = async (id: string) => {
    try {
      await api.delete(`/ivr/call-flows/${id}`);
      toast.success('Call flow deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete flow');
    }
  };

  const addFlowNode = () => {
    setFlowNodes((prev) => [
      ...prev,
      { id: `n${Date.now()}`, type: 'Department', label: 'New Routing Step', target: '' },
    ]);
  };

  const moveFlowNode = (idx: number, dir: -1 | 1) => {
    setFlowNodes((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[target];
      copy[target] = temp;
      return copy;
    });
  };

  // --- Department Handlers ---
  const openDeptModal = (dept?: any) => {
    if (dept) {
      setEditingDept(dept);
      let ids: string[] = [];
      try {
        if (dept.agent_ids_json) ids = JSON.parse(dept.agent_ids_json);
      } catch {}
      setDeptForm({
        name: dept.name || '',
        description: dept.description || '',
        call_type: dept.call_type || 'Parallel',
        sticky_agent: !!dept.sticky_agent,
        ringing_time: dept.ringing_time || 30,
        reporting_manager_id: dept.reporting_manager_id || '',
        agent_ids: Array.isArray(ids) ? ids : [],
      });
    } else {
      setEditingDept(null);
      setDeptForm({
        name: '',
        description: '',
        call_type: 'Parallel',
        sticky_agent: false,
        ringing_time: 30,
        reporting_manager_id: '',
        agent_ids: [],
      });
    }
    setDeptModalOpen(true);
  };

  const saveDept = async () => {
    if (!deptForm.name.trim()) {
      toast.error('Department name is required');
      return;
    }
    try {
      const payload = {
        ...deptForm,
        reporting_manager_id: deptForm.reporting_manager_id || null,
        agent_ids_json: JSON.stringify(deptForm.agent_ids),
      };
      if (editingDept) {
        await api.put(`/ivr/departments/${editingDept.id}`, payload);
        toast.success('Department updated');
      } else {
        await api.post('/ivr/departments', payload);
        toast.success('Department created');
      }
      setDeptModalOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save department');
    }
  };

  const viewDeptReport = async (dept: any) => {
    try {
      const res = await api.get(`/ivr/departments/${dept.id}/report`);
      setDeptReportData({ department: dept, ...(res.data?.data || {}) });
      setDeptReportModalOpen(true);
    } catch {
      toast.error('Failed to load department report');
    }
  };

  const deleteDept = async (id: string) => {
    try {
      await api.delete(`/ivr/departments/${id}`);
      toast.success('Department deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete department');
    }
  };

  // --- Queue Handlers ---
  const openQueueModal = (q?: any) => {
    if (q) {
      setEditingQueue(q);
      let ids: string[] = [];
      try {
        if (q.agent_ids_json) ids = JSON.parse(q.agent_ids_json);
      } catch {}
      setQueueForm({
        name: q.name || '',
        strategy: q.strategy || 'Ring All',
        max_queue_length: q.max_queue_length ?? 10,
        retry_time: q.retry_time ?? 15,
        agent_rest_time: q.agent_rest_time ?? 10,
        agent_ring_time: q.agent_ring_time ?? 30,
        agent_ids: Array.isArray(ids) ? ids : [],
      });
    } else {
      setEditingQueue(null);
      setQueueForm({
        name: '',
        strategy: 'Ring All',
        max_queue_length: 10,
        retry_time: 15,
        agent_rest_time: 10,
        agent_ring_time: 30,
        agent_ids: [],
      });
    }
    setQueueModalOpen(true);
  };

  const saveQueue = async () => {
    if (!queueForm.name.trim()) {
      toast.error('Queue name is required');
      return;
    }
    try {
      const payload = {
        ...queueForm,
        agent_ids_json: JSON.stringify(queueForm.agent_ids),
      };
      if (editingQueue) {
        await api.put(`/ivr/queues/${editingQueue.id}`, payload);
        toast.success('Call queue updated');
      } else {
        await api.post('/ivr/queues', payload);
        toast.success('Call queue created');
      }
      setQueueModalOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save queue');
    }
  };

  const deleteQueue = async (id: string) => {
    try {
      await api.delete(`/ivr/queues/${id}`);
      toast.success('Queue deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete queue');
    }
  };

  // --- Audio / MOH Handlers ---
  const saveAudio = async () => {
    if (!audioForm.name.trim()) {
      toast.error('Audio name is required');
      return;
    }
    try {
      await api.post('/ivr/audios', audioForm);
      toast.success('Audio saved to library');
      setAudioModalOpen(false);
      setAudioForm({
        name: '',
        category: 'greeting',
        source_type: 'tts',
        language_code: 'en-IN',
        tts_text: '',
        file_url: '',
        is_moh_enabled: false,
      });
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save audio');
    }
  };

  const toggleMoh = async (id: string) => {
    try {
      await api.patch(`/ivr/audios/${id}/toggle-moh`);
      toast.success('Music on Hold setting updated');
      loadAll();
    } catch {
      toast.error('Failed to toggle MOH');
    }
  };

  const deleteAudio = async (id: string) => {
    try {
      await api.delete(`/ivr/audios/${id}`);
      toast.success('Audio removed');
      loadAll();
    } catch {
      toast.error('Failed to remove audio');
    }
  };

  const toggleSelection = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const flowNameById = (id?: string) => flows.find((f) => f.id === id)?.name || '-';

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="IVR Studio & Call Routing"
        subtitle="Configure DIDs, call flows, queues, and audio"
        actions={
          <Button variant="outline" size="sm" onClick={loadAll} disabled={isLoading} className="gap-1.5">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /> Reload Studio
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="w-fit max-w-full flex flex-wrap items-center justify-start h-auto gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-3.5 [&_[role=tab]]:py-2 [&_[role=tab]]:text-xs [&_[role=tab]]:font-semibold [&_[role=tab]]:text-muted-foreground [&_[role=tab]:hover]:bg-muted/70 [&_[role=tab]:hover]:text-foreground [&_[role=tab][data-state=active]]:bg-primary [&_[role=tab][data-state=active]]:text-primary-foreground [&_[role=tab][data-state=active]]:shadow-sm [&_[role=tab][data-state=active]_svg]:text-primary-foreground">
          <TabsTrigger value="dids" className="gap-1.5 text-xs">
            <Phone className="h-3.5 w-3.5" /> DIDs & Operating Hours ({dids.length})
          </TabsTrigger>
          <TabsTrigger value="flows" className="gap-1.5 text-xs">
            <GitBranch className="h-3.5 w-3.5" /> Call Flows & Builder ({flows.length})
          </TabsTrigger>
          <TabsTrigger value="departments" className="gap-1.5 text-xs">
            <Building2 className="h-3.5 w-3.5" /> Departments ({departments.length})
          </TabsTrigger>
          <TabsTrigger value="queues" className="gap-1.5 text-xs">
            <ListOrdered className="h-3.5 w-3.5" /> Call Queues ({queues.length})
          </TabsTrigger>
          <TabsTrigger value="audios" className="gap-1.5 text-xs">
            <Volume2 className="h-3.5 w-3.5" /> Audio Library & MOH ({audios.length})
          </TabsTrigger>
        </TabsList>

        {/* 1. DID NUMBERS & ROUTERS */}
        <TabsContent value="dids" className="space-y-6">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold">Virtual Numbers (DID Matrix)</CardTitle>
                <CardDescription className="text-xs">
                  Assign different IVR Call Flows for Working Hours, Non-Working Hours, Break Hours, and Holidays
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => handleSync('dids')} disabled={isSyncing} className="gap-1.5 text-xs">
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} /> Sync from IVR
                </Button>
                <Button size="sm" onClick={() => openDidModal()} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                  <Plus className="h-3.5 w-3.5" /> Add DID
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">DID Number</th>
                    <th className="p-3 font-semibold">Label / Region</th>
                    <th className="p-3 font-semibold">Working Flow</th>
                    <th className="p-3 font-semibold">Non-Working Flow</th>
                    <th className="p-3 font-semibold">Break / Holiday Flow</th>
                    <th className="p-3 font-semibold">Forwarding</th>
                    <th className="p-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dids.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        No DID numbers configured yet. Click Sync from IVR or Add DID.
                      </td>
                    </tr>
                  ) : (
                    dids.map((d) => (
                      <tr key={d.id} className="hover:bg-muted/20">
                        <td className="p-3 font-mono font-semibold text-foreground">{d.did_number}</td>
                        <td className="p-3">
                          <div className="font-medium text-foreground">{d.label || 'Primary DID'}</div>
                          <div className="text-[11px] text-muted-foreground">{d.timezone || 'Asia/Kolkata'}</div>
                        </td>
                        <td className="p-3">{flowNameById(d.working_hours_flow_id)}</td>
                        <td className="p-3">{flowNameById(d.non_working_flow_id)}</td>
                        <td className="p-3">
                          <div>B: {flowNameById(d.break_hours_flow_id)}</div>
                          <div>H: {flowNameById(d.holiday_flow_id)}</div>
                        </td>
                        <td className="p-3 capitalize">
                          {d.forwarding_type && d.forwarding_type !== 'none'
                            ? `${d.forwarding_type}: ${d.forwarding_target || '-'}`
                            : 'None'}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openDidModal(d)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => deleteDid(d.id)}>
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

          {/* Caller-ID Call Router Rules */}
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Route className="h-4 w-4 text-indigo-600" /> Caller-ID Call Router
                </CardTitle>
                <CardDescription className="text-xs">
                  Route VIP or specific incoming numbers directly to an agent, department, flow, or blocklist
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setRouterModalOpen(true)} className="gap-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" /> Add Router Rule
              </Button>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">Caller Pattern / Phone</th>
                    <th className="p-3 font-semibold">DID Scope</th>
                    <th className="p-3 font-semibold">Route Action</th>
                    <th className="p-3 font-semibold">Target Value</th>
                    <th className="p-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {routers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted-foreground">No call router rules configured.</td>
                    </tr>
                  ) : (
                    routers.map((r) => (
                      <tr key={r.id}>
                        <td className="p-3 font-mono font-semibold">{r.caller_number}</td>
                        <td className="p-3 font-mono">{r.did_number || 'All DIDs'}</td>
                        <td className="p-3 capitalize">
                          <Badge variant="outline" className="text-[10px]">{r.action_type}</Badge>
                        </td>
                        <td className="p-3">{r.action_value}</td>
                        <td className="p-3 text-right">
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => deleteRouter(r.id)}>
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
        </TabsContent>

        {/* 2. CALL FLOWS & BUILDER */}
        <TabsContent value="flows">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold">Call Flows (Basic & Advance Builder)</CardTitle>
                <CardDescription className="text-xs">
                  Build multi-node IVR trees with Greeting, DTMF menus, Speed Dial, Voice Input, Departments, Queues, and AI Bot nodes
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => handleSync('call-flows')} disabled={isSyncing} className="gap-1.5 text-xs">
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} /> Sync from IVR
                </Button>
                <Button size="sm" onClick={() => openFlowModal()} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                  <Plus className="h-3.5 w-3.5" /> New Call Flow
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">Flow Name</th>
                    <th className="p-3 font-semibold">Type</th>
                    <th className="p-3 font-semibold">Routing Target</th>
                    <th className="p-3 font-semibold">Steps</th>
                    <th className="p-3 font-semibold">External ID</th>
                    <th className="p-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {flows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground">No call flows found.</td>
                    </tr>
                  ) : (
                    flows.map((f) => {
                      let nodeCount = 0;
                      try {
                        nodeCount = JSON.parse(f.nodes_json || '[]').length;
                      } catch {}
                      return (
                        <tr key={f.id} className="hover:bg-muted/20">
                          <td className="p-3">
                            <div className="font-semibold text-foreground">{f.name}</div>
                            {f.description && <div className="text-[11px] text-muted-foreground">{f.description}</div>}
                          </td>
                          <td className="p-3 capitalize">
                            <Badge variant={f.flow_type === 'advance' ? 'default' : 'secondary'} className="text-[10px]">
                              {f.flow_type || 'basic'}
                            </Badge>
                          </td>
                          <td className="p-3 capitalize">
                            {f.routing_target_type || '-'} {f.routing_target_value ? `-> ${f.routing_target_value}` : ''}
                          </td>
                          <td className="p-3">{nodeCount} node(s)</td>
                          <td className="p-3 font-mono text-muted-foreground">{f.external_flow_id || 'Local'}</td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openFlowModal(f)}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => deleteFlow(f.id)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. DEPARTMENTS */}
        <TabsContent value="departments">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">IVR Departments</CardTitle>
                <CardDescription className="text-xs">
                  Group agents by Sales/Support function with Parallel or Sequential ringing, Sticky Agent, and Ring Timeout
                </CardDescription>
              </div>
              <Button size="sm" onClick={() => openDeptModal()} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" /> Create Department
              </Button>
            </CardHeader>
            <CardContent className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {departments.length === 0 ? (
                <div className="col-span-full py-10 text-center text-xs text-muted-foreground">
                  No departments created yet.
                </div>
              ) : (
                departments.map((d) => {
                  let count = 0;
                  try {
                    count = JSON.parse(d.agent_ids_json || '[]').length;
                  } catch {}
                  return (
                    <Card key={d.id} className="border-border">
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <CardTitle className="text-sm font-bold">{d.name}</CardTitle>
                            <CardDescription className="text-[11px]">{d.description || 'Routing group'}</CardDescription>
                          </div>
                          <Badge variant="outline" className="text-[10px]">{d.call_type || 'Parallel'}</Badge>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3 text-xs">
                        <div className="grid grid-cols-3 gap-2 p-2 rounded-lg bg-muted/40 border border-border/60 text-center">
                          <div>
                            <span className="block text-[10px] text-muted-foreground">Agents</span>
                            <span className="font-bold">{count}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-muted-foreground">Ring Time</span>
                            <span className="font-bold">{d.ringing_time || 30}s</span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-muted-foreground">Sticky</span>
                            <span className="font-bold">{d.sticky_agent ? 'Yes' : 'No'}</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1.5 pt-1">
                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1 flex-1" onClick={() => viewDeptReport(d)}>
                            <BarChart3 className="h-3 w-3" /> Report
                          </Button>
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openDeptModal(d)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-600" onClick={() => deleteDept(d.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. CALL QUEUES */}
        <TabsContent value="queues">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Call Queues & Distribution Strategies</CardTitle>
                <CardDescription className="text-xs">
                  Configure Ring All, Round Robin, Fewest Calls, Linear strategies with Retry, Rest, and Ring intervals
                </CardDescription>
              </div>
              <Button size="sm" onClick={() => openQueueModal()} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" /> Add Call Queue
              </Button>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">Queue Name</th>
                    <th className="p-3 font-semibold">Strategy</th>
                    <th className="p-3 font-semibold">Max Len</th>
                    <th className="p-3 font-semibold">Retry / Rest / Ring</th>
                    <th className="p-3 font-semibold">Agents</th>
                    <th className="p-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {queues.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground">No call queues configured.</td>
                    </tr>
                  ) : (
                    queues.map((q) => {
                      let agCount = 0;
                      try {
                        agCount = JSON.parse(q.agent_ids_json || '[]').length;
                      } catch {}
                      return (
                        <tr key={q.id} className="hover:bg-muted/20">
                          <td className="p-3 font-semibold text-foreground">{q.name}</td>
                          <td className="p-3">
                            <Badge variant="outline" className="text-[10px]">{q.strategy}</Badge>
                          </td>
                          <td className="p-3 font-mono">{q.max_queue_length ?? 0}</td>
                          <td className="p-3 font-mono">
                            {q.retry_time}s / {q.agent_rest_time}s / {q.agent_ring_time}s
                          </td>
                          <td className="p-3">{agCount} agent(s)</td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openQueueModal(q)}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => deleteQueue(q.id)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. AUDIO LIBRARY & MOH */}
        <TabsContent value="audios">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold">Audio Prompts, TTS & Music on Hold</CardTitle>
                <CardDescription className="text-xs">
                  Manage Text-to-Speech (15 regional/global languages), audio URLs, and Music-on-Hold flags
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => handleSync('audios')} disabled={isSyncing} className="gap-1.5 text-xs">
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} /> Sync Audios
                </Button>
                <Button size="sm" onClick={() => setAudioModalOpen(true)} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                  <Plus className="h-3.5 w-3.5" /> Add Audio / TTS
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">Name</th>
                    <th className="p-3 font-semibold">Type / Lang</th>
                    <th className="p-3 font-semibold">Script / Audio Source</th>
                    <th className="p-3 font-semibold">Music on Hold</th>
                    <th className="p-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {audios.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-muted-foreground">No audio prompts yet.</td>
                    </tr>
                  ) : (
                    audios.map((a) => (
                      <tr key={a.id} className="hover:bg-muted/20">
                        <td className="p-3 font-semibold text-foreground">{a.name}</td>
                        <td className="p-3">
                          <Badge variant="secondary" className="text-[10px] mr-1 uppercase">{a.source_type}</Badge>
                          <span className="font-mono text-[11px] text-muted-foreground">{a.language_code}</span>
                        </td>
                        <td className="p-3 max-w-md truncate text-muted-foreground">
                          {a.tts_text || a.file_url || '-'}
                        </td>
                        <td className="p-3">
                          <Button
                            size="sm"
                            variant={a.is_moh_enabled ? 'default' : 'outline'}
                            className={`h-6 text-[10px] gap-1 ${a.is_moh_enabled ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''}`}
                            onClick={() => toggleMoh(a.id)}
                          >
                            <Music className="h-3 w-3" /> {a.is_moh_enabled ? 'MOH Active' : 'Set MOH'}
                          </Button>
                        </td>
                        <td className="p-3 text-right">
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => deleteAudio(a.id)}>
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
        </TabsContent>
      </Tabs>

      {/* DID Modal */}
      <Dialog open={didModalOpen} onOpenChange={setDidModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingDid ? 'Edit DID Configuration' : 'Add Virtual DID Number'}</DialogTitle>
            <DialogDescription className="text-xs">
              Configure 4-state call routing flows, operating schedule, holidays, and forwarding
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-xs py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">DID Number *</Label>
                <Input value={didForm.did_number} onChange={(e) => setDidForm({ ...didForm, did_number: e.target.value })} placeholder="e.g. 01140005000" />
              </div>
              <div>
                <Label className="text-xs">Label</Label>
                <Input value={didForm.label} onChange={(e) => setDidForm({ ...didForm, label: e.target.value })} placeholder="Sales Helpline" />
              </div>
              <div>
                <Label className="text-xs">Timezone</Label>
                <Input value={didForm.timezone} onChange={(e) => setDidForm({ ...didForm, timezone: e.target.value })} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-border bg-muted/30">
              <div>
                <Label className="text-xs">Working Hours Call Flow</Label>
                <Select value={didForm.working_hours_flow_id || 'none'} onValueChange={(v) => setDidForm({ ...didForm, working_hours_flow_id: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select flow" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {flows.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Non-Working Hours Flow</Label>
                <Select value={didForm.non_working_flow_id || 'none'} onValueChange={(v) => setDidForm({ ...didForm, non_working_flow_id: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select flow" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {flows.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Break Hours Flow</Label>
                <Select value={didForm.break_hours_flow_id || 'none'} onValueChange={(v) => setDidForm({ ...didForm, break_hours_flow_id: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select flow" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {flows.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Holiday Call Flow</Label>
                <Select value={didForm.holiday_flow_id || 'none'} onValueChange={(v) => setDidForm({ ...didForm, holiday_flow_id: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select flow" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {flows.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" /> Weekly Operating Hours & Break Windows
              </Label>
              <div className="border border-border rounded-lg divide-y divide-border">
                {didSchedule.map((row, idx) => (
                  <div key={row.day} className="p-2 grid grid-cols-5 items-center gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) => {
                          const next = [...didSchedule];
                          next[idx] = { ...row, enabled: e.target.checked };
                          setDidSchedule(next);
                        }}
                      />
                      {row.day.slice(0, 3)}
                    </label>
                    <Input className="h-7 text-xs" type="time" value={row.start} disabled={!row.enabled} onChange={(e) => {
                      const next = [...didSchedule];
                      next[idx] = { ...row, start: e.target.value };
                      setDidSchedule(next);
                    }} />
                    <Input className="h-7 text-xs" type="time" value={row.end} disabled={!row.enabled} onChange={(e) => {
                      const next = [...didSchedule];
                      next[idx] = { ...row, end: e.target.value };
                      setDidSchedule(next);
                    }} />
                    <Input className="h-7 text-xs" type="time" placeholder="Break" value={row.breakStart || ''} disabled={!row.enabled} onChange={(e) => {
                      const next = [...didSchedule];
                      next[idx] = { ...row, breakStart: e.target.value };
                      setDidSchedule(next);
                    }} />
                    <Input className="h-7 text-xs" type="time" placeholder="Break End" value={row.breakEnd || ''} disabled={!row.enabled} onChange={(e) => {
                      const next = [...didSchedule];
                      next[idx] = { ...row, breakEnd: e.target.value };
                      setDidSchedule(next);
                    }} />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">Forwarding Type</Label>
                <Select value={didForm.forwarding_type} onValueChange={(v) => setDidForm({ ...didForm, forwarding_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="unconditional">Unconditional</SelectItem>
                    <SelectItem value="busy">When Busy</SelectItem>
                    <SelectItem value="no_answer">No Answer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Forwarding Target Number</Label>
                <Input value={didForm.forwarding_target} onChange={(e) => setDidForm({ ...didForm, forwarding_target: e.target.value })} placeholder="98XXXXXXXX" />
              </div>
              <div>
                <Label className="text-xs">Holiday Dates (YYYY-MM-DD CSV)</Label>
                <Input value={didForm.holidaysText} onChange={(e) => setDidForm({ ...didForm, holidaysText: e.target.value })} placeholder="2026-12-25, 2027-01-26" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDidModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveDid}>Save DID</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Call Router Modal */}
      <Dialog open={routerModalOpen} onOpenChange={setRouterModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Caller-ID Router Rule</DialogTitle>
            <DialogDescription className="text-xs">Override default DID flow for a specific caller number</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">Caller Number *</Label>
              <Input value={routerForm.caller_number} onChange={(e) => setRouterForm({ ...routerForm, caller_number: e.target.value })} placeholder="98XXXXXXXX" />
            </div>
            <div>
              <Label className="text-xs">DID Scope (optional)</Label>
              <Input value={routerForm.did_number} onChange={(e) => setRouterForm({ ...routerForm, did_number: e.target.value })} placeholder="Leave blank for all DIDs" />
            </div>
            <div>
              <Label className="text-xs">Route Action</Label>
              <Select value={routerForm.action_type} onValueChange={(v) => setRouterForm({ ...routerForm, action_type: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="department">Route to Department</SelectItem>
                  <SelectItem value="agent">Route to Agent</SelectItem>
                  <SelectItem value="flow">Route to Call Flow</SelectItem>
                  <SelectItem value="queue">Route to Queue</SelectItem>
                  <SelectItem value="block">Block Caller</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Target Value / ID / Extension *</Label>
              <Input value={routerForm.action_value} onChange={(e) => setRouterForm({ ...routerForm, action_value: e.target.value })} placeholder="Ext / Flow Name / Dept ID" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRouterModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveRouter}>Save Rule</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Call Flow Builder Modal */}
      <Dialog open={flowModalOpen} onOpenChange={setFlowModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingFlow ? 'Edit Call Flow' : 'Create Call Flow & Builder'}</DialogTitle>
            <DialogDescription className="text-xs">Design basic single-hop IVR or multi-step advance call trees</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-xs py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Flow Name *</Label>
                <Input value={flowForm.name} onChange={(e) => setFlowForm({ ...flowForm, name: e.target.value })} placeholder="Inbound Sales Tree" />
              </div>
              <div>
                <Label className="text-xs">Builder Mode</Label>
                <Select value={flowForm.flow_type} onValueChange={(v) => setFlowForm({ ...flowForm, flow_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="basic">Basic Flow</SelectItem>
                    <SelectItem value="advance">Advance Multi-Node Builder</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Welcome Audio</Label>
                <Select value={flowForm.welcome_audio_id || 'none'} onValueChange={(v) => setFlowForm({ ...flowForm, welcome_audio_id: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Choose greeting" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {audios.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Primary Routing Target</Label>
                <Select value={flowForm.routing_target_type} onValueChange={(v) => setFlowForm({ ...flowForm, routing_target_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="department">Department</SelectItem>
                    <SelectItem value="queue">Call Queue</SelectItem>
                    <SelectItem value="agent">Direct Agent</SelectItem>
                    <SelectItem value="voicemail">Voicemail</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs">Description / Target Value</Label>
              <Input value={flowForm.routing_target_value} onChange={(e) => setFlowForm({ ...flowForm, routing_target_value: e.target.value })} placeholder="Target department, queue, or extension" />
            </div>

            {/* Interactive Flow Sequence Nodes */}
            <div className="space-y-2 p-3 rounded-lg border border-border bg-muted/20">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-indigo-600" /> Flow Execution Nodes ({flowNodes.length})
                </Label>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={addFlowNode}>
                  <Plus className="h-3 w-3" /> Add Node
                </Button>
              </div>
              <div className="space-y-2">
                {flowNodes.map((node, idx) => (
                  <div key={node.id} className="p-2.5 rounded-md bg-card border border-border flex flex-col sm:flex-row sm:items-center gap-2">
                    <Badge variant="outline" className="w-fit text-[10px] font-mono">#{idx + 1}</Badge>
                    <Select
                      value={node.type}
                      onValueChange={(val) => {
                        const copy = [...flowNodes];
                        copy[idx] = { ...node, type: val };
                        setFlowNodes(copy);
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs w-full sm:w-40"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FLOW_NODE_TYPES.map((nt) => <SelectItem key={nt} value={nt}>{nt}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Input
                      className="h-7 text-xs flex-1"
                      placeholder="Node label / prompt"
                      value={node.label}
                      onChange={(e) => {
                        const copy = [...flowNodes];
                        copy[idx] = { ...node, label: e.target.value };
                        setFlowNodes(copy);
                      }}
                    />
                    <Input
                      className="h-7 text-xs w-full sm:w-32"
                      placeholder="Key / Target"
                      value={node.target || ''}
                      onChange={(e) => {
                        const copy = [...flowNodes];
                        copy[idx] = { ...node, target: e.target.value };
                        setFlowNodes(copy);
                      }}
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <Button type="button" size="icon" variant="ghost" className="h-6 w-6" onClick={() => moveFlowNode(idx, -1)}>
                        <ArrowUp className="h-3 w-3" />
                      </Button>
                      <Button type="button" size="icon" variant="ghost" className="h-6 w-6" onClick={() => moveFlowNode(idx, 1)}>
                        <ArrowDown className="h-3 w-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-rose-600"
                        onClick={() => setFlowNodes((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setFlowModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveFlow}>Save Call Flow</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Department Modal */}
      <Dialog open={deptModalOpen} onOpenChange={setDeptModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingDept ? 'Edit Department' : 'Create Department'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">Department Name *</Label>
              <Input value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} placeholder="Enterprise Sales" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Ring Mode</Label>
                <Select value={deptForm.call_type} onValueChange={(v) => setDeptForm({ ...deptForm, call_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Parallel">Parallel</SelectItem>
                    <SelectItem value="Sequential">Sequential</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Ringing Time (sec)</Label>
                <Input type="number" value={deptForm.ringing_time} onChange={(e) => setDeptForm({ ...deptForm, ringing_time: Number(e.target.value) || 30 })} />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 font-medium">
              <input type="checkbox" checked={deptForm.sticky_agent} onChange={(e) => setDeptForm({ ...deptForm, sticky_agent: e.target.checked })} />
              Enable Sticky Agent (route repeat callers back to last connected agent)
            </label>
            <div>
              <Label className="text-xs">Assign Agents ({deptForm.agent_ids.length} selected)</Label>
              <div className="mt-1 max-h-40 overflow-y-auto border border-border rounded-lg p-2 space-y-1">
                {agents.map((ag) => (
                  <label key={ag.id} className="flex items-center gap-2 py-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deptForm.agent_ids.includes(ag.id)}
                      onChange={() => toggleSelection(deptForm.agent_ids, ag.id, (next) => setDeptForm({ ...deptForm, agent_ids: next }))}
                    />
                    <span>{ag.full_name} {ag.agent_extension ? `(Ext ${ag.agent_extension})` : ''}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeptModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveDept}>Save Department</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Department Report Modal */}
      <Dialog open={deptReportModalOpen} onOpenChange={setDeptReportModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Department Report — {deptReportData?.department?.name}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 text-xs">
            <div className="p-3 rounded-lg bg-muted/40 border border-border text-center">
              <p className="text-muted-foreground">Total Calls</p>
              <p className="text-lg font-bold mt-0.5">{deptReportData?.summary?.totalCalls ?? 0}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted/40 border border-border text-center">
              <p className="text-muted-foreground">Answered</p>
              <p className="text-lg font-bold text-emerald-600 mt-0.5">{deptReportData?.summary?.answeredCalls ?? 0}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted/40 border border-border text-center">
              <p className="text-muted-foreground">Missed</p>
              <p className="text-lg font-bold text-rose-600 mt-0.5">{deptReportData?.summary?.missedCalls ?? 0}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted/40 border border-border text-center">
              <p className="text-muted-foreground">Avg Duration</p>
              <p className="text-lg font-bold mt-0.5">{Math.round(deptReportData?.summary?.avgDuration ?? 0)}s</p>
            </div>
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setDeptReportModalOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Call Queue Modal */}
      <Dialog open={queueModalOpen} onOpenChange={setQueueModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingQueue ? 'Edit Call Queue' : 'Create Call Queue'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">Queue Name *</Label>
              <Input value={queueForm.name} onChange={(e) => setQueueForm({ ...queueForm, name: e.target.value })} placeholder="Support Priority Queue" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Strategy</Label>
                <Select value={queueForm.strategy} onValueChange={(v) => setQueueForm({ ...queueForm, strategy: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {QUEUE_STRATEGIES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Max Queue Length</Label>
                <Input type="number" value={queueForm.max_queue_length} onChange={(e) => setQueueForm({ ...queueForm, max_queue_length: Number(e.target.value) || 0 })} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">Retry Time (s)</Label>
                <Input type="number" value={queueForm.retry_time} onChange={(e) => setQueueForm({ ...queueForm, retry_time: Number(e.target.value) || 15 })} />
              </div>
              <div>
                <Label className="text-xs">Agent Rest (s)</Label>
                <Input type="number" value={queueForm.agent_rest_time} onChange={(e) => setQueueForm({ ...queueForm, agent_rest_time: Number(e.target.value) || 10 })} />
              </div>
              <div>
                <Label className="text-xs">Agent Ring (s)</Label>
                <Input type="number" value={queueForm.agent_ring_time} onChange={(e) => setQueueForm({ ...queueForm, agent_ring_time: Number(e.target.value) || 30 })} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Queue Members ({queueForm.agent_ids.length})</Label>
              <div className="mt-1 max-h-40 overflow-y-auto border border-border rounded-lg p-2 space-y-1">
                {agents.map((ag) => (
                  <label key={ag.id} className="flex items-center gap-2 py-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={queueForm.agent_ids.includes(ag.id)}
                      onChange={() => toggleSelection(queueForm.agent_ids, ag.id, (next) => setQueueForm({ ...queueForm, agent_ids: next }))}
                    />
                    <span>{ag.full_name} {ag.agent_extension ? `(Ext ${ag.agent_extension})` : ''}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setQueueModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveQueue}>Save Queue</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Audio / TTS Modal */}
      <Dialog open={audioModalOpen} onOpenChange={setAudioModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add IVR Audio or TTS Prompt</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Audio Name *</Label>
                <Input value={audioForm.name} onChange={(e) => setAudioForm({ ...audioForm, name: e.target.value })} placeholder="Welcome Hindi/English" />
              </div>
              <div>
                <Label className="text-xs">Source Type</Label>
                <Select value={audioForm.source_type} onValueChange={(v) => setAudioForm({ ...audioForm, source_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="tts">Text-to-Speech (TTS)</SelectItem>
                    <SelectItem value="upload">Audio File URL</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs">TTS Language</Label>
              <Select value={audioForm.language_code} onValueChange={(v) => setAudioForm({ ...audioForm, language_code: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TTS_LANGUAGES.map((l) => (
                    <SelectItem key={l.code} value={l.code}>{l.label} ({l.code})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {audioForm.source_type === 'tts' ? (
              <div>
                <Label className="text-xs">Text-to-Speech Script</Label>
                <Textarea rows={3} value={audioForm.tts_text} onChange={(e) => setAudioForm({ ...audioForm, tts_text: e.target.value })} placeholder="Namaste! Welcome to..." />
              </div>
            ) : (
              <div>
                <Label className="text-xs">Audio File URL (MP3 / WAV)</Label>
                <Input value={audioForm.file_url} onChange={(e) => setAudioForm({ ...audioForm, file_url: e.target.value })} placeholder="https://..." />
              </div>
            )}
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={audioForm.is_moh_enabled} onChange={(e) => setAudioForm({ ...audioForm, is_moh_enabled: e.target.checked })} />
              Use as Music on Hold (MOH)
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAudioModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveAudio}>Save Audio</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
