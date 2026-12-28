"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatDate } from '@/lib/utils';
import {
  Clock,
  Send,
  Lock,
  MessageSquare,
  AlertTriangle,
  CheckCircle2,
  Phone,
  Building2,
  Mail,
  ChevronLeft,
  Copy,
  Check,
  Flame,
  History,
  Tag,
  ShieldCheck,
  Sparkles,
  PlayCircle,
  RotateCcw,
  Archive,
  ExternalLink,
  RefreshCw,
  UserCheck,
  FileText,
  Star,
} from 'lucide-react';
import api from '@/services/api';
import Link from 'next/link';
import { toast } from 'sonner';

const LIFECYCLE_STAGES = [
  { key: 'Open', label: 'Open' },
  { key: 'In Progress', label: 'In Progress' },
  { key: 'Waiting for Customer', label: 'Waiting for Client' },
  { key: 'Resolved', label: 'Resolved' },
  { key: 'Closed', label: 'Closed' },
] as const;

function getInitials(name?: string | null, fallback = 'U'): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDurationHuman(msAbs: number): string {
  const totalMinutes = Math.max(1, Math.floor(msAbs / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function formatRelativeAge(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return 'just now';
  return `${formatDurationHuman(diff)} ago`;
}

function formatFullDateTime(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export default function TicketDetailPage() {
  const params = useParams();
  const router = useRouter();
  const ticketId = params.id as string;

  const [ticket, setTicket] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Support update / remark composer state
  const [newMessage, setNewMessage] = useState('');
  const [isSending, setIsSending] = useState(false);

  // Quick update flags
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isUpdatingPriority, setIsUpdatingPriority] = useState(false);
  const [isUpdatingCategory, setIsUpdatingCategory] = useState(false);
  const [isUpdatingAssignee, setIsUpdatingAssignee] = useState(false);
  const [isSendingFeedbackEmail, setIsSendingFeedbackEmail] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const fetchTicketDetails = useCallback(async (opts?: { silent?: boolean }) => {
    if (opts?.silent) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const res = await api.get(`/tickets/${ticketId}`);
      if (res.data?.success && res.data?.data) {
        const data = res.data.data;
        setTicket(data);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setActivities(Array.isArray(data.activities) ? data.activities : []);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to load ticket details';
      toast.error(msg);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [ticketId]);

  useEffect(() => {
    if (!ticketId) return;
    fetchTicketDetails();
    Promise.all([
      api.get('/users/assignable').catch(() => null),
      api.get('/tickets/categories/all').catch(() => null),
    ]).then(([uRes, cRes]) => {
      if (uRes?.data?.success && Array.isArray(uRes.data.data)) setUsers(uRes.data.data);
      if (cRes?.data?.success && Array.isArray(cRes.data.data)) setCategories(cRes.data.data);
    });
  }, [ticketId, fetchTicketDetails]);

  const submitUpdate = async (alsoResolve = false) => {
    if (!newMessage.trim()) return;
    setIsSending(true);
    try {
      const res = await api.post(`/tickets/${ticketId}/messages`, {
        message: newMessage.trim(),
        isInternal: false,
      });
      if (res.data?.success) {
        if (alsoResolve && !['Resolved', 'Closed'].includes(ticket?.status)) {
          const statusRes = await api.patch(`/tickets/${ticketId}/status`, { status: 'Resolved' });
          const emailInfo = statusRes.data?.data;
          if (emailInfo?.emailSent) {
            toast.success(`Resolved & feedback email sent to ${emailInfo.recipientEmail}`);
          } else {
            toast.success('Update saved & ticket marked Resolved');
          }
        } else {
          toast.success('Support update saved');
        }
        setNewMessage('');
        fetchTicketDetails({ silent: true });
      }
    } catch {
      toast.error('Failed to save update');
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitUpdate(false);
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!ticket || ticket.status === newStatus) return;
    setIsUpdatingStatus(true);
    try {
      const res = await api.patch(`/tickets/${ticketId}/status`, { status: newStatus });
      if (res.data?.success) {
        const dispatch = res.data?.data;
        if (dispatch?.emailSent && dispatch?.recipientEmail) {
          toast.success(`Status updated to ${newStatus} · Feedback email sent to ${dispatch.recipientEmail}`);
        } else if (['Resolved', 'Closed'].includes(newStatus) && dispatch?.emailError) {
          toast.success(`Status updated to ${newStatus}`);
          toast.info(`Feedback email not sent: ${dispatch.emailError}`);
        } else {
          toast.success(`Status updated to ${newStatus}`);
        }
        fetchTicketDetails({ silent: true });
      }
    } catch {
      toast.error('Failed to update status');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSendFeedbackEmail = async () => {
    if (!ticket) return;
    setIsSendingFeedbackEmail(true);
    try {
      const res = await api.post(`/tickets/${ticketId}/send-feedback-email`);
      if (res.data?.success) {
        toast.success(res.data?.message || 'Feedback email sent to client');
        fetchTicketDetails({ silent: true });
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to send feedback email');
    } finally {
      setIsSendingFeedbackEmail(false);
    }
  };

  const handlePriorityChange = async (newPriority: string) => {
    if (!ticket || ticket.priority === newPriority) return;
    setIsUpdatingPriority(true);
    try {
      const res = await api.patch(`/tickets/${ticketId}/priority`, { priority: newPriority });
      if (res.data?.success) {
        toast.success(`Priority changed to ${newPriority}`);
        fetchTicketDetails({ silent: true });
      }
    } catch {
      toast.error('Failed to update priority');
    } finally {
      setIsUpdatingPriority(false);
    }
  };

  const handleCategoryChange = async (newCategoryId: string) => {
    const val = newCategoryId === 'none' ? null : newCategoryId;
    if (!ticket || (ticket.category_id || null) === val) return;
    setIsUpdatingCategory(true);
    try {
      const res = await api.patch(`/tickets/${ticketId}/category`, { categoryId: val });
      if (res.data?.success) {
        toast.success('Ticket category updated');
        fetchTicketDetails({ silent: true });
      }
    } catch {
      toast.error('Failed to update category');
    } finally {
      setIsUpdatingCategory(false);
    }
  };

  const handleAssigneeChange = async (newAssigneeId: string) => {
    const targetVal = newAssigneeId === 'unassigned' ? '' : newAssigneeId;
    if (!ticket || (ticket.assigned_to || '') === targetVal) return;
    setIsUpdatingAssignee(true);
    try {
      const res = await api.patch(`/tickets/${ticketId}/assign`, { assignedTo: targetVal || null });
      if (res.data?.success) {
        toast.success(targetVal ? 'Ticket reassigned successfully' : 'Moved to Unassigned Queue');
        fetchTicketDetails({ silent: true });
      }
    } catch {
      toast.error('Failed to reassign ticket');
    } finally {
      setIsUpdatingAssignee(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-xs font-medium text-muted-foreground">Loading ticket details...</p>
        </div>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border bg-card p-10 text-center shadow-sm mt-8">
        <AlertTriangle className="mx-auto h-12 w-12 text-amber-500 mb-3" />
        <h2 className="text-xl font-bold mb-2">Ticket Not Found</h2>
        <p className="text-sm text-muted-foreground mb-5">
          This support ticket does not exist or your role does not have access to view it.
        </p>
        <Button onClick={() => router.push('/tickets')}>
          <ChevronLeft className="mr-2 h-4 w-4" /> Back to All Tickets
        </Button>
      </div>
    );
  }

  const nowMs = Date.now();
  const isResolvedOrClosed = ['Resolved', 'Closed'].includes(ticket.status);

  // First Response SLA calculation
  const frDueMs = ticket.first_response_due_at ? new Date(ticket.first_response_due_at).getTime() : null;
  const frRespondedMs = ticket.first_responded_at ? new Date(ticket.first_responded_at).getTime() : null;
  const frBreached = !frRespondedMs && frDueMs !== null && frDueMs < nowMs;
  const frStatus = frRespondedMs
    ? { label: 'Met', tone: 'emerald', detail: `Responded ${formatFullDateTime(ticket.first_responded_at)}` }
    : frDueMs === null
    ? { label: 'No Policy', tone: 'slate', detail: 'No First Response target set' }
    : frBreached
    ? { label: `Breached (${formatDurationHuman(nowMs - frDueMs)} late)`, tone: 'rose', detail: `Due ${formatFullDateTime(ticket.first_response_due_at)}` }
    : { label: `${formatDurationHuman(frDueMs - nowMs)} left`, tone: 'sky', detail: `Due ${formatFullDateTime(ticket.first_response_due_at)}` };

  // Resolution SLA calculation
  const resDueMs = ticket.resolution_due_at ? new Date(ticket.resolution_due_at).getTime() : null;
  const resDoneMs = ticket.resolved_at
    ? new Date(ticket.resolved_at).getTime()
    : ticket.closed_at
    ? new Date(ticket.closed_at).getTime()
    : null;
  const isOverdue = !isResolvedOrClosed && resDueMs !== null && resDueMs < nowMs;
  const resStatus = isResolvedOrClosed
    ? {
        label: ticket.status,
        tone: 'emerald',
        detail: resDoneMs ? `${ticket.status} on ${formatFullDateTime(ticket.resolved_at || ticket.closed_at)}` : `Marked as ${ticket.status}`,
      }
    : resDueMs === null
    ? { label: 'Standard SLA', tone: 'slate', detail: 'No hard deadline set' }
    : isOverdue
    ? {
        label: `Overdue by ${formatDurationHuman(nowMs - resDueMs)}`,
        tone: 'rose',
        detail: `Target was ${formatFullDateTime(ticket.resolution_due_at)}`,
      }
    : {
        label: `${formatDurationHuman(resDueMs - nowMs)} left`,
        tone: 'emerald',
        detail: `Due ${formatFullDateTime(ticket.resolution_due_at)}`,
      };

  const currentStageIndex = LIFECYCLE_STAGES.findIndex((s) => s.key === ticket.status);
  const clientName = ticket.customer_name && ticket.customer_name.trim() ? ticket.customer_name.trim() : 'Client Contact';
  const contact360Href =
    ticket.customer_id || ticket.lead_id
      ? `/contact-360?id=${ticket.customer_id || ticket.lead_id}${
          ticket.customer_phone ? `&phone=${encodeURIComponent(ticket.customer_phone)}` : ''
        }`
      : ticket.customer_phone
      ? `/contact-360?phone=${encodeURIComponent(ticket.customer_phone)}`
      : null;

  const toneBadgeClass: Record<string, string> = {
    emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    rose: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    sky: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };

  return (
    <div className="space-y-5 pb-6">
      {/* Top Page Heading: Ticket Title, Actions, Client & Contact Details, and Workflow Progress */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-950 p-5 shadow-xs space-y-4">
        {/* Top Row: Ticket Title + Action Buttons */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push('/tickets')}
                className="h-7 px-2.5 text-xs gap-1"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> All Tickets
              </Button>

              <button
                type="button"
                onClick={() => copyText('ticket_number', ticket.ticket_number, 'Ticket Number')}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 text-primary px-2.5 py-1 font-mono font-bold hover:bg-primary/15 transition-colors"
                title="Click to copy ticket number"
              >
                <span>{ticket.ticket_number}</span>
                {copiedKey === 'ticket_number' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3 opacity-70" />}
              </button>

              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-900 px-2.5 py-1 text-slate-700 dark:text-slate-300 font-medium">
                <Tag className="h-3 w-3 text-indigo-500" />
                {ticket.category_name || 'General Support'}
              </span>

              <span className="text-muted-foreground">
                Created {formatRelativeAge(ticket.created_at)}
                {ticket.created_by_name && ticket.created_by_name.trim() ? ` by ${ticket.created_by_name}` : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground leading-snug">
                {ticket.title}
              </h1>
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
              {isOverdue && (
                <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 gap-1 font-semibold">
                  <AlertTriangle className="h-3 w-3" /> {resStatus.label}
                </Badge>
              )}
            </div>
          </div>

          {/* Primary Quick Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchTicketDetails({ silent: true })}
              disabled={isRefreshing}
              className="h-9 text-xs gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} /> Refresh
            </Button>

            {ticket.status === 'Open' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleStatusChange('In Progress')}
                disabled={isUpdatingStatus}
                className="h-9 text-xs gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300"
              >
                <PlayCircle className="h-3.5 w-3.5" /> Start Working
              </Button>
            )}

            {!isResolvedOrClosed && ticket.priority !== 'Critical' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handlePriorityChange('Critical')}
                disabled={isUpdatingPriority}
                className="h-9 text-xs gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
              >
                <Flame className="h-3.5 w-3.5" /> Escalate
              </Button>
            )}

            {!isResolvedOrClosed ? (
              <Button
                size="sm"
                onClick={() => handleStatusChange('Resolved')}
                disabled={isUpdatingStatus}
                className="h-9 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Mark Resolved
              </Button>
            ) : (
              <>
                {ticket.status === 'Resolved' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleStatusChange('Closed')}
                    disabled={isUpdatingStatus}
                    className="h-9 text-xs gap-1.5"
                  >
                    <Archive className="h-3.5 w-3.5" /> Close Ticket
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleStatusChange('In Progress')}
                  disabled={isUpdatingStatus}
                  className="h-9 text-xs gap-1.5 border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reopen
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Client & Contact Details Bar Inside Heading */}
        <div className="rounded-xl border border-indigo-100 dark:border-indigo-900/50 bg-gradient-to-r from-indigo-50/70 via-slate-50/60 to-cyan-50/50 dark:from-indigo-950/30 dark:via-slate-900/40 dark:to-cyan-950/20 px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white text-xs font-bold shadow-2xs">
                {getInitials(clientName, 'CL')}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Client
                  </span>
                  {ticket.customer_company && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      • <Building2 className="h-3 w-3" /> {ticket.customer_company}
                    </span>
                  )}
                </div>
                <p className="font-bold text-sm text-foreground truncate">{clientName}</p>
              </div>
            </div>

            <div className="h-6 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />

            {/* Phone */}
            <div className="flex items-center gap-1.5 text-xs">
              <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              {ticket.customer_phone ? (
                <>
                  <a href={`tel:${ticket.customer_phone}`} className="font-mono font-semibold text-foreground hover:text-primary">
                    {ticket.customer_phone}
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText('cust_phone', ticket.customer_phone, 'Phone number')}
                    className="p-0.5 text-muted-foreground hover:text-foreground"
                    title="Copy phone"
                  >
                    {copiedKey === 'cust_phone' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </>
              ) : (
                <span className="text-muted-foreground">No phone</span>
              )}
            </div>

            <div className="h-6 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />

            {/* Email */}
            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <Mail className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              {ticket.customer_email ? (
                <>
                  <a href={`mailto:${ticket.customer_email}`} className="font-medium text-foreground hover:text-primary truncate max-w-[220px]">
                    {ticket.customer_email}
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText('cust_email', ticket.customer_email, 'Email')}
                    className="p-0.5 text-muted-foreground hover:text-foreground shrink-0"
                    title="Copy email"
                  >
                    {copiedKey === 'cust_email' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </>
              ) : (
                <span className="text-muted-foreground">No email</span>
              )}
            </div>
          </div>

          {contact360Href && (
            <Link href={contact360Href} className="shrink-0">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5 font-semibold bg-white dark:bg-slate-900 border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300"
              >
                <Sparkles className="h-3.5 w-3.5" /> Client 360° <ExternalLink className="h-3 w-3" />
              </Button>
            </Link>
          )}
        </div>

        {/* Visual Ticket Progress Bar */}
        <div className="pt-1">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {LIFECYCLE_STAGES.map((stage, idx) => {
              const isCurrent = stage.key === ticket.status;
              const isDone = currentStageIndex > idx;
              return (
                <button
                  key={stage.key}
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange(stage.key)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-all ${
                    isCurrent
                      ? 'border-indigo-500 bg-indigo-50/90 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200 font-bold shadow-2xs'
                      : isDone
                      ? 'border-emerald-200/80 bg-emerald-50/60 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-300 font-medium hover:bg-emerald-100/60'
                      : 'border-slate-200/70 bg-slate-50/60 text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      isCurrent
                        ? 'bg-indigo-600 text-white'
                        : isDone
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {isDone ? <Check className="h-3 w-3" /> : idx + 1}
                  </span>
                  <span className="truncate">{stage.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* SLA Timers Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          className={`rounded-xl border p-4 shadow-2xs flex items-center justify-between gap-3 ${
            frBreached
              ? 'bg-rose-50/60 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900'
              : 'bg-card border-border'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Clock className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  First Response SLA
                </p>
                {ticket.sla_first_response_hours != null && (
                  <span className="text-[10px] font-mono text-muted-foreground">
                    (Target {ticket.sla_first_response_hours}h)
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-foreground mt-0.5 truncate">{frStatus.detail}</p>
            </div>
          </div>
          <Badge variant="outline" className={`shrink-0 font-semibold ${toneBadgeClass[frStatus.tone]}`}>
            {frStatus.label}
          </Badge>
        </div>

        <div
          className={`rounded-xl border p-4 shadow-2xs flex items-center justify-between gap-3 ${
            isOverdue
              ? 'bg-rose-50/60 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900'
              : 'bg-card border-border'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Resolution SLA
                </p>
                {ticket.sla_resolution_hours != null && (
                  <span className="text-[10px] font-mono text-muted-foreground">
                    (Target {ticket.sla_resolution_hours}h)
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-foreground mt-0.5 truncate">{resStatus.detail}</p>
            </div>
          </div>
          <Badge variant="outline" className={`shrink-0 font-semibold ${toneBadgeClass[resStatus.tone]}`}>
            {resStatus.label}
          </Badge>
        </div>
      </div>

      {/* Main 12-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Main Column (8 cols) */}
        <div className="lg:col-span-8 space-y-5">
          {/* Reported Issue / Description Card */}
          <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
            <CardHeader className="pb-3 border-b bg-slate-50/70 dark:bg-slate-900/40 flex flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-bold text-xs">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold">Issue Description</CardTitle>
                  <p className="text-[11px] text-muted-foreground">
                    Logged on {formatFullDateTime(ticket.created_at)}
                    {ticket.created_by_name && ticket.created_by_name.trim() ? ` by ${ticket.created_by_name}` : ''}
                  </p>
                </div>
              </div>
              {ticket.category_name && (
                <Badge variant="secondary" className="text-[11px] font-medium">
                  {ticket.category_name}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="p-5">
              <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
                {ticket.description && ticket.description.trim()
                  ? ticket.description
                  : 'No additional description was provided when this ticket was created.'}
              </div>
            </CardContent>
          </Card>

          {/* Simple, Crystal-Clear Ticket Remarks & Updates Section */}
          <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
            <CardHeader className="pb-3 border-b bg-slate-50/70 dark:bg-slate-900/40 flex flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-primary" />
                <div>
                  <CardTitle className="text-sm font-bold">
                    Ticket Remarks &amp; Agent Updates ({messages.length})
                  </CardTitle>
                  <p className="text-[11px] text-muted-foreground">
                    Track troubleshooting progress, call notes, and resolution remarks for this ticket
                  </p>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-5 space-y-5">
              {/* Saved Remarks List */}
              {messages.length === 0 ? (
                <div className="rounded-xl border border-dashed py-8 text-center space-y-1.5">
                  <MessageSquare className="mx-auto h-7 w-7 text-muted-foreground/40" />
                  <p className="text-sm font-medium text-foreground">No updates added yet</p>
                  <p className="text-xs text-muted-foreground">
                    Add a remark below after speaking with the client or working on the issue.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {messages.map((msg) => {
                    const senderName =
                      msg.sent_by_name && msg.sent_by_name.trim() ? msg.sent_by_name.trim() : 'Support Agent';
                    const isPrivateNote = Boolean(msg.is_internal);
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-4 ${
                          isPrivateNote
                            ? 'bg-amber-50/60 border-amber-200/90 dark:bg-amber-950/20 dark:border-amber-900/60'
                            : 'bg-slate-50/70 border-slate-200/80 dark:bg-slate-900/40 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-border/60">
                          <div className="flex items-center gap-2">
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 text-[11px] font-bold">
                              {getInitials(senderName, 'SA')}
                            </div>
                            <span className="text-xs font-bold text-foreground">{senderName}</span>
                            {msg.sent_by_role && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">
                                {msg.sent_by_role}
                              </Badge>
                            )}
                            {isPrivateNote && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-semibold">
                                <Lock className="h-2.5 w-2.5" /> Team Note
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {formatFullDateTime(msg.created_at)}
                          </span>
                        </div>
                        <p className="text-sm whitespace-pre-wrap text-foreground/95 leading-relaxed">
                          {msg.message}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Simple Add Update Box */}
              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800">
                <form onSubmit={handleSaveUpdate} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-foreground">Add Remark / Work Update</label>
                    <span className="text-[11px] text-muted-foreground hidden sm:inline">Ctrl + Enter to save</span>
                  </div>

                  <Textarea
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        e.preventDefault();
                        submitUpdate(false);
                      }
                    }}
                    placeholder="Write what action you took, call summary with client, or resolution remark..."
                    rows={3}
                    className="text-sm"
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {!isResolvedOrClosed && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isSending || !newMessage.trim()}
                        onClick={() => submitUpdate(true)}
                        className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Save &amp; Mark Resolved
                      </Button>
                    )}
                    <Button type="submit" size="sm" disabled={isSending || !newMessage.trim()} className="h-8 text-xs gap-1.5">
                      <Send className="h-3.5 w-3.5" />
                      {isSending ? 'Saving...' : 'Save Update'}
                    </Button>
                  </div>
                </form>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Inspector Sidebar (4 cols, sticky) */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-4">
          {/* Client Feedback & Agent Rating Card */}
          {(ticket.csat_score || isResolvedOrClosed) && (
            <Card className="border-amber-200/80 dark:border-amber-900/60 shadow-xs overflow-hidden">
              <CardHeader className="pb-2.5 border-b bg-gradient-to-r from-amber-50/80 to-orange-50/40 dark:from-amber-950/30 dark:to-orange-950/20">
                <CardTitle className="text-sm font-bold flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Star className="h-4 w-4 text-amber-500 fill-amber-400" />
                    Client Feedback &amp; Agent Rating
                  </span>
                  {ticket.csat_score && (
                    <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 font-bold">
                      {ticket.csat_score} / 5
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-3 text-xs">
                {ticket.csat_score ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`h-5 w-5 ${
                              star <= Number(ticket.csat_score)
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-300 dark:text-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="font-semibold text-foreground">
                        {['', 'Poor', 'Fair', 'Good', 'Very Good', 'Excellent'][Number(ticket.csat_score)] || ''}
                      </span>
                    </div>

                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900/50 px-3 py-2 space-y-1">
                      <p className="text-[11px] text-muted-foreground">
                        Agent Rated:{' '}
                        <strong className="text-foreground">
                          {ticket.resolved_by_name || ticket.assigned_to_name || 'Support Agent'}
                        </strong>
                      </p>
                      {ticket.csat_submitted_at && (
                        <p className="text-[11px] text-muted-foreground">
                          Submitted: {formatFullDateTime(ticket.csat_submitted_at)}
                        </p>
                      )}
                    </div>

                    {ticket.csat_feedback && (
                      <blockquote className="rounded-lg border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 px-3 py-2 italic text-foreground">
                        &ldquo;{ticket.csat_feedback}&rdquo;
                      </blockquote>
                    )}
                  </>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-muted-foreground leading-relaxed">
                      {ticket.feedback_email_sent_at
                        ? `5-star feedback email sent on ${formatFullDateTime(ticket.feedback_email_sent_at)}. Waiting for client response.`
                        : ticket.customer_email
                        ? 'Client has not been emailed a feedback link yet.'
                        : 'Client email is missing on this ticket — add an email on client profile to send feedback request.'}
                    </p>
                    {ticket.customer_email && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSendingFeedbackEmail}
                        onClick={handleSendFeedbackEmail}
                        className="w-full h-8 text-xs gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        {isSendingFeedbackEmail
                          ? 'Sending Email...'
                          : ticket.feedback_email_sent_at
                          ? 'Resend 5-Star Feedback Email'
                          : 'Send 5-Star Feedback Email'}
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Editable Ticket Properties Card */}
          <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
            <CardHeader className="pb-3 border-b bg-slate-50/70 dark:bg-slate-900/40">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-primary" />
                Ticket Controls &amp; Assignment
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3.5 text-sm">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground block mb-1">
                  Status
                </label>
                <Select value={ticket.status} onValueChange={handleStatusChange} disabled={isUpdatingStatus}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Open">Open</SelectItem>
                    <SelectItem value="In Progress">In Progress</SelectItem>
                    <SelectItem value="Waiting for Customer">Waiting for Customer</SelectItem>
                    <SelectItem value="Resolved">Resolved</SelectItem>
                    <SelectItem value="Closed">Closed</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground block mb-1">
                  Priority &amp; SLA Tier
                </label>
                <Select value={ticket.priority} onValueChange={handlePriorityChange} disabled={isUpdatingPriority}>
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

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground block mb-1">
                  Category
                </label>
                <Select
                  value={ticket.category_id || 'none'}
                  onValueChange={handleCategoryChange}
                  disabled={isUpdatingCategory}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">General Support</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground block mb-1">
                  Assigned Support Agent
                </label>
                <Select
                  value={ticket.assigned_to || 'unassigned'}
                  onValueChange={handleAssigneeChange}
                  disabled={isUpdatingAssignee}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Agent" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned Queue</SelectItem>
                    {users.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.first_name} {u.last_name} ({u.team_name || u.role_name})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {ticket.assigned_to_name && ticket.assigned_to_name.trim() && (
                  <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-900/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                    <span>Team: <strong className="text-foreground">{ticket.assigned_to_team_name || 'Support'}</strong></span>
                    {ticket.assigned_to_phone && <span className="font-mono">{ticket.assigned_to_phone}</span>}
                  </div>
                )}
              </div>

              {/* Clean Metadata Summary */}
              <div className="pt-3 border-t space-y-2 text-xs">
                <div className="flex justify-between items-center py-0.5">
                  <span className="text-muted-foreground">Created On</span>
                  <span className="font-medium text-foreground">{formatFullDateTime(ticket.created_at)}</span>
                </div>
                <div className="flex justify-between items-center py-0.5">
                  <span className="text-muted-foreground">Last Updated</span>
                  <span className="font-medium text-foreground">{formatFullDateTime(ticket.updated_at || ticket.created_at)}</span>
                </div>
                {ticket.sla_working_hours_only !== undefined && ticket.sla_working_hours_only !== null && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-muted-foreground">SLA Schedule</span>
                    <span className="font-medium text-foreground">
                      {ticket.sla_working_hours_only ? 'Working Hours' : '24x7 Calendar'}
                    </span>
                  </div>
                )}
                {Number(ticket.reopen_count) > 0 && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-muted-foreground">Reopened</span>
                    <Badge variant="outline" className="text-[10px] font-semibold">
                      {ticket.reopen_count}x
                    </Badge>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Compact Ticket Change History */}
          <Card className="border-slate-200/90 dark:border-slate-800 shadow-xs">
            <CardHeader className="pb-2.5 border-b bg-slate-50/70 dark:bg-slate-900/40">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <History className="h-4 w-4 text-muted-foreground" />
                Ticket Change History ({activities.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 max-h-80 overflow-y-auto">
              {activities.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">No changes logged yet.</p>
              ) : (
                <div className="relative pl-4 space-y-3 before:absolute before:left-1.5 before:top-1.5 before:bottom-1.5 before:w-px before:bg-slate-200 dark:before:bg-slate-800">
                  {activities.map((act) => (
                    <div key={act.id} className="relative text-xs space-y-0.5">
                      <span className="absolute -left-[13px] top-1.5 h-2 w-2 rounded-full bg-indigo-500" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground truncate">
                          {act.performed_by_name && act.performed_by_name.trim() ? act.performed_by_name : 'System'}
                        </span>
                        <span className="text-[10px] text-muted-foreground shrink-0">{formatDate(act.created_at)}</span>
                      </div>
                      <p className="text-muted-foreground leading-snug">{act.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
