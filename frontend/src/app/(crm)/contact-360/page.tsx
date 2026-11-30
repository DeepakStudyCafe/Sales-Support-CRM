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
  User,
  Copy,
  ExternalLink,
  History,
  FileText,
  CalendarCheck,
  ShieldCheck,
  MessageSquare,
  Layers,
} from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export default function Contact360Page() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const paramId = searchParams.get('id');
  const paramPhone = searchParams.get('phone');

  const [contactData, setContactData] = useState<any>(null);
  const [recentContacts, setRecentContacts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCalling, setIsCalling] = useState(false);

  // Search input & results
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Fetch quick contacts list (top 20) on mount
  useEffect(() => {
    const fetchQuickList = async () => {
      try {
        const res = await api.get('/contact-360', { params: { quickList: 'true' } });
        if (res.data?.success && res.data.data?.recentContacts) {
          setRecentContacts(res.data.data.recentContacts);
        }
      } catch {
        // silent
      }
    };
    fetchQuickList();
  }, []);

  // Fetch the 360 profile for the active contact
  const fetchContactProfile = useCallback(async (id?: string | null, phone?: string | null) => {
    setIsLoading(true);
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
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchContactProfile(paramId, paramPhone);
  }, [paramId, paramPhone, fetchContactProfile]);

  // Live contact search
  const handleSearchSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setIsSearching(true);
    try {
      const res = await api.get('/contact-360', { params: { search: searchQuery.trim() } });
      if (res.data?.success && res.data.data?.matches) {
        setSearchResults(res.data.data.matches);
        if (res.data.data.matches.length === 0) {
          toast.info('No contacts matched your search query');
        }
      }
    } catch {
      toast.error('Search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectContact = (item: any) => {
    setSearchResults([]);
    setSearchQuery('');
    if (item.id) {
      router.push(`/contact-360?id=${item.id}`);
    } else if (item.phone) {
      router.push(`/contact-360?phone=${encodeURIComponent(item.phone)}`);
    }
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
        toast.success(`Click-to-Call initiated for ${phone}. Pick up your IVR extension to bridge!`);
        // Refresh call history after 5 seconds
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
      {/* 1. Header with Breadcrumbs & Top Actions */}
      <PageHeader
        title="Comprehensive Client & User 360° Explorer"
        subtitle="Complete chronological interaction history, previous & subsequent agent conversations, call recordings, and support ticket lifecycles"
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Client 360 Explorer' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/calling/inbound">
              <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs font-semibold">
                <PhoneIncoming className="h-3.5 w-3.5 text-blue-500" /> Telephony Calls Hub
              </Button>
            </Link>
            <Link href="/leads">
              <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs font-semibold">
                <UserCheck className="h-3.5 w-3.5 text-primary" /> Leads Hub
              </Button>
            </Link>
          </div>
        }
      />

      {/* 2. Interactive Search & Contact Switcher Bar */}
      <Card className="border shadow-xs bg-card/90 backdrop-blur-sm">
        <CardContent className="p-3.5 space-y-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search any client by Name, Phone Number (+91...), Company, or Email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-10 pl-10 text-xs bg-background"
              />
            </div>
            <Button
              type="submit"
              disabled={isSearching || !searchQuery.trim()}
              className="h-10 px-5 text-xs font-bold gap-1.5 bg-primary text-primary-foreground shadow-2xs shrink-0"
            >
              <Search className="h-3.5 w-3.5" />
              {isSearching ? 'Searching...' : 'Search Contact'}
            </Button>
          </form>

          {/* Search Dropdown / Results List if available */}
          {searchResults.length > 0 && (
            <div className="p-2 border rounded-xl bg-background shadow-lg space-y-1 max-h-60 overflow-y-auto animate-in fade-in-50">
              <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Matched CRM Contacts ({searchResults.length}):
              </div>
              {searchResults.map((item) => (
                <button
                  type="button"
                  key={item.id || item.phone}
                  onClick={() => handleSelectContact(item)}
                  className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-muted text-left transition-colors text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                      {item.first_name?.[0] || 'U'}
                    </div>
                    <div>
                      <span className="font-semibold text-foreground">
                        {item.first_name} {item.last_name || ''}
                      </span>
                      <span className="text-muted-foreground font-mono ml-2">{item.phone}</span>
                      {item.company && <span className="text-muted-foreground text-[11px] ml-1.5">• {item.company}</span>}
                    </div>
                  </div>
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                    {item.contact_type || 'Lead'}
                  </Badge>
                </button>
              ))}
            </div>
          )}

          {/* Quick Select Chips from Recent Activity */}
          {recentContacts.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pt-1 no-scrollbar text-xs">
              <span className="text-[11px] font-bold text-muted-foreground shrink-0 uppercase tracking-wider">
                Quick Contacts:
              </span>
              {recentContacts.slice(0, 8).map((c) => {
                const isSelected = contact?.id === c.id || contact?.phone === c.phone;
                return (
                  <button
                    type="button"
                    key={c.id || c.phone}
                    onClick={() => handleSelectContact(c)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border shrink-0 transition-all flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-primary text-primary-foreground border-primary font-bold shadow-2xs'
                        : 'bg-muted/40 hover:bg-muted text-foreground border-border/80'
                    }`}
                  >
                    <span>{c.first_name} {c.last_name || ''}</span>
                    <span className="text-[10px] opacity-70 font-mono">({c.phone?.slice(-4)})</span>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Loading state */}
      {isLoading ? (
        <LoadingSpinner size="lg" text="Loading comprehensive User 360 profile..." />
      ) : !contact ? (
        <Card className="border shadow-xs text-center py-12">
          <CardContent className="space-y-3">
            <div className="mx-auto w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
              <User className="h-6 w-6" />
            </div>
            <h3 className="font-bold text-base text-foreground">No Contact Selected</h3>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Please enter a customer or lead name, phone number, or select from the quick contacts list above to view their comprehensive 360° history.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 3. Hero Profile Card with "User Kab Ka Hai" (Account Age & Origin) */}
          <Card className="border shadow-md bg-gradient-to-br from-card via-card to-muted/20 overflow-hidden ring-1 ring-border">
            <CardContent className="p-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                {/* Left: Contact Identity */}
                <div className="flex items-start gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-primary to-primary/80 text-primary-foreground font-black text-2xl flex items-center justify-center shadow-md shrink-0">
                    {contact.first_name?.[0] || 'C'}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
                        {contact.first_name} {contact.last_name || ''}
                      </h2>
                      <StatusBadge status={contact.status || 'Active'} />
                      {contact.priority && <PriorityBadge priority={contact.priority} />}
                      <Badge variant="secondary" className="font-semibold text-xs bg-primary/10 text-primary border-primary/20">
                        {contact.contact_type || 'Lead'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5 bg-background px-2.5 py-1 rounded-md border font-mono font-bold text-sm text-foreground">
                        <Phone className="h-3.5 w-3.5 text-emerald-600" />
                        <span>{contact.phone}</span>
                        <button
                          type="button"
                          onClick={() => copyPhone(contact.phone)}
                          className="text-muted-foreground hover:text-foreground transition-colors ml-1"
                          title="Copy Phone"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>

                      {contact.company && (
                        <span className="flex items-center gap-1 font-medium text-foreground">
                          <Building className="h-3.5 w-3.5 text-muted-foreground" /> {contact.company}
                        </span>
                      )}

                      {contact.email && (
                        <span className="flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5" /> {contact.email}
                        </span>
                      )}

                      {(contact.city || contact.state) && (
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" /> {contact.city}{contact.city && contact.state ? ', ' : ''}{contact.state}
                        </span>
                      )}
                    </div>

                    {/* Account Age / "User Kab Ka Hai" Banner */}
                    <div className="flex flex-wrap items-center gap-3 pt-2 text-xs">
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted/60 border text-foreground">
                        <Calendar className="h-3.5 w-3.5 text-primary" />
                        <span className="text-muted-foreground">User Kab Ka Hai (Joined):</span>
                        <span className="font-bold text-foreground">
                          {formatDate(contact.created_at)}
                        </span>
                      </div>

                      {contact.source_name && (
                        <div className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-muted/60 border text-muted-foreground">
                          <span>Origin / Source:</span>
                          <span className="font-semibold text-foreground">{contact.source_name}</span>
                        </div>
                      )}

                      {contact.assigned_to_name && (
                        <div className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary/10 border border-primary/20 text-primary">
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
                    className="h-10 px-5 font-bold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                  >
                    <PhoneOutgoing className="h-4 w-4" />
                    {isCalling ? 'Connecting Bridge...' : 'Call Customer Now'}
                  </Button>

                  {contact.id && (
                    <Link href={`/tickets/create?leadId=${contact.id}`}>
                      <Button variant="outline" className="h-10 px-4 text-xs font-semibold gap-1.5">
                        <Headphones className="h-3.5 w-3.5 text-primary" /> Create Ticket
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 4. KPI Summary Cards Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card className="border shadow-2xs bg-card">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Total Calls Spoken
                </span>
                <div className="flex items-baseline justify-between">
                  <h4 className="text-2xl font-black text-foreground">{metrics.totalCalls ?? 0}</h4>
                  <span className="text-xs font-mono font-semibold text-emerald-600">
                    {formatSeconds(metrics.totalDurationSeconds)}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {metrics.inboundCalls ?? 0} Inbound • {metrics.outboundCalls ?? 0} Outbound • {metrics.missedCalls ?? 0} Missed
                </p>
              </CardContent>
            </Card>

            <Card className="border shadow-2xs bg-card">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Pehle Kisse Baat Hui
                </span>
                <div className="text-base font-black text-foreground truncate" title={firstInteraction?.firstAgentName}>
                  {firstInteraction?.firstAgentName || 'No calls recorded'}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {firstInteraction?.firstCallDate ? formatDate(firstInteraction.firstCallDate) : 'Not contacted yet'}
                </p>
              </CardContent>
            </Card>

            <Card className="border shadow-2xs bg-card">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Agents Involved
                </span>
                <div className="text-2xl font-black text-foreground">{metrics.distinctAgentsCount ?? 0}</div>
                <p className="text-[11px] text-muted-foreground truncate" title={metrics.distinctAgents?.join(', ')}>
                  {metrics.distinctAgents?.length ? metrics.distinctAgents.join(', ') : 'Single or unassigned'}
                </p>
              </CardContent>
            </Card>

            <Card className="border shadow-2xs bg-card">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Support Tickets
                </span>
                <div className="flex items-baseline justify-between">
                  <h4 className="text-2xl font-black text-foreground">{metrics.totalTickets ?? 0}</h4>
                  <Badge variant="outline" className={metrics.openTickets > 0 ? 'text-amber-600 bg-amber-500/10' : 'text-emerald-600 bg-emerald-500/10'}>
                    {metrics.openTickets ?? 0} Open
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {metrics.resolvedTickets ?? 0} Resolved tickets
                </p>
              </CardContent>
            </Card>
          </div>

          {/* 5. Highlight Box: Pehle Kisse Baat Hui (First Point of Contact) */}
          {firstInteraction && (
            <Card className="border shadow-xs bg-gradient-to-r from-blue-500/10 via-card to-card border-blue-500/30">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
                    <Sparkles className="h-4 w-4 text-blue-600" />
                    Pehle Kisse Baat Hui (First Call Interaction Record)
                  </CardTitle>
                  <Badge variant="secondary" className="text-xs bg-blue-500/10 text-blue-600 border-blue-500/20 font-bold">
                    First Point of Contact
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  This contact's very first conversation with your organization
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 rounded-xl border bg-background/80">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground">
                        Agent: <span className="text-blue-600 dark:text-blue-400">{firstInteraction.firstAgentName}</span>
                      </span>
                      {firstInteraction.firstAgentExtension && (
                        <span className="text-xs font-mono text-muted-foreground">
                          (Ext: {firstInteraction.firstAgentExtension})
                        </span>
                      )}
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {firstInteraction.firstCallDirection} Call
                      </Badge>
                      <StatusBadge status={firstInteraction.firstCallStatus} />
                    </div>

                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 font-medium">
                        <Clock className="h-3 w-3" /> Date: {formatDate(firstInteraction.firstCallDate)}
                      </span>
                      <span>• Duration: {formatSeconds(firstInteraction.firstCallDuration)}</span>
                    </div>

                    {firstInteraction.firstCallNotes && (
                      <p className="text-xs text-foreground bg-muted/50 p-2 rounded-md border mt-2">
                        <span className="font-semibold text-muted-foreground">Remarks: </span>
                        {firstInteraction.firstCallNotes}
                      </p>
                    )}
                  </div>

                  {firstInteraction.firstCallRecording && (
                    <div className="shrink-0 flex flex-col items-start sm:items-end gap-1">
                      <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                        First Call Recording:
                      </span>
                      <audio controls src={firstInteraction.firstCallRecording} className="h-7 w-48" preload="none" />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* 6. Tabs: Phir Kab Kab Kis Agent Se Baat Hui, Tickets, Tasks & Notes */}
          <Tabs defaultValue="calls" className="w-full space-y-4">
            <TabsList className="bg-muted/70 p-1 rounded-xl h-auto flex flex-wrap gap-1">
              <TabsTrigger
                value="calls"
                className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
              >
                <PhoneCall className="h-3.5 w-3.5 text-emerald-600" />
                All Calls & Agent Conversations ({callsTimeline.length})
              </TabsTrigger>

              <TabsTrigger
                value="tickets"
                className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
              >
                <Headphones className="h-3.5 w-3.5 text-blue-600" />
                Support Tickets ({tickets.length})
              </TabsTrigger>

              <TabsTrigger
                value="followups"
                className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
              >
                <CalendarCheck className="h-3.5 w-3.5 text-amber-600" />
                Follow-ups & Tasks ({followUps.length})
              </TabsTrigger>

              <TabsTrigger
                value="activities"
                className="px-4 py-2 text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all"
              >
                <History className="h-3.5 w-3.5 text-indigo-600" />
                Audit Trail & History ({activities.length})
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: ALL CALLS & CHRONOLOGICAL AGENT TIMELINE */}
            <TabsContent value="calls" className="m-0 space-y-4">
              <Card className="border shadow-xs bg-card">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <History className="h-4 w-4 text-primary" />
                        Phir Uska Kab Kab Kis Kis Agent Se Baat Hua (Full Conversation Timeline)
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Every telephone interaction logged between this contact and all sales/support executives
                      </CardDescription>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleInitiateCall}
                      disabled={isCalling}
                      className="h-8 text-xs font-bold gap-1.5"
                    >
                      <PhoneOutgoing className="h-3.5 w-3.5 text-emerald-600" /> Call Client Now
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {callsTimeline.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground text-xs">
                      No call records found for this contact.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {callsTimeline.map((cl, idx) => {
                        const isFirst = idx === callsTimeline.length - 1; // since callsTimeline is reversed
                        const isLatest = idx === 0;

                        return (
                          <div
                            key={cl.id || idx}
                            className={`p-3.5 rounded-xl border transition-all ${
                              isLatest
                                ? 'bg-primary/5 border-primary/30 ring-1 ring-primary/20'
                                : 'bg-card border-border/70 hover:border-border'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  {isLatest && (
                                    <Badge className="bg-emerald-600 text-white text-[10px] font-bold px-1.5 py-0">
                                      Latest Call
                                    </Badge>
                                  )}
                                  {isFirst && (
                                    <Badge variant="outline" className="text-[10px] font-bold text-blue-600 border-blue-400">
                                      First Call
                                    </Badge>
                                  )}
                                  <span className="font-bold text-sm text-foreground">
                                    Spoke With: <span className="text-primary">{cl.agent_name || 'Agent (IVR Bridged)'}</span>
                                  </span>
                                  <Badge variant="secondary" className="text-[10px] capitalize">
                                    {cl.direction || 'Call'}
                                  </Badge>
                                  <StatusBadge status={cl.status} />
                                </div>

                                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground font-mono">
                                  <span className="flex items-center gap-1 font-medium text-foreground">
                                    <Calendar className="h-3 w-3 text-primary" /> {formatDate(cl.initiated_at)}
                                  </span>
                                  <span>• Duration: {formatSeconds(cl.duration)}</span>
                                  {cl.caller_number && <span>• Caller: {cl.caller_number}</span>}
                                  {cl.customer_number && <span>• DID: {cl.customer_number}</span>}
                                </div>

                                {cl.notes && (
                                  <p className="text-xs text-foreground bg-muted/40 p-2 rounded-lg border mt-2">
                                    <span className="font-semibold text-muted-foreground">Call Notes / Outcome: </span>
                                    {cl.notes}
                                  </p>
                                )}
                              </div>

                              {/* Audio Recording */}
                              {cl.recording_url ? (
                                <div className="shrink-0 flex flex-col items-start sm:items-end gap-1">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                    Call Audio:
                                  </span>
                                  <audio controls src={cl.recording_url} className="h-7 w-44 rounded" preload="none" />
                                </div>
                              ) : (
                                <span className="text-[11px] text-muted-foreground/50 italic">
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
              <Card className="border shadow-xs bg-card">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <Headphones className="h-4 w-4 text-blue-600" />
                        Kitna Ticket Bana Hai & Ticket Ka Status Kya Hai
                      </CardTitle>
                      <CardDescription className="text-xs">
                        All support requests, issues, and inquiry tickets raised for this contact
                      </CardDescription>
                    </div>

                    {contact.id && (
                      <Link href={`/tickets/create?leadId=${contact.id}`}>
                        <Button size="sm" className="h-8 text-xs font-bold gap-1.5">
                          <Headphones className="h-3.5 w-3.5" /> Create Ticket
                        </Button>
                      </Link>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  {tickets.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground text-xs">
                      No support tickets raised for this contact.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {tickets.map((t) => (
                        <div
                          key={t.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border bg-card hover:bg-muted/30 transition-all"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                                {t.ticket_number || `#TICK-${t.id?.slice(0, 6)}`}
                              </span>
                              <span className="font-bold text-sm text-foreground">{t.title}</span>
                              <StatusBadge status={t.status} />
                              {t.priority && <PriorityBadge priority={t.priority} />}
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                              {t.category_name && <span>Category: {t.category_name}</span>}
                              {t.assigned_to_name && (
                                <span className="text-foreground font-medium">
                                  • Assigned: {t.assigned_to_name}
                                </span>
                              )}
                              <span>• Created: {formatDate(t.created_at)}</span>
                            </div>

                            {t.description && (
                              <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                                {t.description}
                              </p>
                            )}
                          </div>

                          <Link href={`/tickets/${t.id}`}>
                            <Button size="sm" variant="outline" className="h-8 text-xs font-semibold gap-1 shrink-0">
                              View Ticket <ArrowRight className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 3: FOLLOW-UPS & TASKS */}
            <TabsContent value="followups" className="m-0 space-y-4">
              <Card className="border shadow-xs bg-card">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <CalendarCheck className="h-4 w-4 text-amber-600" />
                    Scheduled Tasks & Next Follow-ups
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {followUps.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground text-xs">
                      No follow-up tasks currently scheduled.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {followUps.map((f) => (
                        <div
                          key={f.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border bg-card"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-foreground">{f.title || 'Follow-up Task'}</span>
                              <StatusBadge status={f.status} />
                            </div>
                            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground">
                                Scheduled: {formatDate(f.scheduled_at)}
                              </span>
                              {f.assigned_to_name && <span>• Assigned: {f.assigned_to_name}</span>}
                            </div>
                            {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 4: AUDIT TRAIL */}
            <TabsContent value="activities" className="m-0 space-y-4">
              <Card className="border shadow-xs bg-card">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <History className="h-4 w-4 text-indigo-600" />
                    Lead Life-Cycle Audit Trail
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {activities.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground text-xs">
                      No activity logs recorded.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {activities.map((a) => (
                        <div key={a.id} className="p-2.5 rounded-lg border bg-muted/20 text-xs space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-foreground">{a.action || 'Activity'}</span>
                            <span className="text-muted-foreground">{formatDate(a.created_at)}</span>
                          </div>
                          <p className="text-muted-foreground">{a.details || a.notes}</p>
                          {a.performed_by_name && (
                            <span className="text-[11px] text-primary font-medium">
                              By: {a.performed_by_name}
                            </span>
                          )}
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
  );
}
