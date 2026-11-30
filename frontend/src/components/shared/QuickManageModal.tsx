"use client";

import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { formatDate } from '@/lib/utils';
import {
  Users,
  Headphones,
  CheckCircle2,
  Clock,
  Phone,
  Mail,
  Building,
  History,
  FileText,
  SlidersHorizontal,
  ExternalLink,
  Save,
  MessageSquare,
  AlertCircle,
  Calendar,
  Sparkles,
  PhoneCall,
  UserCheck,
  Send,
  Edit3,
  Check,
} from 'lucide-react';
import api from '@/services/api';
import { leadService } from '@/services/lead.service';
import { toast } from 'sonner';
import Link from 'next/link';

export interface QuickManageModalProps {
  isOpen: boolean;
  onClose: () => void;
  entityType: 'lead' | 'ticket' | 'task';
  entity: any;
  onSuccess?: () => void;
}

export function QuickManageModal({
  isOpen,
  onClose,
  entityType,
  entity,
  onSuccess,
}: QuickManageModalProps) {
  const [activeTab, setActiveTab] = useState<'manage' | 'timeline'>('manage');
  const [status, setStatus] = useState<string>('');
  const [priority, setPriority] = useState<string>('Medium');
  const [assignedTo, setAssignedTo] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [agentsList, setAgentsList] = useState<any[]>([]);

  // Timeline & activities state
  const [activities, setActivities] = useState<any[]>([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);
  const [newTimelineNote, setNewTimelineNote] = useState('');
  const [isPostingNote, setIsPostingNote] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Initialize data when entity opens
  useEffect(() => {
    if (!isOpen || !entity) return;

    setStatus(entity.status || (entityType === 'lead' ? 'New' : entityType === 'ticket' ? 'Open' : 'Pending'));
    setPriority(entity.priority || 'Medium');
    setAssignedTo(entity.assigned_to || entity.assignedTo || '');
    setRemarks('');
    setNotes(entity.notes || entity.description || '');
    setIsEditingNotes(false);
    setFollowUpDate('');
    setNewTimelineNote('');
    setActiveTab('manage');

    // Fetch agents for assignment dropdown
    api.get('/users?limit=100').then((res) => {
      if (res.data?.success && res.data?.data) {
        setAgentsList(res.data.data);
      }
    }).catch(() => {});

    // Fetch entity activities
    fetchActivities();
  }, [isOpen, entity, entityType]);

  const fetchActivities = async () => {
    if (!entity?.id) return;
    setIsLoadingActivities(true);
    try {
      let fetched: any[] = [];

      if (entityType === 'lead') {
        const res = await leadService.getLeadActivities(entity.id);
        if (res.data?.success && res.data?.data) {
          fetched = res.data.data;
        }
      } else if (entityType === 'ticket') {
        const res = await api.get(`/tickets/${entity.id}`);
        if (res.data?.success && res.data?.data) {
          const act = res.data.data.activities || [];
          const msgs = (res.data.data.messages || []).map((m: any) => ({
            id: m.id,
            activity_type: 'MESSAGE',
            description: m.message,
            performed_by_name: m.sent_by_name,
            created_at: m.created_at,
          }));
          fetched = [...act, ...msgs];
        }
      } else if (entityType === 'task') {
        if (entity.lead_id) {
          const res = await leadService.getLeadActivities(entity.lead_id);
          if (res.data?.success && res.data?.data) {
            fetched = res.data.data;
          }
        }
      }

      // Add background/creation note entry if entity has notes or description
      const initialNotes = entity.notes || entity.description;
      if (initialNotes && initialNotes.trim()) {
        const hasBgAlready = fetched.some(
          (a) => a.activity_type === 'BACKGROUND_NOTE' || (a.description && a.description === initialNotes)
        );
        if (!hasBgAlready) {
          fetched.unshift({
            id: 'background-initial',
            activity_type: 'BACKGROUND_NOTE',
            description: initialNotes,
            performed_by_name: entity.created_by_name || 'Account Origin',
            created_at: entity.created_at || new Date().toISOString(),
            isBackground: true,
          });
        }
      }

      // Sort by newest first
      fetched.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setActivities(fetched);
    } catch {
      setActivities([]);
    } finally {
      setIsLoadingActivities(false);
    }
  };

  // Instant post note directly from Timeline view
  const handlePostTimelineNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTimelineNote.trim() || !entity?.id) return;

    setIsPostingNote(true);
    try {
      if (entityType === 'lead') {
        await api.patch(`/leads/${entity.id}/remarks`, {
          notes: newTimelineNote.trim(),
        });
      } else if (entityType === 'ticket') {
        await api.post(`/tickets/${entity.id}/messages`, {
          message: newTimelineNote.trim(),
          isInternal: true,
        });
      } else if (entityType === 'task') {
        if (entity.lead_id) {
          await api.patch(`/leads/${entity.lead_id}/remarks`, {
            notes: newTimelineNote.trim(),
          });
        } else {
          await api.put(`/follow-ups/${entity.id}`, {
            description: `${entity.description || ''}\n\nNote: ${newTimelineNote.trim()}`,
          });
        }
      }

      toast.success('Remark added to timeline');
      setNewTimelineNote('');
      fetchActivities();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to post note');
    } finally {
      setIsPostingNote(false);
    }
  };

  const handleSave = async () => {
    if (!entity?.id) return;
    setIsSaving(true);
    try {
      if (entityType === 'lead') {
        // 1. Update Remarks & Status
        if (remarks.trim() || status !== entity.status || followUpDate) {
          await api.patch(`/leads/${entity.id}/remarks`, {
            notes: remarks.trim(),
            status: status !== entity.status ? status : undefined,
            followUpAt: followUpDate || undefined,
          });
        }

        // 2. Update general details (priority, assignedTo, notes)
        const updatePayload: any = {};
        if (priority !== entity.priority) updatePayload.priority = priority;
        if (assignedTo && assignedTo !== (entity.assigned_to || entity.assignedTo)) {
          updatePayload.assignedTo = assignedTo;
        }
        if (notes !== (entity.notes || entity.description || '')) {
          updatePayload.notes = notes;
        }

        if (Object.keys(updatePayload).length > 0) {
          await leadService.updateLead(entity.id, updatePayload);
        }

        toast.success('Lead updated successfully');
      } else if (entityType === 'ticket') {
        // 1. Update Ticket Status
        if (status !== entity.status) {
          await api.patch(`/tickets/${entity.id}/status`, {
            status,
            notes: remarks.trim() || undefined,
          });
        }

        // 2. Reassign if changed
        if (assignedTo && assignedTo !== (entity.assigned_to || entity.assignedTo)) {
          await api.patch(`/tickets/${entity.id}/assign`, {
            assignedTo,
          });
        }

        // 3. Post remark as internal note message
        if (remarks.trim()) {
          await api.post(`/tickets/${entity.id}/messages`, {
            message: remarks.trim(),
            isInternal: true,
          });
        }

        toast.success('Ticket status & remarks updated successfully');
      } else if (entityType === 'task') {
        // Task / Follow-up update
        const taskPayload: any = {
          priority,
        };
        if (status !== entity.status) taskPayload.status = status;
        if (assignedTo) taskPayload.assignedTo = assignedTo;
        if (notes) taskPayload.description = notes;

        await api.put(`/follow-ups/${entity.id}`, taskPayload);

        if (status === 'Completed' && entity.status !== 'Completed') {
          await api.patch(`/follow-ups/${entity.id}/complete`).catch(() => {});
        }

        toast.success('Task details updated successfully');
      }

      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update changes');
    } finally {
      setIsSaving(false);
    }
  };

  if (!entity) return null;

  // Title and contact summary
  const entityTitle =
    entityType === 'lead'
      ? `${entity.first_name || entity.firstName || ''} ${entity.last_name || entity.lastName || ''}`.trim() || 'Lead Profile'
      : entityType === 'ticket'
      ? `${entity.ticket_number ? `${entity.ticket_number}: ` : ''}${entity.title || 'Support Ticket'}`
      : entity.title || 'Follow-up Task';

  const entityPhone = entity.phone || entity.customer_phone || entity.lead_phone;
  const entityEmail = entity.email || entity.customer_email || entity.lead_email;
  const entityCompany = entity.company || entity.customer_company;

  // Render icon & category badge for each timeline event
  const getTimelineBadge = (act: any) => {
    const type = (act.activity_type || '').toUpperCase();
    const desc = (act.description || '').toLowerCase();

    if (act.isBackground || type === 'BACKGROUND_NOTE') {
      return {
        label: 'Background & Account Note',
        icon: <FileText className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />,
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        ringColor: 'bg-amber-500',
      };
    }
    if (type === 'MESSAGE' || type === 'NOTE' || desc.includes('remark') || desc.includes('notes')) {
      return {
        label: 'Agent Remark',
        icon: <MessageSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />,
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
        ringColor: 'bg-blue-500',
      };
    }
    if (type.includes('CALL') || desc.includes('call') || desc.includes('dial')) {
      return {
        label: 'Call Activity',
        icon: <PhoneCall className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        ringColor: 'bg-emerald-500',
      };
    }
    if (type.includes('STATUS') || desc.includes('status')) {
      return {
        label: 'Status Change',
        icon: <SlidersHorizontal className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />,
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
        ringColor: 'bg-purple-500',
      };
    }
    if (type.includes('ASSIGN') || desc.includes('assign')) {
      return {
        label: 'Assignment',
        icon: <UserCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
        ringColor: 'bg-indigo-500',
      };
    }
    if (type.includes('TASK') || type.includes('FOLLOWUP') || desc.includes('follow-up') || desc.includes('callback')) {
      return {
        label: 'Follow-up Task',
        icon: <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />,
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        ringColor: 'bg-amber-500',
      };
    }
    return {
      label: 'Activity Event',
      icon: <Sparkles className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />,
      badgeClass: 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      ringColor: 'bg-slate-400',
    };
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl border border-border shadow-xl bg-card">
        {/* Header */}
        <DialogHeader className="p-5 pb-3 border-b border-border/80 bg-muted/20">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
                  {entityType === 'lead' ? (
                    <>
                      <Users className="h-3 w-3" /> Lead Assignment
                    </>
                  ) : entityType === 'ticket' ? (
                    <>
                      <Headphones className="h-3 w-3" /> Support Ticket
                    </>
                  ) : (
                    <>
                      <Clock className="h-3 w-3" /> Task & Follow-up
                    </>
                  )}
                </span>
                <StatusBadge status={status || entity.status} />
                <PriorityBadge priority={priority || entity.priority} />
              </div>

              <DialogTitle className="text-base font-bold text-foreground line-clamp-1">
                {entityTitle}
              </DialogTitle>

              {/* Contact Info Pills */}
              <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap pt-0.5">
                {entityPhone && (
                  <span className="flex items-center gap-1 font-mono">
                    <Phone className="h-3 w-3 text-emerald-600" /> {entityPhone}
                  </span>
                )}
                {entityEmail && (
                  <span className="flex items-center gap-1">
                    <Mail className="h-3 w-3 text-blue-600" /> {entityEmail}
                  </span>
                )}
                {entityCompany && (
                  <span className="flex items-center gap-1">
                    <Building className="h-3 w-3 text-slate-500" /> {entityCompany}
                  </span>
                )}
              </div>
            </div>

            {/* Direct Full Page Link */}
            {entityType === 'lead' ? (
              <Link href={`/leads/${entity.id}`} target="_blank">
                <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                  Full Lead <ExternalLink className="h-3 w-3" />
                </Button>
              </Link>
            ) : entityType === 'ticket' ? (
              <Link href={`/tickets/${entity.id}`} target="_blank">
                <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                  Full Ticket <ExternalLink className="h-3 w-3" />
                </Button>
              </Link>
            ) : null}
          </div>

          {/* Unified Navigation Tabs: 2 Clear Tabs */}
          <div className="flex items-center gap-2 pt-3 border-t border-border/40 mt-3">
            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'manage'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Quick Manage & Status
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('timeline')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'timeline'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              }`}
            >
              <History className="h-3.5 w-3.5" /> Activity Timeline & Notes
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-white/20">
                {activities.length}
              </span>
            </button>
          </div>
        </DialogHeader>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* TAB 1: QUICK MANAGE & STATUS CONTROLS */}
          {activeTab === 'manage' && (
            <div className="space-y-4">
              {/* Status, Priority, Assignee Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">
                    {entityType === 'lead' ? 'Lead Status' : entityType === 'ticket' ? 'Ticket Status' : 'Task Status'}
                  </Label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {entityType === 'lead' ? (
                        <>
                          <SelectItem value="New">New</SelectItem>
                          <SelectItem value="Contacted">Contacted</SelectItem>
                          <SelectItem value="Qualified">Qualified</SelectItem>
                          <SelectItem value="Proposal">Proposal</SelectItem>
                          <SelectItem value="Negotiation">Negotiation</SelectItem>
                          <SelectItem value="Won">Won</SelectItem>
                          <SelectItem value="Lost">Lost</SelectItem>
                        </>
                      ) : entityType === 'ticket' ? (
                        <>
                          <SelectItem value="Open">Open</SelectItem>
                          <SelectItem value="In Progress">In Progress</SelectItem>
                          <SelectItem value="Waiting for Customer">Waiting for Customer</SelectItem>
                          <SelectItem value="Resolved">Resolved</SelectItem>
                          <SelectItem value="Closed">Closed</SelectItem>
                        </>
                      ) : (
                        <>
                          <SelectItem value="Pending">Pending</SelectItem>
                          <SelectItem value="In Progress">In Progress</SelectItem>
                          <SelectItem value="Completed">Completed</SelectItem>
                          <SelectItem value="Cancelled">Cancelled</SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Priority Level</Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Low">Low</SelectItem>
                      <SelectItem value="Medium">Medium</SelectItem>
                      <SelectItem value="High">High</SelectItem>
                      <SelectItem value="Urgent">Urgent</SelectItem>
                      <SelectItem value="Critical">Critical</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Assigned Executive</Label>
                  <Select value={assignedTo} onValueChange={setAssignedTo}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Select assignee..." />
                    </SelectTrigger>
                    <SelectContent>
                      {agentsList.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.first_name} {a.last_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Remarks Field */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-indigo-600" />
                    Agent Remarks & Discussion Notes
                  </Label>
                  <span className="text-[11px] text-muted-foreground">Logged to timeline automatically</span>
                </div>
                <Textarea
                  placeholder="Enter call outcome, meeting discussion, customer requirement, or follow-up reason..."
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="min-h-[85px] text-xs resize-none"
                />
              </div>

              {/* Optional Schedule Next Callback */}
              <div className="p-3.5 rounded-lg border border-border/80 bg-muted/30 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Calendar className="h-3.5 w-3.5 text-primary" />
                  Schedule Follow-up Reminder / Next Callback (Optional)
                </div>
                <Input
                  type="datetime-local"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>
          )}

          {/* TAB 2: UNIFIED ACTIVITY TIMELINE AND NOTES & BACKGROUND */}
          {activeTab === 'timeline' && (
            <div className="space-y-4">
              {/* 1. Background & Account Notes (Collapsible / Editable Banner) */}
              <div className="p-4 rounded-xl border border-amber-200/80 bg-amber-50/50 dark:bg-amber-950/20 dark:border-amber-900/60 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <FileText className="h-4 w-4 text-amber-600" />
                    Background Notes & Account Context
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setIsEditingNotes(!isEditingNotes)}
                    className="h-7 px-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 dark:hover:bg-amber-900/40 gap-1"
                  >
                    <Edit3 className="h-3 w-3" />
                    {isEditingNotes ? 'Cancel Edit' : 'Edit Background'}
                  </Button>
                </div>

                {isEditingNotes ? (
                  <div className="space-y-2 pt-1">
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Enter customer requirement, company background, or permanent instructions..."
                      className="min-h-[80px] text-xs bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-800"
                    />
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setIsEditingNotes(false);
                          toast.success('Background note updated. Click Save Changes to commit.');
                        }}
                        className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1"
                      >
                        <Check className="h-3 w-3" /> Done
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-amber-950/90 dark:text-amber-200/90 leading-relaxed whitespace-pre-wrap">
                    {notes && notes.trim()
                      ? notes
                      : 'No background description provided yet. Click "Edit Background" to record account details or instructions.'}
                  </p>
                )}
              </div>

              {/* 2. Quick Inline Remark / Note Poster */}
              <form onSubmit={handlePostTimelineNote} className="flex items-center gap-2 pt-1">
                <div className="relative flex-1">
                  <Input
                    placeholder="Type a quick discussion remark or follow-up note to log into timeline..."
                    value={newTimelineNote}
                    onChange={(e) => setNewTimelineNote(e.target.value)}
                    className="h-9 text-xs pr-8 bg-background"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!newTimelineNote.trim() || isPostingNote}
                  className="h-9 px-3.5 text-xs font-semibold gap-1.5 shrink-0 bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {isPostingNote ? <LoadingSpinner size="sm" /> : <Send className="h-3.5 w-3.5" />}
                  Post Remark
                </Button>
              </form>

              {/* 3. Chronological Unified Timeline Stream */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between border-b border-border/60 pb-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-indigo-600" />
                    Chronological Timeline & Discussion Feed ({activities.length})
                  </span>
                  <span className="text-[11px] text-muted-foreground">Newest events first</span>
                </div>

                {isLoadingActivities ? (
                  <div className="py-12 text-center">
                    <LoadingSpinner size="md" text="Loading unified activity timeline..." />
                  </div>
                ) : activities.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground space-y-2">
                    <History className="h-8 w-8 mx-auto opacity-30" />
                    <p className="text-xs font-medium">No timeline events recorded yet</p>
                    <p className="text-[11px]">Type a remark above or update status to create the first record.</p>
                  </div>
                ) : (
                  <div className="relative pl-6 border-l-2 border-border/80 space-y-3.5 my-3">
                    {activities.map((act, index) => {
                      const badge = getTimelineBadge(act);
                      return (
                        <div key={act.id || index} className="relative group">
                          {/* Timeline dot */}
                          <div
                            className={`absolute -left-[31px] top-1.5 w-3 h-3 rounded-full ${badge.ringColor} ring-4 ring-background shadow-xs`}
                          />

                          {/* Event Card */}
                          <div className="p-3.5 rounded-xl border border-border/80 bg-card hover:border-primary/40 hover:shadow-xs transition-all space-y-2">
                            {/* Card Header: Type Badge, Actor, Timestamp */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.badgeClass}`}
                                >
                                  {badge.icon}
                                  {badge.label}
                                </span>
                                <span className="text-xs font-bold text-foreground">
                                  {act.performed_by_name || act.user_name || act.sent_by_name || 'System Executive'}
                                </span>
                              </div>

                              <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                                {formatDate(act.created_at)}
                              </span>
                            </div>

                            {/* Card Body: Description / Remark text */}
                            <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap bg-muted/20 p-2.5 rounded-lg border border-border/40">
                              {act.description || act.note || act.details || act.message || act.activity_type}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <DialogFooter className="p-4 border-t border-border bg-muted/10 flex items-center justify-between sm:justify-between">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isSaving} className="text-xs">
            Cancel
          </Button>

          <Button
            size="sm"
            onClick={handleSave}
            disabled={isSaving}
            className="gap-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs"
          >
            {isSaving ? (
              <>
                <LoadingSpinner size="sm" /> Saving...
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" /> Save Changes
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
