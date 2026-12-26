"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { TablePagination } from '@/components/tables/TablePagination';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { formatDate } from '@/lib/utils';
import {
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Mail,
  Building,
  MapPin,
  Calendar,
  Clock,
  UserCheck,
  Headphones,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Search,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  User,
  Users,
  Copy,
  ExternalLink,
  History,
  FileText,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Filter,
  Eye,
} from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export default function Contact360Page() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const paramId = searchParams.get('id');
  const paramPhone = searchParams.get('phone');

  // Contact 360 Detail state
  const [contactData, setContactData] = useState<any>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isCalling, setIsCalling] = useState(false);

  // Directory listing state
  const [directoryContacts, setDirectoryContacts] = useState<any[]>([]);
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryType, setDirectoryType] = useState<'all' | 'Lead' | 'Customer'>('all');
  const [directoryPage, setDirectoryPage] = useState(1);
  const [directoryLimit, setDirectoryLimit] = useState(10);
  const [directoryTotalPages, setDirectoryTotalPages] = useState(1);
  const [directoryTotal, setDirectoryTotal] = useState(0);

  // Determine whether to show Detail View or Directory View
  const isDetailView = Boolean(paramId || paramPhone);

  // 1. Fetch Directory of all Contacts
  const fetchDirectory = useCallback(async () => {
    setIsLoadingDirectory(true);
    try {
      const params: any = {
        page: directoryPage,
        limit: directoryLimit,
        type: directoryType,
      };
      if (directorySearch.trim()) {
        params.search = directorySearch.trim();
      }

      const res = await api.get('/contact-360/directory', { params });
      if (res.data?.success && res.data.data) {
        setDirectoryContacts(res.data.data.contacts || []);
        if (res.data.data.pagination) {
          setDirectoryTotalPages(res.data.data.pagination.totalPages || 1);
          setDirectoryTotal(res.data.data.pagination.total || 0);
        }
      }
    } catch {
      toast.error('Failed to load contact directory');
    } finally {
      setIsLoadingDirectory(false);
    }
  }, [directoryPage, directoryLimit, directoryType, directorySearch]);

  useEffect(() => {
    if (!isDetailView) {
      fetchDirectory();
    }
  }, [isDetailView, fetchDirectory]);

  // 2. Fetch specific Contact 360 profile
  const fetchContactProfile = useCallback(async (id?: string | null, phone?: string | null) => {
    if (!id && !phone) return;
    setIsLoadingDetail(true);
    try {
      const params: any = {};
      if (id) params.id = id;
      if (phone) params.phone = phone;

      const res = await api.get('/contact-360', { params });
      if (res.data?.success && res.data.data) {
        setContactData(res.data.data);
      } else {
        setContactData(null);
      }
    } catch {
      toast.error('Failed to load contact 360 profile');
      setContactData(null);
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (paramId || paramPhone) {
      fetchContactProfile(paramId, paramPhone);
    } else {
      setContactData(null);
    }
  }, [paramId, paramPhone, fetchContactProfile]);

  // Handle Directory search submit
  const handleDirectorySearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDirectoryPage(1);
    fetchDirectory();
  };

  const handleSelectContact = (item: any) => {
    if (item.id) {
      router.push(`/contact-360?id=${item.id}`);
    } else if (item.phone) {
      router.push(`/contact-360?phone=${encodeURIComponent(item.phone)}`);
    }
  };

  const handleBackToDirectory = () => {
    router.push('/contact-360');
  };

  // Click-to-Call action
  const handleInitiateCall = async () => {
    const phone = contactData?.contact?.phone;
    if (!phone) {
      toast.error('No phone number available for this contact');
      return;
    }

    setIsCalling(true);
    try {
      const res = await api.post('/calls/click-to-call', {
        customerPhone: phone,
        leadId: contactData.contact.id,
      });

      if (res.data?.success) {
        toast.success(`Click-to-Call initiated for ${phone}. Please answer your IVR extension.`);
        setTimeout(() => {
          fetchContactProfile(paramId, paramPhone);
        }, 5000);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate Click-to-Call');
    } finally {
      setIsCalling(false);
    }
  };

  const copyPhone = (phoneText: string) => {
    navigator.clipboard.writeText(phoneText);
    toast.success(`Copied ${phoneText} to clipboard`);
  };

  const formatSeconds = (sec?: number) => {
    if (!sec || sec <= 0) return '0s';
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    if (mins === 0) return `${s}s`;
    return `${mins}m ${s < 10 ? `0${s}` : s}s`;
  };

  const contact = contactData?.contact;
  const metrics = contactData?.metrics || {};
  const firstInteraction = contactData?.firstInteraction;
  const callsTimeline: any[] = contactData?.callsTimeline || [];
  const tickets: any[] = contactData?.tickets || [];
  const followUps: any[] = contactData?.followUps || [];
  const activities: any[] = contactData?.activities || [];

  const [timelineFilter, setTimelineFilter] = useState<'all' | 'calls' | 'tickets' | 'followups' | 'audit'>('all');

  // Unified Omnichannel 360 Master Timeline
  const unifiedTimeline = useMemo(() => {
    const list: any[] = [];

    // 1. Calls
    callsTimeline.forEach((c) => {
      list.push({
        id: `call-${c.id}`,
        type: 'CALL',
        created_at: c.initiated_at,
        actor: c.agent_name || 'Agent (IVR Bridge)',
        title: `${c.direction === 'Inbound' ? 'Inbound Customer Call' : 'Outbound Sales Call'} â€¢ ${formatSeconds(c.duration)}`,
        status: c.status,
        direction: c.direction,
        duration: c.duration,
        notes: c.notes,
        recording_url: c.recording_url,
        caller: c.caller_number,
        destination: c.customer_number,
        raw: c,
      });
    });

    // 2. Support Tickets
    tickets.forEach((t) => {
      list.push({
        id: `ticket-${t.id}`,
        type: 'TICKET',
        created_at: t.created_at,
        actor: t.created_by_name || 'Staff Executive',
        ticketNumber: t.ticket_number || `#TKT-${t.id?.slice(0, 6)}`,
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        category: t.category_name,
        assignedTo: t.assigned_to_name,
        ticketId: t.id,
        raw: t,
      });
    });

    // 3. Follow-ups
    followUps.forEach((f) => {
      list.push({
        id: `followup-${f.id}`,
        type: 'FOLLOWUP',
        created_at: f.created_at || f.scheduled_at,
        scheduled_at: f.scheduled_at,
        actor: f.assigned_to_name || 'Assigned Representative',
        title: f.title || 'Scheduled Follow-up Task',
        notes: f.notes,
        status: f.status,
        followupType: f.type,
        raw: f,
      });
    });

    // 4. Audit & Lead/Ticket activities
    activities.forEach((a) => {
      const isTicketCreation =
        (a.activity_type || '').toUpperCase() === 'CREATED' ||
        (a.activity_type || '').toUpperCase() === 'TICKET_CREATED' ||
        (a.description || '').toLowerCase().startsWith('ticket created:');

      if (!isTicketCreation) {
        list.push({
          id: `act-${a.id}`,
          type: a.ticket_id ? 'TICKET_UPDATE' : 'AUDIT',
          activity_type: a.activity_type,
          created_at: a.created_at,
          actor: a.performed_by_name || 'System Executive',
          title: a.activity_type || 'Account Update',
          description: a.description,
          ticketNumber: a.ticket_number,
          ticketTitle: a.ticket_title,
          raw: a,
        });
      }
    });

    // Sort chronologically (newest interaction first)
    list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return list;
  }, [callsTimeline, tickets, followUps, activities]);

  const filteredUnifiedTimeline = useMemo(() => {
    if (timelineFilter === 'calls') return unifiedTimeline.filter((item) => item.type === 'CALL');
    if (timelineFilter === 'tickets') return unifiedTimeline.filter((item) => item.type === 'TICKET' || item.type === 'TICKET_UPDATE');
    if (timelineFilter === 'followups') return unifiedTimeline.filter((item) => item.type === 'FOLLOWUP');
    if (timelineFilter === 'audit') return unifiedTimeline.filter((item) => item.type === 'AUDIT' || item.type === 'TICKET_UPDATE');
    return unifiedTimeline;
  }, [unifiedTimeline, timelineFilter]);

  return (
    <div className="space-y-6 pb-20 max-w-7xl mx-auto">
      {/* ========================================================================= */}
      {/* VIEW A: DIRECTORY TABLE (Displayed when no specific contact is selected) */}
      {/* ========================================================================= */}
      {!isDetailView ? (
        <div className="space-y-6">
          {/* Directory Header */}
          <PageHeader
            title="Comprehensive Client & User 360° Directory"
            subtitle="Unified 360° customer and lead directory"
            breadcrumbs={[
              { label: 'Dashboard', href: '/dashboard' },
              { label: 'Client 360 Explorer' },
            ]}
            actions={
              <div className="flex items-center gap-2">
                <Link href="/calling/inbound">
                  <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs font-semibold border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <PhoneIncoming className="h-3.5 w-3.5 text-blue-600" /> Call Logs Hub
                  </Button>
                </Link>
                <Link href="/leads">
                  <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs font-semibold border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <UserCheck className="h-3.5 w-3.5 text-indigo-600" /> Leads Hub
                  </Button>
                </Link>
              </div>
            }
          />

          {/* Filter & Search Bar */}
          <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <CardContent className="p-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                {/* Search Form */}
                <form onSubmit={handleDirectorySearchSubmit} className="flex items-center gap-2 flex-1 max-w-lg">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder="Search by client name, phone number, company, or email..."
                      value={directorySearch}
                      onChange={(e) => setDirectorySearch(e.target.value)}
                      className="h-9 pl-9 text-xs bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    className="h-9 px-4 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
                  >
                    Search
                  </Button>
                  {directorySearch && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDirectorySearch('');
                        setDirectoryPage(1);
                      }}
                      className="h-9 text-xs text-slate-500 hover:text-slate-800"
                    >
                      Clear
                    </Button>
                  )}
                </form>

                {/* Contact Type Filter Tabs */}
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Filter Type:</span>
                  <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setDirectoryType('all');
                        setDirectoryPage(1);
                      }}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                        directoryType === 'all'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      All Contacts
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDirectoryType('Lead');
                        setDirectoryPage(1);
                      }}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                        directoryType === 'Lead'
                          ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      Leads Only
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDirectoryType('Customer');
                        setDirectoryPage(1);
                      }}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                        directoryType === 'Customer'
                          ? 'bg-white dark:bg-slate-900 text-emerald-600 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      Customers Only
                    </button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Directory Table */}
          <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-indigo-600" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  CRM Client Directory ({directoryTotal} records)
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                Click any client to view their 360° interaction profile
              </span>
            </div>

            <div className="min-h-[560px] max-h-[calc(100vh-180px)] overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-[0_1px_0_0_hsl(var(--border))]">
                  <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <th className="py-2.5 px-3 whitespace-nowrap">Contact Name</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Type</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Phone Number</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Company</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Email</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Assigned Agent</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Onboarding Date</th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs font-sans">
                  {isLoadingDirectory ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center">
                        <LoadingSpinner size="md" text="Loading client directory..." />
                      </td>
                    </tr>
                  ) : directoryContacts.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-500">
                        <div className="max-w-xs mx-auto space-y-2">
                          <User className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                          <p className="font-semibold text-slate-700 dark:text-slate-300">No contacts found</p>
                          <p className="text-xs text-slate-400">Try adjusting your search criteria or filter type.</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    directoryContacts.map((c) => {
                      const isCustomer = c.contact_type === 'Customer';
                      return (
                        <tr
                          key={c.id}
                          onClick={() => handleSelectContact(c)}
                          className="odd:bg-white even:bg-slate-50/90 dark:odd:bg-slate-950 dark:even:bg-slate-900/40 hover:bg-indigo-50/40 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                  isCustomer
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                                    : 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800'
                                }`}
                              >
                                {c.first_name?.[0] || 'C'}
                              </div>
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {c.first_name} {c.last_name || ''}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isCustomer
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800'
                                  : 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-400 dark:border-indigo-800'
                              }`}
                            >
                              {c.contact_type}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5 font-mono text-slate-700 dark:text-slate-300 font-medium">
                              <span>{c.phone || '-'}</span>
                              {c.phone && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    copyPhone(c.phone);
                                  }}
                                  className="text-slate-400 hover:text-slate-700 transition-colors p-0.5"
                                  title="Copy Phone"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                            {c.company ? (
                              <div className="truncate max-w-[150px]" title={c.company}>
                                {c.company}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">-</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                            {c.email ? (
                              <div className="flex items-center gap-1">
                                <span className="truncate max-w-[130px] inline-block" title={c.email}>
                                  {c.email}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    copyPhone(c.email);
                                  }}
                                  className="text-slate-400 hover:text-slate-700 transition-colors p-0.5 shrink-0"
                                  title="Copy Email"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">-</span>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <StatusBadge status={c.status || 'Active'} />
                          </td>

                          <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                            {c.assigned_to_name ? (
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {c.assigned_to_name}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Unassigned</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                            {formatDate(c.created_at)}
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => handleSelectContact(c)}
                              title="Explore 360°"
                              className="h-7 w-7 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Unified Numbered Pagination Controls */}
            <TablePagination
              page={directoryPage}
              limit={directoryLimit}
              total={directoryTotal}
              totalPages={directoryTotalPages}
              itemCount={directoryContacts.length}
              isLoading={isLoadingDirectory}
              onPageChange={(p) => setDirectoryPage(p)}
              onLimitChange={(newLimit) => {
                setDirectoryLimit(newLimit);
                setDirectoryPage(1);
              }}
            />
          </Card>
        </div>
      ) : (
        /* ========================================================================= */
        /* VIEW B: COMPREHENSIVE 360° DETAIL PROFILE (Clean, minimal, no heavy backgrounds) */
        /* ========================================================================= */
        <div className="space-y-5">
          {/* 1. Clean Top Bar (No large PageHeader, no switch search bar) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                variant="outline"
                onClick={handleBackToDirectory}
                className="h-8 px-2.5 text-xs font-semibold gap-1.5 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:text-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Directory
              </Button>

              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Link href="/dashboard" className="hover:text-slate-800 dark:hover:text-slate-200">Dashboard</Link>
                <span>/</span>
                <button type="button" onClick={handleBackToDirectory} className="hover:text-slate-800 dark:hover:text-slate-200">
                  Client Directory
                </button>
                <span>/</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {contact ? `${contact.first_name} ${contact.last_name || ''}`.trim() : 'Client Profile'}
                </span>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2">
              <Button
                onClick={handleInitiateCall}
                disabled={isCalling}
                className="h-8 px-3.5 font-bold text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs"
              >
                <PhoneOutgoing className="h-3.5 w-3.5" />
                {isCalling ? 'Connecting Bridge...' : 'Call Customer Now'}
              </Button>

              {contact?.id && (
                <Link href={`/tickets/create?leadId=${contact.id}`}>
                  <Button variant="outline" size="sm" className="h-8 px-3 text-xs font-semibold gap-1.5 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <Headphones className="h-3.5 w-3.5 text-indigo-600" /> Create Ticket
                  </Button>
                </Link>
              )}
            </div>
          </div>

          {/* Loading state */}
          {isLoadingDetail ? (
            <div className="py-24 text-center">
              <LoadingSpinner size="lg" text="Loading client profile..." />
            </div>
          ) : !contact ? (
            <Card className="border border-slate-200 dark:border-slate-800 text-center py-12 bg-white dark:bg-slate-900">
              <CardContent className="space-y-3">
                <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                  <User className="h-6 w-6" />
                </div>
                <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">Contact Not Found</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  The requested contact profile could not be found or has been removed.
                </p>
                <Button size="sm" onClick={handleBackToDirectory} className="mt-2 text-xs">
                  Return to Client Directory
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* 2. Client Profile Card (Minimal Backgrounds, Crisp Typography) */}
              <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                <CardContent className="p-5">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
                    {/* Identity & Details */}
                    <div className="flex items-start gap-3.5">
                      <div
                        className={`w-12 h-12 rounded-full flex items-center justify-center font-bold text-lg shrink-0 border ${
                          contact.contact_type === 'Customer'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800'
                        }`}
                      >
                        {contact.first_name?.[0] || 'C'}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                            {contact.first_name} {contact.last_name || ''}
                          </h2>
                          <StatusBadge status={contact.status || 'Active'} />
                          {contact.priority && <PriorityBadge priority={contact.priority} />}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${
                              contact.contact_type === 'Customer'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800'
                                : 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-400 dark:border-indigo-800'
                            }`}
                          >
                            {contact.contact_type || 'Lead'}
                          </span>
                        </div>

                        {/* Clean Contact Info (No background boxes) */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 pt-0.5">
                          <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            <Phone className="h-3.5 w-3.5 text-emerald-600" />
                            <span>{contact.phone}</span>
                            <button
                              type="button"
                              onClick={() => copyPhone(contact.phone)}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5"
                              title="Copy Phone"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>

                          {contact.company && (
                            <span className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                              <Building className="h-3.5 w-3.5 text-slate-400" /> {contact.company}
                            </span>
                          )}

                          {contact.email && (
                            <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                              <Mail className="h-3.5 w-3.5 text-slate-400" /> {contact.email}
                            </span>
                          )}

                          {(contact.city || contact.state) && (
                            <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                              <MapPin className="h-3.5 w-3.5 text-slate-400" />
                              {contact.city}{contact.city && contact.state ? ', ' : ''}{contact.state}
                            </span>
                          )}
                        </div>

                        {/* Clean Metadata Line (Plain text with bullets, no background boxes) */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1.5 border-t border-slate-100 dark:border-slate-800 mt-2">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5 text-slate-400" />
                            Onboarded: <strong className="text-slate-800 dark:text-slate-200 font-medium">{formatDate(contact.created_at)}</strong>
                          </span>

                          {contact.source_name && (
                            <>
                              <span>â€¢</span>
                              <span>
                                Source: <strong className="text-slate-800 dark:text-slate-200 font-medium">{contact.source_name}</strong>
                              </span>
                            </>
                          )}

                          {contact.assigned_to_name && (
                            <>
                              <span>â€¢</span>
                              <span className="flex items-center gap-1">
                                <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                                Assigned: <strong className="text-indigo-600 dark:text-indigo-400 font-medium">{contact.assigned_to_name}</strong>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* 3. KPI Metric Cards (Crisp White/Dark Backgrounds, Clean Hairline Borders) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                  <CardContent className="p-4 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Total Calls Logged
                    </span>
                    <div className="flex items-baseline justify-between">
                      <h4 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{metrics.totalCalls ?? 0}</h4>
                      <span className="text-xs font-mono font-semibold text-emerald-600">
                        {formatSeconds(metrics.totalDurationSeconds)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {metrics.inboundCalls ?? 0} Inbound â€¢ {metrics.outboundCalls ?? 0} Outbound â€¢ {metrics.missedCalls ?? 0} Missed
                    </p>
                  </CardContent>
                </Card>

                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                  <CardContent className="p-4 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Initial Point of Contact
                    </span>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate" title={firstInteraction?.firstAgentName}>
                      {firstInteraction?.firstAgentName || 'No calls recorded'}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {firstInteraction?.firstCallDate ? formatDate(firstInteraction.firstCallDate) : 'Not contacted yet'}
                    </p>
                  </CardContent>
                </Card>

                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                  <CardContent className="p-4 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Agents Involved
                    </span>
                    <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">{metrics.distinctAgentsCount ?? 0}</div>
                    <p className="text-[11px] text-slate-500 truncate" title={metrics.distinctAgents?.join(', ')}>
                      {metrics.distinctAgents?.length ? metrics.distinctAgents.join(', ') : 'Single or unassigned'}
                    </p>
                  </CardContent>
                </Card>

                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                  <CardContent className="p-4 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Support Tickets
                    </span>
                    <div className="flex items-baseline justify-between">
                      <h4 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{metrics.totalTickets ?? 0}</h4>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          metrics.openTickets > 0
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {metrics.openTickets ?? 0} Open
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {metrics.resolvedTickets ?? 0} Resolved tickets
                    </p>
                  </CardContent>
                </Card>
              </div>

              {/* 4. Highlight Box: Initial Interaction Record (Clean White Card) */}
              {firstInteraction && (
                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
                        <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                        Initial Interaction Record
                      </CardTitle>
                      <Badge variant="outline" className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200 font-bold">
                        First Point of Contact
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap text-xs">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            First Agent: <span className="text-indigo-600 dark:text-indigo-400">{firstInteraction.firstAgentName}</span>
                          </span>
                          {firstInteraction.firstAgentExtension && (
                            <span className="text-[11px] font-mono text-slate-500">
                              (Ext: {firstInteraction.firstAgentExtension})
                            </span>
                          )}
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {firstInteraction.firstCallDirection} Call
                          </Badge>
                          <StatusBadge status={firstInteraction.firstCallStatus} />
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-500">
                          <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                            <Clock className="h-3 w-3 text-slate-400" /> Date: {formatDate(firstInteraction.firstCallDate)}
                          </span>
                          <span>â€¢ Duration: {formatSeconds(firstInteraction.firstCallDuration)}</span>
                        </div>

                        {firstInteraction.firstCallNotes && (
                          <p className="text-xs text-slate-700 dark:text-slate-300 pt-1">
                            <span className="font-semibold text-slate-500">Remarks: </span>
                            {firstInteraction.firstCallNotes}
                          </p>
                        )}
                      </div>

                      {firstInteraction.firstCallRecording && (
                        <div className="shrink-0 flex flex-col items-start sm:items-end gap-1">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                            Call Audio Recording:
                          </span>
                          <audio controls src={firstInteraction.firstCallRecording} className="h-7 w-48" preload="none" />
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 5. Detailed Interaction Tabs */}
              <Tabs defaultValue="unified" className="w-full space-y-4">
                <TabsList className="bg-slate-100 dark:bg-slate-800 p-1 rounded-lg h-auto flex flex-wrap gap-1">
                  <TabsTrigger
                    value="unified"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                    Omnichannel 360° Timeline ({unifiedTimeline.length})
                  </TabsTrigger>

                  <TabsTrigger
                    value="tickets"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <Headphones className="h-3.5 w-3.5 text-blue-600" />
                    Support Tickets ({tickets.length})
                  </TabsTrigger>

                  <TabsTrigger
                    value="calls"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <PhoneCall className="h-3.5 w-3.5 text-emerald-600" />
                    All Calls & Recordings ({callsTimeline.length})
                  </TabsTrigger>

                  <TabsTrigger
                    value="followups"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <CalendarCheck className="h-3.5 w-3.5 text-amber-600" />
                    Follow-ups & Tasks ({followUps.length})
                  </TabsTrigger>

                  <TabsTrigger
                    value="activities"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <History className="h-3.5 w-3.5 text-indigo-600" />
                    Audit Trail & History ({activities.length})
                  </TabsTrigger>
                </TabsList>

                {/* TAB 0: UNIFIED OMNICHANNEL MASTER TIMELINE */}
                <TabsContent value="unified" className="m-0 space-y-4">
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <CardTitle className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                            <Sparkles className="h-4 w-4 text-indigo-600" />
                            Omnichannel 360° Customer Engagement Journey
                          </CardTitle>
                          <CardDescription className="text-xs text-slate-500">
                            Complete timeline of sales calls, client requirements, scheduled tasks, and support tickets
                          </CardDescription>
                        </div>

                        {/* Interactive Filter Pills */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Button
                            size="sm"
                            variant={timelineFilter === 'all' ? 'default' : 'outline'}
                            onClick={() => setTimelineFilter('all')}
                            className={`h-7 px-2.5 text-[11px] font-semibold rounded-md ${
                              timelineFilter === 'all'
                                ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                : 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            All ({unifiedTimeline.length})
                          </Button>

                          <Button
                            size="sm"
                            variant={timelineFilter === 'tickets' ? 'default' : 'outline'}
                            onClick={() => setTimelineFilter('tickets')}
                            className={`h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 ${
                              timelineFilter === 'tickets'
                                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                : 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <Headphones className="h-3 w-3" /> Tickets ({tickets.length})
                          </Button>

                          <Button
                            size="sm"
                            variant={timelineFilter === 'calls' ? 'default' : 'outline'}
                            onClick={() => setTimelineFilter('calls')}
                            className={`h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 ${
                              timelineFilter === 'calls'
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <PhoneCall className="h-3 w-3" /> Calls ({callsTimeline.length})
                          </Button>

                          <Button
                            size="sm"
                            variant={timelineFilter === 'followups' ? 'default' : 'outline'}
                            onClick={() => setTimelineFilter('followups')}
                            className={`h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 ${
                              timelineFilter === 'followups'
                                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                : 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <CalendarCheck className="h-3 w-3" /> Follow-ups ({followUps.length})
                          </Button>

                          <Button
                            size="sm"
                            variant={timelineFilter === 'audit' ? 'default' : 'outline'}
                            onClick={() => setTimelineFilter('audit')}
                            className={`h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 ${
                              timelineFilter === 'audit'
                                ? 'bg-slate-700 hover:bg-slate-800 text-white'
                                : 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <History className="h-3 w-3" /> Audit ({activities.length})
                          </Button>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="pt-4">
                      {filteredUnifiedTimeline.length === 0 ? (
                        <div className="text-center py-12 text-slate-400 text-xs">
                          <History className="h-8 w-8 mx-auto mb-2 opacity-30 text-indigo-500" />
                          <p className="font-semibold text-slate-600 dark:text-slate-400">No engagement timeline events found for this filter.</p>
                          <p className="text-[11px]">Any incoming calls, sales notes, tasks, or support tickets will appear here.</p>
                        </div>
                      ) : (
                        <div className="relative pl-6 sm:pl-8 border-l-2 border-indigo-200 dark:border-indigo-950 space-y-4 my-2">
                          {filteredUnifiedTimeline.map((item, index) => {
                            if (item.type === 'TICKET') {
                              return (
                                <div key={item.id || index} className="relative group">
                                  {/* Dot */}
                                  <div className="absolute -left-[31px] sm:-left-[39px] top-3.5 w-3.5 h-3.5 rounded-full bg-blue-600 ring-4 ring-white dark:ring-slate-900 shadow-xs flex items-center justify-center">
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                  </div>

                                  {/* Ticket Event Card */}
                                  <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/20 dark:bg-blue-950/20 hover:border-blue-300 dark:hover:border-blue-800 transition-all space-y-2">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                          <Headphones className="h-3 w-3" /> Support Ticket
                                        </span>
                                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700">
                                          {item.ticketNumber}
                                        </span>
                                        <StatusBadge status={item.status} />
                                        {item.priority && <PriorityBadge priority={item.priority} />}
                                      </div>

                                      <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
                                        <Clock className="h-3 w-3 text-slate-400" />
                                        {formatDate(item.created_at)}
                                      </span>
                                    </div>

                                    <div className="space-y-1.5 pt-0.5">
                                      <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                                        {item.title}
                                      </h4>

                                      {item.description && (
                                        <div className="p-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                          <span className="font-semibold text-slate-900 dark:text-slate-100 block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                                            Issue Details & Customer Requirements:
                                          </span>
                                          {item.description}
                                        </div>
                                      )}

                                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                                          {item.category && <span>Category: <strong className="text-slate-700 dark:text-slate-300">{item.category}</strong></span>}
                                          {item.assignedTo && (
                                            <span>â€¢ Assigned Executive: <strong className="text-indigo-600 dark:text-indigo-400">{item.assignedTo}</strong></span>
                                          )}
                                          <span>â€¢ Logged by: {item.actor}</span>
                                        </div>

                                        <Link href={`/tickets/${item.ticketId}`}>
                                          <Button size="sm" variant="outline" className="h-7 text-xs font-semibold gap-1 shrink-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                                            Ticket Details <ArrowRight className="h-3 w-3" />
                                          </Button>
                                        </Link>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            }

                            if (item.type === 'CALL') {
                              return (
                                <div key={item.id || index} className="relative group">
                                  {/* Dot */}
                                  <div className="absolute -left-[31px] sm:-left-[39px] top-3.5 w-3.5 h-3.5 rounded-full bg-emerald-600 ring-4 ring-white dark:ring-slate-900 shadow-xs flex items-center justify-center">
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                  </div>

                                  {/* Call Event Card */}
                                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300 dark:hover:border-emerald-800 transition-all space-y-2">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                          <PhoneCall className="h-3 w-3" /> {item.direction === 'Inbound' ? 'Inbound Call' : 'Outbound Call'}
                                        </span>
                                        <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">
                                          Representative: <strong className="text-indigo-600 dark:text-indigo-400">{item.actor}</strong>
                                        </span>
                                        <StatusBadge status={item.status} />
                                        <span className="text-xs text-slate-500 font-mono">
                                          Duration: {formatSeconds(item.duration)}
                                        </span>
                                      </div>

                                      <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
                                        <Clock className="h-3 w-3 text-slate-400" />
                                        {formatDate(item.created_at)}
                                      </span>
                                    </div>

                                    {item.notes && (
                                      <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 border border-slate-100 dark:border-slate-800">
                                        <span className="font-semibold text-slate-500 mr-1">Call Notes / Discussion:</span>
                                        {item.notes}
                                      </div>
                                    )}

                                    {item.recording_url && (
                                      <div className="flex items-center gap-2 pt-1">
                                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                                          <Volume2 className="h-3.5 w-3.5 text-emerald-600" /> Audio Recording:
                                        </span>
                                        <audio controls src={item.recording_url} className="h-7 w-48" preload="none" />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            }

                            if (item.type === 'FOLLOWUP') {
                              return (
                                <div key={item.id || index} className="relative group">
                                  {/* Dot */}
                                  <div className="absolute -left-[31px] sm:-left-[39px] top-3.5 w-3.5 h-3.5 rounded-full bg-amber-500 ring-4 ring-white dark:ring-slate-900 shadow-xs flex items-center justify-center">
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                  </div>

                                  {/* Follow-up Event Card */}
                                  <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/20 dark:bg-amber-950/20 hover:border-amber-300 dark:hover:border-amber-800 transition-all space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                          <CalendarCheck className="h-3 w-3" /> Follow-up Task ({item.followupType || 'Task'})
                                        </span>
                                        <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                                          {item.title}
                                        </span>
                                        <StatusBadge status={item.status} />
                                      </div>

                                      <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
                                        <Clock className="h-3 w-3 text-slate-400" />
                                        Due: {formatDate(item.scheduled_at || item.created_at)}
                                      </span>
                                    </div>

                                    {item.notes && (
                                      <p className="text-xs text-slate-700 dark:text-slate-300">
                                        {item.notes}
                                      </p>
                                    )}

                                    <div className="text-[11px] text-slate-500">
                                      Assigned to: <strong className="text-slate-700 dark:text-slate-300">{item.actor}</strong>
                                    </div>
                                  </div>
                                </div>
                              );
                            }

                            // Audit or Ticket Update
                            return (
                              <div key={item.id || index} className="relative group">
                                {/* Dot */}
                                <div className="absolute -left-[31px] sm:-left-[39px] top-3.5 w-3.5 h-3.5 rounded-full bg-indigo-500 ring-4 ring-white dark:ring-slate-900 shadow-xs flex items-center justify-center">
                                  <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                </div>

                                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 transition-all space-y-1">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                        <History className="h-3 w-3" /> {item.title}
                                      </span>
                                      {item.ticketNumber && (
                                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                          {item.ticketNumber}
                                        </span>
                                      )}
                                      <span className="text-xs text-slate-600 dark:text-slate-400">
                                        By <strong className="text-slate-800 dark:text-slate-200">{item.actor}</strong>
                                      </span>
                                    </div>

                                    <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
                                      <Clock className="h-3 w-3 text-slate-400" />
                                      {formatDate(item.created_at)}
                                    </span>
                                  </div>

                                  <div className="text-xs text-slate-700 dark:text-slate-300">
                                    {item.description}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* TAB 1: ALL CALLS & CHRONOLOGICAL AGENT TIMELINE */}
                <TabsContent value="calls" className="m-0 space-y-4">
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <div>
                          <CardTitle className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                            <History className="h-4 w-4 text-indigo-600" />
                            Complete Call & Conversation History
                          </CardTitle>
                          <CardDescription className="text-xs text-slate-500">
                            Chronological log of every telephony engagement between this client and your representatives
                          </CardDescription>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleInitiateCall}
                          disabled={isCalling}
                          className="h-8 text-xs font-semibold gap-1.5 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <PhoneOutgoing className="h-3.5 w-3.5 text-emerald-600" /> Call Client Now
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-4">
                      {callsTimeline.length === 0 ? (
                        <div className="text-center py-10 text-slate-400 text-xs">
                          No telephony call records found for this contact.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {callsTimeline.map((cl, idx) => {
                            const isFirst = idx === callsTimeline.length - 1;
                            const isLatest = idx === 0;

                            return (
                              <div
                                key={cl.id || idx}
                                className={`p-3.5 rounded-lg border transition-all ${
                                  isLatest
                                    ? 'border-indigo-300 dark:border-indigo-800 bg-white dark:bg-slate-900 shadow-2xs'
                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                }`}
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      {isLatest && (
                                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-1.5 py-0 rounded">
                                          Latest Call
                                        </span>
                                      )}
                                      {isFirst && (
                                        <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold px-1.5 py-0 rounded">
                                          First Call
                                        </span>
                                      )}
                                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                                        Representative: <span className="text-indigo-600 dark:text-indigo-400">{cl.agent_name || 'Agent (IVR Bridge)'}</span>
                                      </span>
                                      <Badge variant="secondary" className="text-[10px] capitalize">
                                        {cl.direction || 'Call'}
                                      </Badge>
                                      <StatusBadge status={cl.status} />
                                    </div>

                                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-mono">
                                      <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                                        <Calendar className="h-3 w-3 text-indigo-600" /> {formatDate(cl.initiated_at)}
                                      </span>
                                      <span>â€¢ Duration: {formatSeconds(cl.duration)}</span>
                                      {cl.caller_number && <span>â€¢ Caller: {cl.caller_number}</span>}
                                      {cl.customer_number && <span>â€¢ Destination: {cl.customer_number}</span>}
                                    </div>

                                    {cl.notes && (
                                      <p className="text-xs text-slate-700 dark:text-slate-300 pt-1">
                                        <span className="font-semibold text-slate-500">Call Notes: </span>
                                        {cl.notes}
                                      </p>
                                    )}
                                  </div>

                                  {/* Audio Recording */}
                                  {cl.recording_url ? (
                                    <div className="shrink-0 flex flex-col items-start sm:items-end gap-1">
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        Audio Recording:
                                      </span>
                                      <audio controls src={cl.recording_url} className="h-7 w-44 rounded" preload="none" />
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 italic">
                                      No audio recording
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* TAB 2: SUPPORT TICKETS */}
                <TabsContent value="tickets" className="m-0 space-y-4">
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <div>
                          <CardTitle className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                            <Headphones className="h-4 w-4 text-blue-600" />
                            Customer Support Tickets & Lifecycles
                          </CardTitle>
                          <CardDescription className="text-xs text-slate-500">
                            All support tickets, inquiries, and incident requests associated with this account
                          </CardDescription>
                        </div>

                        {contact.id && (
                          <Link href={`/tickets/create?leadId=${contact.id}`}>
                            <Button size="sm" className="h-8 text-xs font-semibold gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white">
                              <Headphones className="h-3.5 w-3.5" /> Create Ticket
                            </Button>
                          </Link>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="pt-4">
                      {tickets.length === 0 ? (
                        <div className="text-center py-10 text-slate-400 text-xs">
                          No support tickets raised for this contact.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {tickets.map((t) => (
                            <div
                              key={t.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-all"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800">
                                    {t.ticket_number || `#TICK-${t.id?.slice(0, 6)}`}
                                  </span>
                                  <span className="font-bold text-xs text-slate-900 dark:text-slate-100">{t.title}</span>
                                  <StatusBadge status={t.status} />
                                  {t.priority && <PriorityBadge priority={t.priority} />}
                                </div>

                                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                                  {t.category_name && <span>Category: {t.category_name}</span>}
                                  {t.assigned_to_name && (
                                    <span className="text-slate-700 dark:text-slate-300 font-medium">
                                      â€¢ Assigned: {t.assigned_to_name}
                                    </span>
                                  )}
                                  <span>â€¢ Created: {formatDate(t.created_at)}</span>
                                </div>

                                {t.description && (
                                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-1">
                                    {t.description}
                                  </p>
                                )}
                              </div>

                              <Link href={`/tickets/${t.id}`}>
                                <Button size="sm" variant="outline" className="h-7 text-xs font-semibold gap-1 shrink-0 border-slate-300 dark:border-slate-700">
                                  Ticket Details <ArrowRight className="h-3 w-3" />
                                </Button>
                              </Link>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* TAB 3: FOLLOW-UPS & REMINDERS */}
                <TabsContent value="followups" className="m-0 space-y-4">
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <div>
                          <CardTitle className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                            <CalendarCheck className="h-4 w-4 text-amber-600" />
                            Scheduled Tasks & Follow-up Actions
                          </CardTitle>
                          <CardDescription className="text-xs text-slate-500">
                            Planned reminders and client touchpoints
                          </CardDescription>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-4">
                      {followUps.length === 0 ? (
                        <div className="text-center py-10 text-slate-400 text-xs">
                          No upcoming or completed follow-up actions recorded.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {followUps.map((f) => (
                            <div
                              key={f.id}
                              className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-xs text-slate-900 dark:text-slate-100">{f.title || 'Follow-up Task'}</span>
                                  <Badge variant="outline" className="text-[10px]">
                                    {f.follow_up_type || 'Call'}
                                  </Badge>
                                  <StatusBadge status={f.status} />
                                </div>
                                <div className="flex items-center gap-3 text-xs text-slate-500">
                                  <span className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                                    <Clock className="h-3 w-3 text-amber-600" /> Due: {formatDate(f.scheduled_at)}
                                  </span>
                                  {f.assigned_to_name && <span>â€¢ Assigned: {f.assigned_to_name}</span>}
                                </div>
                                {f.notes && (
                                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                                    {f.notes}
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* TAB 4: AUDIT ACTIVITY LOG */}
                <TabsContent value="activities" className="m-0 space-y-4">
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                      <CardTitle className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                        <History className="h-4 w-4 text-indigo-600" />
                        Audit Trail & Account Changes
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500">
                        Record of changes, stage transitions, and executive updates
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-4">
                      {activities.length === 0 ? (
                        <div className="text-center py-10 text-slate-400 text-xs">
                          No audit activity entries logged.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {activities.map((act) => (
                            <div
                              key={act.id}
                              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-3"
                            >
                              <div className="w-2 h-2 rounded-full bg-indigo-600 mt-1.5 shrink-0" />
                              <div className="space-y-0.5 text-xs">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {act.activity_type || 'Status Update'}
                                </div>
                                <div className="text-slate-600 dark:text-slate-400">{act.description}</div>
                                <div className="text-[11px] text-slate-400">
                                  By {act.performed_by_name || 'System'} â€¢ {formatDate(act.created_at)}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
      )}
    </div>
  );
}
