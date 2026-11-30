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
  Plus,
  Clock,
  History,
  Send,
  ArrowLeft,
  FileText,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  Edit3,
  Check,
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

  // Background Notes Editing
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [notesText, setNotesText] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);

  // Inline Timeline Remark / Note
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
        setNotesText(leadData.notes || leadData.description || '');

        let actList: any[] = leadData.activities || [];

        // Prepend initial background note entry if lead has notes or description
        const initialNotes = leadData.notes || leadData.description;
        if (initialNotes && initialNotes.trim()) {
          const hasBgAlready = actList.some(
            (a: any) => a.activity_type === 'BACKGROUND_NOTE' || (a.description && a.description === initialNotes)
          );
          if (!hasBgAlready) {
            actList.unshift({
              id: 'background-initial',
              activity_type: 'BACKGROUND_NOTE',
              description: initialNotes,
              performed_by_name: leadData.created_by_name || 'Account Origin',
              created_at: leadData.created_at || new Date().toISOString(),
              isBackground: true,
            });
          }
        }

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

  // Save Background Notes
  const handleSaveBackgroundNotes = async () => {
    setIsSavingNotes(true);
    try {
      const res = await api.put(`/leads/${id}`, { notes: notesText });
      if (res.data?.success) {
        toast.success('Background notes updated successfully');
        setIsEditingNotes(false);
        fetchLeadData();
      }
    } catch {
      toast.error('Failed to update background notes');
    } finally {
      setIsSavingNotes(false);
    }
  };

  // Post inline remark / note directly to timeline
  const handlePostTimelineNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTimelineNote.trim()) return;

    setIsPostingNote(true);
    try {
      const res = await api.patch(`/leads/${id}/remarks`, {
        notes: newTimelineNote.trim(),
      });
      if (res.data?.success) {
        toast.success('Remark added to timeline');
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

  // Badge and icon mapper for timeline events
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
              className="bg-emerald-600 hover:bg-emerald-700 h-9 gap-1.5 text-xs font-semibold"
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
          <Card className="shadow-sm border border-border/80">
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

        {/* Right Columns (2 spans): Unified Activity Timeline & Notes Feed */}
        <div className="lg:col-span-2 space-y-4">
          {/* 1. Background Notes & Account Context Card (Top Banner) */}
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
                {isEditingNotes ? 'Cancel' : 'Edit Background'}
              </Button>
            </div>

            {isEditingNotes ? (
              <div className="space-y-2 pt-1">
                <Textarea
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  placeholder="Enter customer requirement, company background, or permanent instructions..."
                  className="min-h-[80px] text-xs bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-800"
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsEditingNotes(false)}
                    className="h-7 text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveBackgroundNotes}
                    disabled={isSavingNotes}
                    className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1"
                  >
                    {isSavingNotes ? <LoadingSpinner size="sm" /> : <Check className="h-3 w-3" />} Save Notes
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-950/90 dark:text-amber-200/90 leading-relaxed whitespace-pre-wrap">
                {notesText && notesText.trim()
                  ? notesText
                  : 'No background description provided yet. Click "Edit Background" to record account details or instructions.'}
              </p>
            )}
          </div>

          {/* 2. Quick Inline Remark / Note Poster */}
          <Card className="shadow-xs border border-border/80">
            <CardHeader className="py-3 px-4 border-b border-border/60">
              <CardTitle className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                <MessageSquare className="h-3.5 w-3.5 text-indigo-600" />
                Log Interaction & Discussion Remark
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form onSubmit={handlePostTimelineNote} className="flex items-center gap-2">
                <Input
                  placeholder="Record summary of call, customer requirement, meeting notes, or next action..."
                  value={newTimelineNote}
                  onChange={(e) => setNewTimelineNote(e.target.value)}
                  className="h-9 text-xs bg-background flex-1"
                />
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
            </CardContent>
          </Card>

          {/* 3. Chronological Unified Timeline Stream */}
          <Card className="shadow-xs border border-border/80">
            <CardHeader className="py-3.5 px-4 border-b border-border/60">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-primary" />
                  <CardTitle className="text-sm font-bold">
                    Chronological Timeline & Discussion Feed ({activities.length})
                  </CardTitle>
                </div>
                <span className="text-[11px] text-muted-foreground font-medium">Newest events first</span>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              {activities.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground space-y-2">
                  <History className="h-8 w-8 mx-auto opacity-30" />
                  <p className="text-xs font-medium">No timeline events recorded yet</p>
                  <p className="text-[11px]">Post a remark above or update stage to create the first record.</p>
                </div>
              ) : (
                <div className="relative pl-6 border-l-2 border-border/80 space-y-3.5 my-1">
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
                                {act.performed_by_name || act.user_name || 'System Executive'}
                              </span>
                            </div>

                            <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                              {formatDate(act.created_at)}
                            </span>
                          </div>

                          {/* Card Body: Description / Remark text */}
                          <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap bg-muted/20 p-2.5 rounded-lg border border-border/40">
                            {act.description || act.note || act.details || act.activity_type}
                          </p>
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
              Call {lead.first_name} {lead.last_name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-muted/60 p-3 text-xs space-y-1">
              <p className="font-semibold text-foreground">{lead.first_name} {lead.last_name}</p>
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
