"use client";

import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { formatDate } from '@/lib/utils';
import {
  User,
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
  const [activeTab, setActiveTab] = useState<'manage' | 'notes' | 'timeline'>('manage');
  const [status, setStatus] = useState<string>('');
  const [priority, setPriority] = useState<string>('Medium');
  const [assignedTo, setAssignedTo] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [agentsList, setAgentsList] = useState<any[]>([]);

  const [activities, setActivities] = useState<any[]>([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Initialize data when entity opens
  useEffect(() => {
    if (!isOpen || !entity) return;

    setStatus(entity.status || (entityType === 'lead' ? 'New' : entityType === 'ticket' ? 'Open' : 'Pending'));
    setPriority(entity.priority || 'Medium');
    setAssignedTo(entity.assigned_to || entity.assignedTo || '');
    setRemarks('');
    setNotes(entity.notes || entity.description || '');
    setFollowUpDate('');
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
      if (entityType === 'lead') {
        const res = await leadService.getLeadActivities(entity.id);
        if (res.data?.success && res.data?.data) {
          setActivities(res.data.data);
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
          const combined = [...act, ...msgs].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
          setActivities(combined);
        }
      } else if (entityType === 'task') {
        // For task / follow-up, if lead_id or customer_id exists, fetch lead activities
        if (entity.lead_id) {
          const res = await leadService.getLeadActivities(entity.lead_id);
          if (res.data?.success && res.data?.data) {
            setActivities(res.data.data);
          }
        } else {
          setActivities([
            {
              id: entity.id,
              activity_type: 'TASK_SCHEDULED',
              description: `Task "${entity.title}" scheduled for ${formatDate(entity.scheduled_at)}`,
              performed_by_name: entity.assigned_to_name || 'System',
              created_at: entity.created_at,
            },
          ]);
        }
      }
    } catch {
      setActivities([]);
    } finally {
      setIsLoadingActivities(false);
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

        toast.success('Lead updated and remarks logged successfully');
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

  // Title and subtitle derivation
  const entityTitle =
    entityType === 'lead'
      ? `${entity.first_name || entity.firstName || ''} ${entity.last_name || entity.lastName || ''}`.trim() || 'Lead Profile'
      : entityType === 'ticket'
      ? `${entity.ticket_number ? `${entity.ticket_number}: ` : ''}${entity.title || 'Support Ticket'}`
      : entity.title || 'Follow-up Task';

  const entityPhone = entity.phone || entity.customer_phone || entity.lead_phone;
  const entityEmail = entity.email || entity.customer_email || entity.lead_email;
  const entityCompany = entity.company || entity.customer_company;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl border border-border shadow-xl bg-card">
        {/* Header */}
        <DialogHeader className="p-5 pb-3 border-b border-border/80 bg-muted/20">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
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
              {/* Contact summary */}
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

            {/* Direct Link Button */}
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

          {/* Navigation Sub-Tabs */}
          <div className="flex items-center gap-1 pt-3 border-t border-border/40 mt-3">
            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                activeTab === 'manage'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Quick Manage & Remarks
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('notes')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                activeTab === 'notes'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              }`}
            >
              <FileText className="h-3.5 w-3.5" /> Notes & Background
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('timeline')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                activeTab === 'timeline'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              }`}
            >
              <History className="h-3.5 w-3.5" /> Activity Timeline
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[9px] bg-muted/80">
                {activities.length}
              </span>
            </button>
          </div>
        </DialogHeader>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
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
                  <span className="text-[11px] text-muted-foreground">Logged to activity timeline</span>
                </div>
                <Textarea
                  placeholder="Enter call outcome, meeting discussion, customer requirement, or follow-up reason..."
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="min-h-[85px] text-xs resize-none"
                />
              </div>

              {/* Optional Schedule Next Callback */}
              <div className="p-3 rounded-lg border border-border/80 bg-muted/30 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Calendar className="h-3.5 w-3.5 text-primary" />
                  Schedule Follow-up Reminder (Optional)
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

          {activeTab === 'notes' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-indigo-600" />
                  Background Description & Account Notes
                </Label>
                <Textarea
                  placeholder="Comprehensive account background, customer history, business profile or special instructions..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-[160px] text-xs leading-relaxed"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                These background notes stay permanently associated with this {entityType} record.
              </p>
            </div>
          )}

          {activeTab === 'timeline' && (
            <div className="space-y-3">
              {isLoadingActivities ? (
                <div className="py-12 text-center">
                  <LoadingSpinner size="md" text="Loading activity history..." />
                </div>
              ) : activities.length === 0 ? (
                <div className="py-12 text-center text-muted-foreground">
                  <History className="h-8 w-8 mx-auto opacity-30 mb-2" />
                  <p className="text-xs font-medium">No recorded activities yet</p>
                  <p className="text-[11px]">Save a remark or update status to record the first event.</p>
                </div>
              ) : (
                <div className="relative pl-4 border-l-2 border-border/80 space-y-3 my-2">
                  {activities.map((act, index) => (
                    <div key={act.id || index} className="relative group">
                      <div className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full bg-primary ring-4 ring-background" />
                      <div className="p-3 rounded-lg border border-border/80 bg-card hover:bg-muted/30 transition-colors space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-foreground">
                            {act.performed_by_name || act.user_name || 'System Executive'}
                          </span>
                          <span className="text-muted-foreground font-mono">
                            {formatDate(act.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground leading-normal">
                          {act.description || act.note || act.details || act.activity_type}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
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
