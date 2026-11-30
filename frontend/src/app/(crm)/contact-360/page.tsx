"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { StatusBadge } from '@/components/shared/StatusBadge';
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
  const [directoryTotalPages, setDirectoryTotalPages] = useState(1);
  const [directoryTotal, setDirectoryTotal] = useState(0);

  // Quick switch search input (for the detail header)
  const [switchSearch, setSwitchSearch] = useState('');
  const [switchResults, setSwitchResults] = useState<any[]>([]);
  const [isSwitching, setIsSwitching] = useState(false);

  // Determine whether to show Detail View or Directory View
  const isDetailView = Boolean(paramId || paramPhone);

  // 1. Fetch Directory of all Contacts
  const fetchDirectory = useCallback(async () => {
    setIsLoadingDirectory(true);
    try {
      const params: any = {
        page: directoryPage,
        limit: 12,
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
  }, [directoryPage, directoryType, directorySearch]);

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

  // Switch search inside Detail View
  const handleSwitchSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!switchSearch.trim()) return;

    setIsSwitching(true);
    try {
      const res = await api.get('/contact-360', { params: { search: switchSearch.trim() } });
      if (res.data?.success && res.data.data?.matches) {
        setSwitchResults(res.data.data.matches);
        if (res.data.data.matches.length === 0) {
          toast.info('No matching contacts found');
        }
      }
    } catch {
      toast.error('Search failed');
    } finally {
      setIsSwitching(false);
    }
  };

  const handleSelectContact = (item: any) => {
    setSwitchResults([]);
    setSwitchSearch('');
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

  return (
    <div className="space-y-6 pb-20 max-w-7xl mx-auto">
      {/* 1. Page Header */}
      <PageHeader
        title={isDetailView ? "Client 360° Profile & Engagement History" : "Comprehensive Client & User 360° Directory"}
        subtitle={
          isDetailView
            ? "Complete chronological conversation timeline, agent interactions, support ticket lifecycle, and audio recordings"
            : "Browse and select any customer or lead in the CRM to inspect their unified 360° omnichannel communication records"
        }
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Client 360 Explorer', href: '/contact-360' },
          ...(isDetailView && contact ? [{ label: `${contact.first_name} ${contact.last_name || ''}`.trim() }] : []),
        ]}
        actions={
          <div className="flex items-center gap-2">
            {isDetailView && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleBackToDirectory}
                className="h-9 gap-1.5 text-xs font-semibold border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" /> Back to Client Directory
              </Button>
            )}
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

      {/* ========================================================================= */}
      {/* VIEW A: DIRECTORY TABLE (Displayed when no specific contact is selected) */}
      {/* ========================================================================= */}
      {!isDetailView && (
        <div className="space-y-4">
          {/* Filter & Search Bar */}
          <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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
                      className="h-9 pl-9 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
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
                  <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-100 dark:bg-slate-800">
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
          <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-indigo-600" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  CRM Client Directory ({directoryTotal} records)
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                Click any contact or &quot;Explore 360° Profile&quot; to view complete interaction history
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Contact Name</th>
                    <th className="py-3 px-3">Type</th>
                    <th className="py-3 px-4">Phone Number</th>
                    <th className="py-3 px-4">Company</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4">Assigned Agent</th>
                    <th className="py-3 px-4">Onboarding Date</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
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
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                        >
                          {/* Name */}
                          <td className="py-3 px-4">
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

                          {/* Type */}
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

                          {/* Phone */}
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

                          {/* Company */}
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                            {c.company ? (
                              <div className="truncate max-w-[150px]" title={c.company}>
                                {c.company}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">-</span>
                            )}
                          </td>

                          {/* Email */}
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                            {c.email ? (
                              <div className="truncate max-w-[160px]" title={c.email}>
                                {c.email}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">-</span>
                            )}
                          </td>

                          {/* Status */}
                          <td className="py-3 px-3">
                            <StatusBadge status={c.status || 'Active'} />
                          </td>

                          {/* Assigned Agent */}
                          <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                            {c.assigned_to_name ? (
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {c.assigned_to_name}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Unassigned</span>
                            )}
                          </td>

                          {/* Onboarding Date */}
                          <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                            {formatDate(c.created_at)}
                          </td>

                          {/* Action */}
                          <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleSelectContact(c)}
                              className="h-7 px-2.5 text-[11px] font-bold text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 border-indigo-200 dark:border-indigo-800 gap-1"
                            >
                              Explore 360° <ArrowRight className="h-3 w-3" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {directoryTotalPages > 1 && (
              <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  Showing page <span className="font-bold text-slate-800 dark:text-slate-200">{directoryPage}</span> of{' '}
                  <span className="font-bold text-slate-800 dark:text-slate-200">{directoryTotalPages}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={directoryPage <= 1}
                    onClick={() => setDirectoryPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2.5 text-xs font-semibold"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={directoryPage >= directoryTotalPages}
                    onClick={() => setDirectoryPage((p) => Math.min(directoryTotalPages, p + 1))}
                    className="h-8 px-2.5 text-xs font-semibold"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW B: COMPREHENSIVE 360° DETAIL PROFILE (Displayed when contact selected) */}
      {/* ========================================================================= */}
      {isDetailView && (
        <>
          {/* Quick Contact Switcher & Search Bar */}
          <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
            <CardContent className="p-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <form onSubmit={handleSwitchSearchSubmit} className="flex items-center gap-2 flex-1 max-w-xl">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder="Switch contact: search by name, phone (+91...), company..."
                      value={switchSearch}
                      onChange={(e) => setSwitchSearch(e.target.value)}
                      className="h-9 pl-9 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isSwitching || !switchSearch.trim()}
                    size="sm"
                    className="h-9 px-4 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
                  >
                    {isSwitching ? 'Searching...' : 'Find Contact'}
                  </Button>
                </form>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleBackToDirectory}
                  className="h-9 gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border-slate-300 dark:border-slate-700"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to All Clients
                </Button>
              </div>

              {/* Live Switch Results Dropdown */}
              {switchResults.length > 0 && (
                <div className="p-2 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 shadow-md space-y-1 max-h-56 overflow-y-auto">
                  <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Select Contact ({switchResults.length} matches):
                  </div>
                  {switchResults.map((item) => (
                    <button
                      type="button"
                      key={item.id || item.phone}
                      onClick={() => handleSelectContact(item)}
                      className="w-full flex items-center justify-between p-2 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 text-left transition-colors text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.first_name} {item.last_name || ''}
                        </span>
                        <span className="font-mono text-slate-500 text-[11px]">({item.phone})</span>
                        {item.company && <span className="text-slate-400 text-[11px]">• {item.company}</span>}
                      </div>
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        {item.contact_type || 'Lead'}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Loading state */}
          {isLoadingDetail ? (
            <LoadingSpinner size="lg" text="Loading comprehensive Client 360 profile..." />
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
              {/* 2. Hero Profile Card (Client Onboarding Date & Core Identity) */}
              <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs overflow-hidden">
                <CardContent className="p-6">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    {/* Left: Contact Identity */}
                    <div className="flex items-start gap-4">
                      <div
                        className={`w-14 h-14 rounded-xl flex items-center justify-center font-bold text-xl shrink-0 ${
                          contact.contact_type === 'Customer'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800'
                        }`}
                      >
                        {contact.first_name?.[0] || 'C'}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                            {contact.first_name} {contact.last_name || ''}
                          </h2>
                          <StatusBadge status={contact.status || 'Active'} />
                          {contact.priority && <PriorityBadge priority={contact.priority} />}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                              contact.contact_type === 'Customer'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800'
                                : 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-400 dark:border-indigo-800'
                            }`}
                          >
                            {contact.contact_type || 'Lead'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                            <Phone className="h-3.5 w-3.5 text-emerald-600" />
                            <span>{contact.phone}</span>
                            <button
                              type="button"
                              onClick={() => copyPhone(contact.phone)}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors ml-1"
                              title="Copy Phone"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>

                          {contact.company && (
                            <span className="flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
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
                              <MapPin className="h-3.5 w-3.5 text-slate-400" /> {contact.city}
                              {contact.city && contact.state ? ', ' : ''}
                              {contact.state}
                            </span>
                          )}
                        </div>

                        {/* Client Onboarding Date & Source */}
                        <div className="flex flex-wrap items-center gap-2.5 pt-2 text-xs">
                          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                            <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                            <span className="text-slate-500">Client Onboarding Date:</span>
                            <span className="font-bold text-slate-800 dark:text-slate-200">
                              {formatDate(contact.created_at)}
                            </span>
                          </div>

                          {contact.source_name && (
                            <div className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500">
                              <span>Origin Channel:</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">{contact.source_name}</span>
                            </div>
                          )}

                          {contact.assigned_to_name && (
                            <div className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>Assigned Executive:</span>
                              <span className="font-bold">{contact.assigned_to_name}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Quick Action Buttons */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
                      <Button
                        onClick={handleInitiateCall}
                        disabled={isCalling}
                        className="h-9 px-4 font-semibold text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs"
                      >
                        <PhoneOutgoing className="h-3.5 w-3.5" />
                        {isCalling ? 'Connecting Bridge...' : 'Call Customer Now'}
                      </Button>

                      {contact.id && (
                        <Link href={`/tickets/create?leadId=${contact.id}`}>
                          <Button variant="outline" className="h-9 px-3.5 text-xs font-semibold gap-1.5 border-slate-300 dark:border-slate-700">
                            <Headphones className="h-3.5 w-3.5 text-indigo-600" /> Create Ticket
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* 3. KPI Metric Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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
                      {metrics.inboundCalls ?? 0} Inbound • {metrics.outboundCalls ?? 0} Outbound • {metrics.missedCalls ?? 0} Missed
                    </p>
                  </CardContent>
                </Card>

                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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

                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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

                <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
                  <CardContent className="p-4 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Support Tickets
                    </span>
                    <div className="flex items-baseline justify-between">
                      <h4 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{metrics.totalTickets ?? 0}</h4>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          metrics.openTickets > 0
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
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

              {/* 4. Highlight Box: Initial Interaction Record */}
              {firstInteraction && (
                <Card className="border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/30 dark:bg-indigo-950/20 shadow-xs">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-indigo-900 dark:text-indigo-300">
                        <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                        Initial Interaction Record
                      </CardTitle>
                      <Badge variant="outline" className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200 font-bold">
                        First Point of Contact
                      </Badge>
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      The very first telephony conversation logged with this client
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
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
                          <span>• Duration: {formatSeconds(firstInteraction.firstCallDuration)}</span>
                        </div>

                        {firstInteraction.firstCallNotes && (
                          <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 p-2 rounded border border-slate-200 dark:border-slate-700 mt-2">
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

              {/* 5. Tabs: Detailed Interaction History */}
              <Tabs defaultValue="calls" className="w-full space-y-4">
                <TabsList className="bg-slate-100 dark:bg-slate-800 p-1 rounded-lg h-auto flex flex-wrap gap-1">
                  <TabsTrigger
                    value="calls"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <PhoneCall className="h-3.5 w-3.5 text-emerald-600" />
                    All Calls & Agent Conversations ({callsTimeline.length})
                  </TabsTrigger>

                  <TabsTrigger
                    value="tickets"
                    className="px-3.5 py-1.5 text-xs font-semibold gap-1.5 rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-indigo-600 data-[state=active]:shadow-2xs transition-all"
                  >
                    <Headphones className="h-3.5 w-3.5 text-blue-600" />
                    Support Tickets ({tickets.length})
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

                {/* TAB 1: ALL CALLS & CHRONOLOGICAL AGENT TIMELINE */}
                <TabsContent value="calls" className="m-0 space-y-4">
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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
                          className="h-8 text-xs font-semibold gap-1.5 border-slate-300 dark:border-slate-700"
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
                                    ? 'bg-indigo-50/20 dark:bg-indigo-950/10 border-indigo-200 dark:border-indigo-800/80'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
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
                                      <span>• Duration: {formatSeconds(cl.duration)}</span>
                                      {cl.caller_number && <span>• Caller: {cl.caller_number}</span>}
                                      {cl.customer_number && <span>• Destination: {cl.customer_number}</span>}
                                    </div>

                                    {cl.notes && (
                                      <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 p-2 rounded border border-slate-200 dark:border-slate-700 mt-2">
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
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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
                                      • Assigned: {t.assigned_to_name}
                                    </span>
                                  )}
                                  <span>• Created: {formatDate(t.created_at)}</span>
                                </div>

                                {t.description && (
                                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-1">
                                    {t.description}
                                  </p>
                                )}
                              </div>

                              <Link href={`/tickets/${t.id}`}>
                                <Button size="sm" variant="outline" className="h-7 text-xs font-semibold gap-1 shrink-0">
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
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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
                                  {f.assigned_to_name && <span>• Assigned: {f.assigned_to_name}</span>}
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
                  <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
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
                                  By {act.performed_by_name || 'System'} • {formatDate(act.created_at)}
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
        </>
      )}
    </div>
  );
}
