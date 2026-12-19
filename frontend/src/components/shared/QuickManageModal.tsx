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
import { DEFAULT_LEAD_STATUSES, fetchLeadStatuses } from '@/lib/leadStatuses';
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
  const [leadStatus, setLeadStatus] = useState<string>('New');
  const [priority, setPriority] = useState<string>('Medium');
  const [assignedTo, setAssignedTo] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [agentsList, setAgentsList] = useState<any[]>([]);
  const [leadStatusOptions, setLeadStatusOptions] = useState<string[]>([...DEFAULT_LEAD_STATUSES]);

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
    setLeadStatus(entity.lead_status || 'New');
    setPriority(entity.lead_priority || entity.priority || 'Medium');
    setAssignedTo(entity.assigned_to || entity.assignedTo || '');
    setRemarks('');
    setNotes(entity.notes || entity.description || '');
    setIsEditingNotes(false);
    setFollowUpDate('');
    setNewTimelineNote('');
    setActiveTab('manage');

    // Fetch agents for assignment dropdown
    api.get('/users/assignable').then((res) => {
      if (res.data?.success && res.data?.data) {
        setAgentsList(res.data.data);
      }
    }).catch(() => {});

    // Fetch database-driven lead statuses for both Lead Hub and Lead-linked Follow-ups
    if (entityType === 'lead' || (entityType === 'task' && entity.lead_id)) {
      fetchLeadStatuses().then((list) => setLeadStatusOptions(list));
    }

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

      // Clean up activity descriptions (strip legacy "Remarks updated: " prefix)
      fetched = fetched.map((a: any) => {
        let cleanDesc = a.description || a.note || a.details || a.message || '';
        if (cleanDesc.startsWith('Remarks updated: ')) {
          cleanDesc = cleanDesc.replace(/^Remarks updated:\s*/, '');
        }
        return {
          ...a,
          description: cleanDesc,
        };
      });

      if (entityType === 'ticket') {
        // FOR TICKETS: Consolidate Ticket Creation, Subject, and Issue Details into ONE cohesive card!
        // Never split ticket description into a separate parsed note.
        let foundCreation = false;
        fetched = fetched.map((a: any) => {
          const type = (a.activity_type || '').toUpperCase();
          const desc = (a.description || '').toLowerCase();
          const isCreation = type === 'CREATED' || desc.startsWith('ticket created');

          if (isCreation) {
            foundCreation = true;
            return {
              ...a,
              activity_type: 'TICKET_CREATED',
              ticketNumber: entity.ticket_number,
              ticketTitle: entity.title,
              ticketDescription: entity.description,
              assignedToName: entity.assigned_to_name || entity.assignedToName,
              categoryName: entity.category_name,
              priority: entity.priority,
            };
          }
          return a;
        });

        if (!foundCreation) {
          fetched.push({
            id: 'ticket-creation-unified',
            activity_type: 'TICKET_CREATED',
            ticketNumber: entity.ticket_number,
            ticketTitle: entity.title,
            ticketDescription: entity.description,
            description: `Support ticket #${entity.ticket_number || ''} created: ${entity.title || ''}`,
            assignedToName: entity.assigned_to_name || entity.assignedToName,
            categoryName: entity.category_name,
            priority: entity.priority,
            performed_by_name: entity.created_by_name || 'Admin / System',
            created_at: entity.created_at || new Date().toISOString(),
          });
        }
      } else {
        // FOR LEADS: Parse multi-part notes separated by dashes (---)
        const rawNotes = entity.notes || '';
        if (rawNotes.trim()) {
          const segments = rawNotes
            .split(/\r?\n?-{3,}\r?\n?/)
            .map((s: string) => s.trim())
            .filter(Boolean);

          segments.forEach((segment: string, idx: number) => {
            const exists = fetched.some((a) => {
              const desc = (a.description || '').trim();
              return desc === segment || desc.includes(segment);
            });

            if (!exists) {
              fetched.push({
                id: `parsed-note-${idx}`,
                activity_type: idx === 0 ? 'CLIENT_REQUIREMENT' : 'NOTE',
                description: segment,
                performed_by_name:
                  idx === 0
                    ? entity.created_by_name || 'Account Origin'
                    : entity.assigned_to_name || entity.assignedToName || 'Assigned Agent',
                created_at:
                  idx === 0
                    ? entity.created_at || new Date().toISOString()
                    : entity.updated_at || entity.created_at || new Date().toISOString(),
              });
            }
          });
        }

        // Add assignment milestone if assigned agent exists and not already in activities
        const hasAssignmentActivity = fetched.some((a: any) => {
          const t = (a.activity_type || '').toUpperCase();
          const d = (a.description || '').toLowerCase();
          return t.includes('ASSIGN') || d.includes('assigned to');
        });

        if (!hasAssignmentActivity && (entity.assigned_to_name || entity.assignedToName)) {
          fetched.push({
            id: 'initial-assignment-milestone',
            activity_type: 'ASSIGNMENT',
            description: `Assigned to ${entity.assigned_to_name || entity.assignedToName}`,
            performed_by_name: entity.created_by_name || 'Admin / System',
            created_at: entity.created_at || new Date().toISOString(),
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
      if (onSuccess) onSuccess();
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
          const isoFollowUp = followUpDate && !Number.isNaN(new Date(followUpDate).getTime())
            ? new Date(followUpDate).toISOString()
            : followUpDate || undefined;
          await api.patch(`/leads/${entity.id}/remarks`, {
            notes: remarks.trim(),
            status: status !== entity.status ? status : undefined,
            followUpAt: isoFollowUp,
          });
        }

        // 2. Reassign executive via dedicated assignment endpoint
        if (assignedTo && assignedTo !== (entity.assigned_to || entity.assignedTo)) {
          await api.patch(`/leads/${entity.id}/assign`, {
            assignedTo,
          });
        }

        // 3. Update general details (priority, notes)
        const updatePayload: any = {};
        if (priority !== entity.priority) updatePayload.priority = priority;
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
        // Task / Follow-up update + sync remarks & lead status back to Leads Hub
        const isoFollowUp = followUpDate && !Number.isNaN(new Date(followUpDate).getTime())
          ? new Date(followUpDate).toISOString()
          : followUpDate || undefined;
        const taskPayload: any = {
          priority,
        };
        if (status !== entity.status) taskPayload.status = status;
        if (assignedTo && assignedTo !== (entity.assigned_to || entity.assignedTo)) taskPayload.assignedTo = assignedTo;
        if (notes !== (entity.notes || entity.description || '')) taskPayload.description = notes;
        if (remarks.trim()) taskPayload.remarks = remarks.trim();
        if (entity.lead_id && leadStatus !== (entity.lead_status || 'New')) taskPayload.leadStatus = leadStatus;
        if (isoFollowUp) taskPayload.followUpAt = isoFollowUp;

        await api.put(`/follow-ups/${entity.id}`, taskPayload);

        toast.success(entity.lead_id ? 'Follow-up & Lead synced successfully' : 'Task details updated successfully');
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

  // Helper to extract 2-letter initials for agent avatar
  const getInitials = (name?: string) => {
    if (!name || !name.trim()) return 'AG';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  // Render icon & category badge for each timeline event
  const getTimelineBadge = (act: any) => {
    const type = (act.activity_type || '').toUpperCase();
    const desc = (act.description || '').toLowerCase();

    // 1. Support Tickets
    if (
      type.includes('TICKET') ||
      (type === 'CREATED' && entityType === 'ticket') ||
      desc.startsWith('ticket created') ||
      desc.startsWith('support ticket') ||
      desc.includes('ticket #')
    ) {
      return {
        label: 'Support Ticket',
        icon: <Headphones className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
        ringColor: 'bg-indigo-500',
      };
    }

    // 2. Client Requirements & Background Notes
    if (act.isBackground || type === 'BACKGROUND_NOTE' || type === 'CLIENT_REQUIREMENT' || desc.includes('requirement')) {
      return {
        label: 'Client Requirement',
        icon: <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        ringColor: 'bg-emerald-500',
      };
    }

    // 3. Assignment
    if (type.includes('ASSIGN') || desc.includes('assigned to') || desc.startsWith('assigned')) {
      return {
        label: entityType === 'ticket' ? 'Ticket Assigned' : 'Lead Assigned',
        icon: <UserCheck className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />,
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
        ringColor: 'bg-purple-500',
      };
    }

    // 4. Calls
    if (type.includes('CALL') || desc.includes('call') || desc.includes('dial')) {
      return {
        label: 'Call Activity',
        icon: <PhoneCall className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />,
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
        ringColor: 'bg-blue-500',
      };
    }

    // 5. Stage / Status Updates (strictly check prefix or specific status words to avoid matching tickets with 'status' in title)
    if (
      type.includes('STATUS') ||
      type.includes('STAGE') ||
      desc.startsWith('status changed') ||
      desc.startsWith('status updated') ||
      desc.startsWith('stage updated') ||
      desc.startsWith('stage changed')
    ) {
      return {
        label: 'Stage Update',
        icon: <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />,
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        ringColor: 'bg-amber-500',
      };
    }

    // 6. Follow-up Tasks
    if (type.includes('TASK') || type.includes('FOLLOWUP') || desc.includes('follow-up') || desc.includes('callback')) {
      return {
        label: 'Follow-up Task',
        icon: <Clock className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />,
        badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
        ringColor: 'bg-cyan-500',
      };
    }

    // 7. General Note / Remark
    return {
      label: 'Discussion Note',
      icon: <MessageSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />,
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
      ringColor: 'bg-indigo-500',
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
                {entityType === 'task' ? (
                  <StatusBadge status={entity.lead_id ? (leadStatus || entity.lead_status || 'New') : (status || entity.status)} />
                ) : (
                  <StatusBadge status={status || entity.status} />
                )}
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
              <Link href={`/contact-360?id=${entity.id}`} target="_blank">
                <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                  Client 360° <ExternalLink className="h-3 w-3" />
                </Button>
              </Link>
            ) : entityType === 'ticket' ? (
              <div className="flex items-center gap-1">
                {(entity.customer_id || entity.lead_id) && (
                  <Link href={`/contact-360?id=${entity.customer_id || entity.lead_id}`} target="_blank">
                    <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/30">
                      Client 360° <ExternalLink className="h-3 w-3" />
                    </Button>
                  </Link>
                )}
                <Link href={`/tickets/${entity.id}`} target="_blank">
                  <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                    Full Ticket <ExternalLink className="h-3 w-3" />
                  </Button>
                </Link>
              </div>
            ) : (entity.customer_id || entity.lead_id) ? (
              <Link href={`/contact-360?id=${entity.customer_id || entity.lead_id}`} target="_blank">
                <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/30">
                  Client 360° <ExternalLink className="h-3 w-3" />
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
                    {entityType === 'ticket' ? 'Ticket Status' : 'Lead Status'}
                  </Label>
                  {entityType === 'task' && entity.lead_id ? (
                    <Select value={leadStatus} onValueChange={setLeadStatus}>
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {leadStatusOptions.map((opt) => (
                          <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                        ))}
                        {leadStatus && !leadStatusOptions.includes(leadStatus) && (
                          <SelectItem value={leadStatus}>{leadStatus}</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Select value={status} onValueChange={setStatus}>
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {entityType === 'ticket' ? (
                          <>
                            <SelectItem value="Open">Open</SelectItem>
                            <SelectItem value="In Progress">In Progress</SelectItem>
                            <SelectItem value="Waiting for Customer">Waiting for Customer</SelectItem>
                            <SelectItem value="Resolved">Resolved</SelectItem>
                            <SelectItem value="Closed">Closed</SelectItem>
                          </>
                        ) : (
                          <>
                            {leadStatusOptions.map((opt) => (
                              <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                            ))}
                            {status && !leadStatusOptions.includes(status) && (
                              <SelectItem value={status}>{status}</SelectItem>
                            )}
                          </>
                        )}
                      </SelectContent>
                    </Select>
                  )}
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

          {/* TAB 2: UNIFIED ACTIVITY TIMELINE AND ENGAGEMENT HISTORY */}
          {activeTab === 'timeline' && (
            <div className="space-y-2.5">
              {/* 1. Sleek Compact Discussion Composer */}
              <form onSubmit={handlePostTimelineNote} className="flex items-center gap-2 p-2 rounded-lg border border-border/70 bg-muted/20">
                <Input
                  placeholder="Type conversation notes, customer remarks, or discussion summary..."
                  value={newTimelineNote}
                  onChange={(e) => setNewTimelineNote(e.target.value)}
                  className="h-8 text-xs bg-background flex-1"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={!newTimelineNote.trim() || isPostingNote}
                  className="h-8 px-3 text-xs font-semibold gap-1.5 shrink-0 bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs"
                >
                  {isPostingNote ? <LoadingSpinner size="sm" /> : <Send className="h-3 w-3" />}
                  Add Note
                </Button>
              </form>

              {/* 2. Chronological History Timeline Stream */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between border-b border-border/60 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-primary" />
                    <span className="text-xs font-bold text-foreground">
                      Timeline & Discussion Feed
                    </span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20">
                      {activities.length}
                    </span>
                  </div>
                  <span className="text-[10px] text-muted-foreground font-medium">Newest first</span>
                </div>

                {isLoadingActivities ? (
                  <div className="py-8 text-center">
                    <LoadingSpinner size="md" text="Loading engagement timeline..." />
                  </div>
                ) : activities.length === 0 ? (
                  <div className="py-8 text-center text-muted-foreground space-y-1">
                    <History className="h-6 w-6 mx-auto opacity-30" />
                    <p className="text-xs font-medium">No timeline events recorded yet</p>
                    <p className="text-[11px]">Type a remark above to add the first conversation note.</p>
                  </div>
                ) : (
                  <div className="max-h-[380px] overflow-y-auto pr-1">
                    <div className="relative pl-5 sm:pl-6 border-l-2 border-indigo-200 dark:border-indigo-950 space-y-2.5 my-2">
                      {activities.map((act, index) => {
                        const badge = getTimelineBadge(act);
                        const actorName = act.performed_by_name || act.user_name || act.sent_by_name || 'System Executive';
                        const initials = getInitials(actorName);

                        return (
                          <div key={act.id || index} className="relative group">
                            {/* Timeline dot */}
                            <div
                              className={`absolute -left-[27px] sm:-left-[31px] top-2 w-2.5 h-2.5 rounded-full ${badge.ringColor} ring-3 ring-background shadow-xs`}
                            />

                            {/* Event Card */}
                            <div className="p-2.5 px-3 rounded-lg border border-border/70 bg-card hover:border-primary/40 hover:bg-muted/10 transition-colors space-y-1.5">
                              {/* Card Header: Agent Identity, Event Badge, Timestamp */}
                              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                  <div className="h-5 w-5 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center text-[9px] font-bold shrink-0">
                                    {initials}
                                  </div>
                                  <span className="text-xs font-semibold text-foreground truncate max-w-[120px] sm:max-w-[180px]">
                                    {actorName}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold border ${badge.badgeClass}`}
                                  >
                                    {badge.icon}
                                    {badge.label}
                                  </span>
                                </div>

                                <span className="text-[10px] text-muted-foreground font-mono shrink-0 flex items-center gap-1">
                                  <Clock className="h-3 w-3 text-muted-foreground/60" />
                                  {formatDate(act.created_at)}
                                </span>
                              </div>

                              {/* Card Body: Discussion Notes / Remarks Text */}
                              {act.ticketDescription || act.ticketTitle ? (
                                <div className="bg-muted/30 dark:bg-muted/20 p-2.5 rounded-md border border-border/40 text-xs text-foreground/90 leading-snug space-y-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {act.ticketNumber && (
                                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-bold border border-indigo-200 dark:border-indigo-800">
                                        {act.ticketNumber}
                                      </span>
                                    )}
                                    <span className="font-semibold text-foreground text-xs">
                                      {act.ticketTitle || act.description}
                                    </span>
                                    {act.priority && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300">
                                        {act.priority} Priority
                                      </span>
                                    )}
                                    {act.categoryName && (
                                      <span className="text-[10px] text-muted-foreground">
                                        • {act.categoryName}
                                      </span>
                                    )}
                                  </div>

                                  {act.ticketDescription && (
                                    <div className="p-2 rounded bg-background border border-border/60 text-muted-foreground text-[11px] leading-relaxed">
                                      <span className="font-semibold text-foreground block text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                                        Issue Details & Customer Requirements:
                                      </span>
                                      {act.ticketDescription}
                                    </div>
                                  )}

                                  {act.assignedToName && (
                                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-0.5">
                                      <span className="font-medium text-foreground">Assigned Executive:</span>
                                      <span className="text-primary font-medium">{act.assignedToName}</span>
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="bg-muted/30 dark:bg-muted/20 px-2.5 py-1.5 rounded-md border border-border/40 text-xs text-foreground/90 leading-snug whitespace-pre-wrap">
                                  {act.description || act.note || act.details || act.message || 'No remarks text recorded.'}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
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
