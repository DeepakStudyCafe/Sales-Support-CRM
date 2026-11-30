"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { formatDate } from '@/lib/utils';
import {
  Phone,
  PhoneCall,
  Mail,
  Building,
  MapPin,
  Calendar,
  UserCheck,
  Clock,
  History,
  Send,
  ArrowLeft,
  FileText,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  User,
  CheckCircle2,
} from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [lead, setLead] = useState<any>(null);
  const [activities, setActivities] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Discussion / Conversation Remark Composer
  const [newTimelineNote, setNewTimelineNote] = useState('');
  const [isPostingNote, setIsPostingNote] = useState(false);

  // Status update
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Click-to-Call modal
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [didNumber, setDidNumber] = useState('');
  const [isCalling, setIsCalling] = useState(false);

  // Schedule follow-up modal
  const [followUpModalOpen, setFollowUpModalOpen] = useState(false);
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [isScheduling, setIsScheduling] = useState(false);

  const fetchLeadData = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    try {
      const res = await api.get(`/leads/${id}`);
      if (res.data?.success && res.data?.data) {
        const leadData = res.data.data;
        setLead(leadData);

        let actList: any[] = [...(leadData.activities || [])];

        // Clean up activity descriptions (strip legacy "Remarks updated: " prefix)
        actList = actList.map((a: any) => {
          let cleanDesc = a.description || a.note || a.details || '';
          if (cleanDesc.startsWith('Remarks updated: ')) {
            cleanDesc = cleanDesc.replace(/^Remarks updated:\s*/, '');
          }
          return {
            ...a,
            description: cleanDesc,
          };
        });

        // Parse legacy multi-part notes separated by dashes (---)
        const rawNotes = leadData.notes || leadData.description || '';
        if (rawNotes.trim()) {
          const segments = rawNotes
            .split(/\r?\n?-{3,}\r?\n?/)
            .map((s: string) => s.trim())
            .filter(Boolean);

          segments.forEach((segment: string, idx: number) => {
            const exists = actList.some((a: any) => {
              const desc = (a.description || '').trim();
              return desc === segment || desc.includes(segment);
            });

            if (!exists) {
              actList.push({
                id: `parsed-note-${idx}`,
                activity_type: idx === 0 ? 'CLIENT_REQUIREMENT' : 'NOTE',
                description: segment,
                performed_by_name:
                  idx === 0
                    ? leadData.created_by_name || 'Account Origin'
                    : leadData.assigned_to_name || 'Assigned Agent',
                created_at:
                  idx === 0
                    ? leadData.created_at || new Date().toISOString()
                    : leadData.updated_at || leadData.created_at || new Date().toISOString(),
              });
            }
          });
        }

        // Add assignment milestone if not already present as an activity
        const hasAssignmentActivity = actList.some((a: any) => {
          const t = (a.activity_type || '').toUpperCase();
          const d = (a.description || '').toLowerCase();
          return t.includes('ASSIGN') || d.includes('assigned to');
        });

        if (!hasAssignmentActivity && leadData.assigned_to_name) {
          actList.push({
            id: 'initial-assignment-milestone',
            activity_type: 'ASSIGNMENT',
            description: `Lead assigned to ${leadData.assigned_to_name}`,
            performed_by_name: leadData.created_by_name || 'Admin / System',
            created_at: leadData.created_at || new Date().toISOString(),
          });
        }

        // Sort chronologically: newest interaction first
        actList.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setActivities(actList);
      }
    } catch {
      toast.error('Failed to load lead details');
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchLeadData();
  }, [fetchLeadData]);

  const handleStatusChange = async (newStatus: string) => {
    setIsUpdatingStatus(true);
    try {
      const res = await api.put(`/leads/${id}`, { status: newStatus });
      if (res.data?.success) {
        toast.success(`Status updated to ${newStatus}`);
        setLead((prev: any) => ({ ...prev, status: newStatus }));
        fetchLeadData();
      }
    } catch {
      toast.error('Failed to update status');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Post conversation remark or discussion note to timeline
  const handlePostTimelineNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTimelineNote.trim()) return;

    setIsPostingNote(true);
    try {
      const res = await api.patch(`/leads/${id}/remarks`, {
        notes: newTimelineNote.trim(),
      });
      if (res.data?.success) {
        toast.success('Conversation remark added to history');
        setNewTimelineNote('');
        fetchLeadData();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to post remark');
    } finally {
      setIsPostingNote(false);
    }
  };

  const handleInitiateCall = async () => {
    setIsCalling(true);
    try {
      const res = await api.post('/calls/click-to-call', {
        customerPhone: lead.phone,
        did: didNumber || 'DEFAULT_DID',
        leadId: lead.id,
      });
      if (res.data?.success) {
        toast.success('Call initiated via IVR Solutions');
        setCallModalOpen(false);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Call initiation failed');
    } finally {
      setIsCalling(false);
    }
  };

  const handleScheduleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpTitle || !followUpDate) return;

    setIsScheduling(true);
    try {
      const res = await api.post('/follow-ups', {
        title: followUpTitle,
        scheduledAt: new Date(followUpDate).toISOString(),
        assignedTo: lead.assigned_to,
        leadId: lead.id,
        type: 'Callback',
      });
      if (res.data?.success) {
        toast.success('Follow-up task scheduled successfully');
        setFollowUpModalOpen(false);
        setFollowUpTitle('');
        setFollowUpDate('');
        fetchLeadData();
      }
    } catch {
      toast.error('Failed to schedule follow-up');
    } finally {
      setIsScheduling(false);
    }
  };

  const handleConvertToCustomer = async () => {
    try {
      const res = await api.patch(`/leads/${id}/convert`, {});
      if (res.data?.success) {
        toast.success('Lead converted to Customer 360');
        router.push(`/customers/${res.data.data.customerId}`);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to convert lead');
    }
  };

  // Helper to extract 2-letter initials for agent avatar
  const getInitials = (name?: string) => {
    if (!name || !name.trim()) return 'AG';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  // Badge configuration based on activity type
  const getTimelineBadge = (act: any) => {
    const type = (act.activity_type || '').toUpperCase();
    const desc = (act.description || '').toLowerCase();

    if (type === 'CLIENT_REQUIREMENT' || type === 'BACKGROUND_NOTE' || desc.includes('requirement')) {
      return {
        label: 'Client Requirement',
        icon: <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        ringColor: 'bg-emerald-500',
      };
    }
    if (type.includes('ASSIGN') || desc.includes('assigned to') || desc.includes('assign')) {
      return {
        label: 'Lead Assignment',
        icon: <UserCheck className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />,
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
        ringColor: 'bg-purple-500',
      };
    }
    if (type.includes('CALL') || desc.includes('call') || desc.includes('dial')) {
      return {
        label: 'Call Activity',
        icon: <PhoneCall className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />,
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
        ringColor: 'bg-blue-500',
      };
    }
    if (type.includes('STATUS') || desc.includes('stage') || desc.includes('status changed')) {
      return {
        label: 'Stage Update',
        icon: <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />,
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        ringColor: 'bg-amber-500',
      };
    }
    if (type.includes('CONVERT') || desc.includes('converted')) {
      return {
        label: 'Converted to Customer',
        icon: <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />,
        badgeClass: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
        ringColor: 'bg-teal-500',
      };
    }
    if (type.includes('TASK') || type.includes('FOLLOWUP') || desc.includes('follow-up') || desc.includes('callback')) {
      return {
        label: 'Follow-up Task',
        icon: <Clock className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />,
        badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
        ringColor: 'bg-cyan-500',
      };
    }
    return {
      label: 'Conversation & Remarks',
      icon: <MessageSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />,
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
      ringColor: 'bg-indigo-500',
    };
  };

  if (isLoading) {
    return <LoadingSpinner size="lg" text="Loading lead record..." />;
  }

  if (!lead) {
    return (
      <div className="text-center py-12">
        <h3 className="text-lg font-semibold">Lead record not found</h3>
        <Link href="/leads">
          <Button variant="outline" className="mt-4">
            Back to Leads
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl pb-16">
      <PageHeader
        title={`${lead.first_name} ${lead.last_name || ''}`}
        subtitle={`Lead ID: ${lead.id.slice(0, 8)} • Source: ${lead.source_name || 'Direct'}`}
        breadcrumbs={[
          { label: 'Sales', href: '/leads' },
          { label: 'All Leads', href: '/leads' },
          { label: `${lead.first_name} ${lead.last_name || ''}` },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/leads">
              <Button variant="outline" size="sm" className="h-9 gap-1 text-xs">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </Button>
            </Link>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white h-9 gap-1.5 text-xs font-semibold"
              onClick={() => setCallModalOpen(true)}
            >
              <Phone className="h-3.5 w-3.5" /> Click to Call
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-9 gap-1.5 text-xs"
              onClick={() => {
                setFollowUpTitle(`Follow up with ${lead.first_name}`);
                setFollowUpModalOpen(true);
              }}
            >
              <Calendar className="h-3.5 w-3.5" /> Schedule Follow-up
            </Button>
            {lead.status !== 'Converted' && (
              <Button
                size="sm"
                className="bg-purple-600 hover:bg-purple-700 text-white h-9 gap-1.5 text-xs font-semibold"
                onClick={handleConvertToCustomer}
              >
                <UserCheck className="h-3.5 w-3.5" /> Convert to Customer
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Lead Info Card */}
        <div className="space-y-6">
          <Card className="shadow-xs border border-border/80">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base font-semibold">Lead Status</CardTitle>
                <PriorityBadge priority={lead.priority} />
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-xs text-muted-foreground mb-1.5 block">Update Stage</Label>
                <Select
                  value={lead.status}
                  onValueChange={handleStatusChange}
                  disabled={isUpdatingStatus}
                >
                  <SelectTrigger className="w-full h-9 text-xs font-semibold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="New">New</SelectItem>
                    <SelectItem value="Assigned">Assigned</SelectItem>
                    <SelectItem value="Contacted">Contacted</SelectItem>
                    <SelectItem value="Interested">Interested</SelectItem>
                    <SelectItem value="Follow-up">Follow-up</SelectItem>
                    <SelectItem value="Qualified">Qualified</SelectItem>
                    <SelectItem value="Converted">Converted</SelectItem>
                    <SelectItem value="Lost">Lost</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="border-t pt-3 space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="font-semibold text-foreground">{lead.phone}</span>
                </div>
                {lead.alt_phone && (
                  <div className="flex items-center gap-2 pl-5 text-muted-foreground">
                    Alt: {lead.alt_phone}
                  </div>
                )}
                {lead.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>{lead.email}</span>
                  </div>
                )}
                {lead.company && (
                  <div className="flex items-center gap-2">
                    <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>{lead.company}</span>
                  </div>
                )}
                {(lead.city || lead.state) && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>
                      {lead.city} {lead.state ? `, ${lead.state}` : ''}
                    </span>
                  </div>
                )}
              </div>

              <div className="border-t pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Assigned Agent:</span>
                  <span className="font-medium text-foreground">
                    {lead.assigned_to_name || 'Unassigned'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Lead Source:</span>
                  <span className="font-medium text-foreground">{lead.source_name || '-'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Created Date:</span>
                  <span className="text-muted-foreground">{formatDate(lead.created_at)}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Columns (2 spans): Unified Person History Timeline */}
        <div className="lg:col-span-2 space-y-4">
          {/* 1. Sleek Discussion & Remarks Composer */}
          <div className="p-4 rounded-xl border border-indigo-100 dark:border-indigo-950/60 bg-gradient-to-r from-indigo-50/40 via-background to-background dark:from-indigo-950/20 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                <MessageSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Log Discussion & Conversation Remarks
              </div>
              <span className="text-[11px] text-muted-foreground font-medium">Adds event directly to timeline</span>
            </div>
            <form onSubmit={handlePostTimelineNote} className="space-y-2.5">
              <Textarea
                rows={2}
                placeholder="Record discussion notes, what customer said, meeting summary, or next action..."
                value={newTimelineNote}
                onChange={(e) => setNewTimelineNote(e.target.value)}
                className="text-xs resize-none bg-background border-border/80 focus-visible:ring-indigo-500"
              />
              <div className="flex justify-end items-center gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={!newTimelineNote.trim() || isPostingNote}
                  className="h-8 px-3.5 text-xs font-semibold gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {isPostingNote ? <LoadingSpinner size="sm" /> : <Send className="h-3.5 w-3.5" />}
                  Add to History
                </Button>
              </div>
            </form>
          </div>

          {/* 2. Chronological History Timeline Feed */}
          <Card className="shadow-xs border border-border/80">
            <CardHeader className="py-3.5 px-4 border-b border-border/60">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-primary" />
                  <CardTitle className="text-sm font-bold">
                    Complete Lead Engagement & Interaction History ({activities.length})
                  </CardTitle>
                </div>
                <span className="text-[11px] text-muted-foreground font-medium">Newest interactions first</span>
              </div>
              <CardDescription className="text-xs pt-0.5">
                Chronological record of conversations, agent assignments, calls, and status updates
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 sm:p-5">
              {activities.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground space-y-2">
                  <History className="h-8 w-8 mx-auto opacity-30" />
                  <p className="text-xs font-medium">No timeline events recorded yet</p>
                  <p className="text-[11px]">Log a discussion remark above to record the first conversation.</p>
                </div>
              ) : (
                <div className="relative pl-6 sm:pl-7 border-l-2 border-indigo-200 dark:border-indigo-950 space-y-4 my-1">
                  {activities.map((act, index) => {
                    const badge = getTimelineBadge(act);
                    const agentName = act.performed_by_name || act.user_name || 'System Executive';
                    const initials = getInitials(agentName);

                    return (
                      <div key={act.id || index} className="relative group">
                        {/* Timeline node dot positioned on the vertical track */}
                        <div
                          className={`absolute -left-[31px] sm:-left-[35px] top-2.5 w-3.5 h-3.5 rounded-full ${badge.ringColor} ring-4 ring-background shadow-xs`}
                        />

                        {/* Milestone Card */}
                        <div className="p-4 rounded-xl border border-border/80 bg-card hover:border-primary/40 hover:shadow-xs transition-all space-y-2.5">
                          {/* Card Header: Agent Identity, Event Badge, Timestamp */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-2">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              {/* Agent Avatar Bubble */}
                              <div className="h-7 w-7 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center text-[10px] font-bold shrink-0">
                                {initials}
                              </div>

                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-foreground">
                                  {agentName}
                                </span>

                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.badgeClass}`}
                                >
                                  {badge.icon}
                                  {badge.label}
                                </span>
                              </div>
                            </div>

                            {/* Exact Timestamp in IST */}
                            <div className="flex items-center gap-1 text-[11px] text-muted-foreground font-mono shrink-0 pl-9 sm:pl-0">
                              <Clock className="h-3 w-3 text-muted-foreground/70" />
                              <span>{formatDate(act.created_at)}</span>
                            </div>
                          </div>

                          {/* Card Body: Discussion Notes / Remarks Text */}
                          <div className="bg-slate-50/80 dark:bg-slate-900/60 p-3 rounded-lg border border-slate-200/70 dark:border-slate-800 text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">
                            {act.description || act.note || act.details || 'No additional remarks logged for this activity.'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Click-to-Call Dialog */}
      <Dialog open={callModalOpen} onOpenChange={setCallModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Phone className="h-5 w-5 text-emerald-600" />
              Call {lead.first_name} {lead.last_name || ''}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-muted/60 p-3 text-xs space-y-1">
              <p className="font-semibold text-foreground">{lead.first_name} {lead.last_name || ''}</p>
              <p className="text-muted-foreground">Destination: {lead.phone}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="callDid" className="text-xs">
                Caller DID Number
              </Label>
              <Input
                id="callDid"
                placeholder="Approved company DID (optional)"
                value={didNumber}
                onChange={(e) => setDidNumber(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCallModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5"
              onClick={handleInitiateCall}
              disabled={isCalling}
            >
              {isCalling ? <LoadingSpinner size="sm" /> : <PhoneCall className="h-3.5 w-3.5" />} Call Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Schedule Follow-up Dialog */}
      <Dialog open={followUpModalOpen} onOpenChange={setFollowUpModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              Schedule Follow-up Task
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleScheduleFollowUp} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="followUpTitle" className="text-xs font-semibold">
                Task Title
              </Label>
              <Input
                id="followUpTitle"
                placeholder="e.g. Discuss revised quote, Product demo"
                value={followUpTitle}
                onChange={(e) => setFollowUpTitle(e.target.value)}
                required
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="followUpDate" className="text-xs font-semibold">
                Date & Time
              </Label>
              <Input
                id="followUpDate"
                type="datetime-local"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                required
                className="h-9 text-xs"
              />
            </div>

            <DialogFooter>
              <Button variant="outline" size="sm" type="button" onClick={() => setFollowUpModalOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={isScheduling}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs"
              >
                {isScheduling ? <LoadingSpinner size="sm" /> : 'Schedule Task'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
