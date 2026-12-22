"use client";

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import api from '@/services/api';
import { toast } from 'sonner';
import { ArrowLeft, Save, MonitorPlay, Calendar, Clock } from 'lucide-react';

const STATUS_OPTIONS = [
  'Demo Done',
  'Payment done',
  'Half Demo',
  'Token Amount',
  'Scheduled',
  'Rescheduled',
  'Pending',
  'No Show',
  'Subscription Declined',
  'Cancelled',
];

const CLIENT_TYPE_OPTIONS = ['Trial', 'New', 'Existing'];

function format24To12(time24: string): string {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const period = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function buildTimeSlotString(start24: string, end24: string): string {
  const s = format24To12(start24);
  const e = format24To12(end24);
  if (s && e) return `${s} - ${e}`;
  return s || e || '';
}

function parseTimeSlotTo24(slotText?: string | null): { start: string; end: string } {
  if (!slotText) return { start: '', end: '' };
  const parts = slotText.split('-').map((p) => p.trim()).filter(Boolean);
  const parsePart = (raw: string, fallbackMeridiem?: string): string => {
    const m = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!m) return '';
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    const mer = (m[3] || fallbackMeridiem || '').toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    else if (mer === 'am' && h === 12) h = 0;
    if (h < 0 || h > 23 || min < 0 || min > 59) return '';
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };

  if (parts.length === 1) {
    return { start: parsePart(parts[0]), end: '' };
  }
  const endRaw = parts[1];
  const endMerMatch = endRaw.match(/(am|pm)$/i);
  const endMer = endMerMatch ? endMerMatch[1].toLowerCase() : undefined;
  const end = parsePart(endRaw);
  // Handle e.g. "12:00 - 1:00 pm" vs "10:30 - 1:00 pm" cleanly
  const startMatch = parts[0].match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  let inferredStartMer = endMer;
  if (startMatch && !startMatch[3] && endMer === 'pm') {
    const sH = Number(startMatch[1]);
    const eMatch = endRaw.match(/^(\d{1,2})/);
    const eH = eMatch ? Number(eMatch[1]) : 0;
    if (sH < 12 && sH > eH) inferredStartMer = 'am';
  }
  const start = parsePart(parts[0], inferredStartMer);
  return { start, end };
}

function formatDatePreview(dateIso: string, start24: string, end24: string): string {
  const slot = buildTimeSlotString(start24, end24);
  if (!dateIso) return slot ? `(${slot})` : '-';
  const d = new Date(`${dateIso}T00:00:00.000+05:30`);
  if (Number.isNaN(d.getTime())) return dateIso;
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(d);
  return slot ? `${datePart} (${slot})` : datePart;
}

function DemoFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');
  const isEditMode = Boolean(editId);

  const [isLoadingRecord, setIsLoadingRecord] = useState<boolean>(isEditMode);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Support & Sales role users & autocomplete metadata from DB
  const [supportUsers, setSupportUsers] = useState<Array<{ id: string; name: string }>>([]);
  const [salesUsers, setSalesUsers] = useState<Array<{ id: string; name: string }>>([]);
  const [meta, setMeta] = useState<{
    agentNames: string[];
    sources: string[];
    clientTypes: string[];
  }>({
    agentNames: [],
    sources: [],
    clientTypes: CLIENT_TYPE_OPTIONS,
  });

  // Form fields matching Demo table & Excel columns + optional notes
  const [demoDate, setDemoDate] = useState<string>(() => {
    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    return nowIst.toISOString().slice(0, 10);
  });
  const [startTime, setStartTime] = useState<string>('');
  const [endTime, setEndTime] = useState<string>('');
  const [clientName, setClientName] = useState<string>('');
  const [clientContact, setClientContact] = useState<string>('');
  const [clientType, setClientType] = useState<string>('');
  const [technicalPerson, setTechnicalPerson] = useState<string>('none');
  const [status, setStatus] = useState<string>('Demo Done');
  const [paymentReceived, setPaymentReceived] = useState<string>('');
  const [agentName, setAgentName] = useState<string>('');
  const [source, setSource] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Load Support-role users & autocomplete metadata
  useEffect(() => {
    api
      .get('/demos/meta')
      .then((res) => {
        if (res.data?.success && res.data?.data) {
          const d = res.data.data;
          if (Array.isArray(d.supportUsers)) {
            setSupportUsers(d.supportUsers);
          }
          if (Array.isArray(d.salesUsers)) {
            setSalesUsers(d.salesUsers);
          }
          setMeta({
            agentNames: Array.isArray(d.agentNames) ? d.agentNames : [],
            sources: Array.isArray(d.sources) ? d.sources : [],
            clientTypes: Array.isArray(d.clientTypes) && d.clientTypes.length > 0 ? d.clientTypes : CLIENT_TYPE_OPTIONS,
          });
        }
      })
      .catch(() => {});
  }, []);

  // Load existing Demo when editing via /demos/create?id=<id>
  useEffect(() => {
    if (!editId) {
      setIsLoadingRecord(false);
      return;
    }
    setIsLoadingRecord(true);
    api
      .get(`/demos/${editId}`)
      .then((res) => {
        if (res.data?.success && res.data?.data) {
          const rec = res.data.data;
          if (rec.demo_date) {
            setDemoDate(String(rec.demo_date).slice(0, 10));
          }
          const parsedSlot = parseTimeSlotTo24(rec.demo_time_slot);
          setStartTime(parsedSlot.start);
          setEndTime(parsedSlot.end);
          setClientName(rec.client_name || '');
          setClientContact(rec.client_contact || '');
          setClientType(rec.client_type || '');
          setTechnicalPerson(rec.technical_person || 'none');
          setStatus(rec.status || 'Demo Done');
          setPaymentReceived(
            rec.payment_received !== null && rec.payment_received !== undefined
              ? String(rec.payment_received)
              : ''
          );
          setAgentName(rec.agent_name || '');
          setSource(rec.source || '');
          setNotes(rec.notes || '');
        }
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.message || 'Failed to load demo record');
      })
      .finally(() => {
        setIsLoadingRecord(false);
      });
  }, [editId]);

  const computedDateText = formatDatePreview(demoDate, startTime, endTime);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) {
      toast.error('Client Name is required');
      return;
    }
    if (!clientContact.trim()) {
      toast.error('Client Contact is required');
      return;
    }
    if (!clientType.trim()) {
      toast.error('Client Type is required');
      return;
    }
    if (!demoDate) {
      toast.error('Demo Date is required');
      return;
    }

    setIsSaving(true);
    try {
      const slotStr = buildTimeSlotString(startTime, endTime);
      const payload = {
        demoDate,
        demoTimeSlot: slotStr || undefined,
        clientName: clientName.trim(),
        clientContact: clientContact.trim(),
        clientType: clientType.trim(),
        technicalPerson: technicalPerson && technicalPerson !== 'none' ? technicalPerson : null,
        status: status.trim() || 'Demo Done',
        paymentReceived: paymentReceived.trim() === '' ? null : Number(paymentReceived),
        agentName: agentName.trim() || null,
        source: source.trim() || null,
        notes: notes.trim() || null,
      };

      if (isEditMode && editId) {
        await api.put(`/demos/${editId}`, payload);
        toast.success('Demo updated successfully');
      } else {
        await api.post('/demos', payload);
        toast.success('Demo created successfully');
      }
      router.push('/demos');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save demo');
    } finally {
      setIsSaving(false);
    }
  };

  // Preserve historical values if editing a legacy/imported row
  const techOptions = Array.from(
    new Set([
      ...supportUsers.map((u) => u.name),
      ...(technicalPerson && technicalPerson !== 'none' ? [technicalPerson] : []),
    ].filter(Boolean))
  );
  const salesAgentOptions = Array.from(
    new Set([
      ...salesUsers.map((u) => u.name),
      ...(agentName ? [agentName] : []),
    ].filter(Boolean))
  );
  const sourceOptions = Array.from(
    new Set([
      ...meta.sources,
      ...(source ? [source] : []),
    ].filter(Boolean))
  );

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title={isEditMode ? 'Edit Demo' : 'Create Demo'}
        subtitle={
          isEditMode
            ? 'Update scheduled date & time, client details, technical person, payment, and status'
            : 'Add a single client demo record with date & time, technical assignee, status, and payment'
        }
        breadcrumbs={[
          { label: 'Demo Status', href: '/demos' },
          { label: isEditMode ? 'Edit Demo' : 'Create Demo' },
        ]}
        actions={
          <Link href="/demos">
            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Demos
            </Button>
          </Link>
        }
      />

      <Card className="max-w-3xl border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <CardHeader className="px-5 py-4 border-b border-border/60 flex flex-row items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center text-indigo-600">
              <MonitorPlay className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold text-foreground">
                Demo Details
              </CardTitle>
              <CardDescription className="text-[11px] text-muted-foreground">
                Matches Excel upload columns: Demo Data
              </CardDescription>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[11px] font-medium text-muted-foreground">
            <Calendar className="h-3 w-3 text-indigo-600" />
            Preview: <strong className="text-foreground">{computedDateText}</strong>
          </span>
        </CardHeader>

        <CardContent className="p-7 sm:p-8">
          {isLoadingRecord ? (
            <div className="py-16 flex justify-center">
              <LoadingSpinner text="Loading demo details..." />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Row 1: Client Name, Client Contact, Client Type */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div className="space-y-1.5">
                  <Label htmlFor="client-name" className="text-xs font-semibold h-4 flex items-center">
                    Client Name *
                  </Label>
                  <Input
                    id="client-name"
                    placeholder="e.g. Santosh Adhale"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="client-contact" className="text-xs font-semibold h-4 flex items-center">
                    Client Contact *
                  </Label>
                  <Input
                    id="client-contact"
                    placeholder="e.g. 9822742328"
                    value={clientContact}
                    onChange={(e) => setClientContact(e.target.value)}
                    className="h-9 text-xs font-mono"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="client-type" className="text-xs font-semibold h-4 flex items-center">
                    Client Type *
                  </Label>
                  <Select value={clientType} onValueChange={setClientType}>
                    <SelectTrigger id="client-type" className="h-9 text-xs">
                      <SelectValue placeholder="Select Client Type" />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set([...meta.clientTypes, clientType].filter(Boolean))).map((ct) => (
                        <SelectItem key={ct} value={ct}>
                          {ct}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 2: Demo Date, Demo Time Slot, Technical Person */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div className="space-y-1.5">
                  <Label htmlFor="demo-date" className="text-xs font-semibold h-4 flex items-center">
                    Demo Date *
                  </Label>
                  <Input
                    id="demo-date"
                    type="date"
                    value={demoDate}
                    onChange={(e) => setDemoDate(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold h-4 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    Demo Time Slot (Optional)
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      id="demo-start-time"
                      type="time"
                      aria-label="Start Time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="h-9 text-xs"
                    />
                    <Input
                      id="demo-end-time"
                      type="time"
                      aria-label="End Time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="technical-person" className="text-xs font-semibold h-4 flex items-center">
                    Technical Person (Support Team)
                  </Label>
                  <Select value={technicalPerson} onValueChange={setTechnicalPerson}>
                    <SelectTrigger id="technical-person" className="h-9 text-xs">
                      <SelectValue placeholder="Select Support Executive" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unassigned</SelectItem>
                      {techOptions.map((name) => (
                        <SelectItem key={name} value={name}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 3: Status, Payment received, Sales Agent Name */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div className="space-y-1.5">
                  <Label htmlFor="demo-status" className="text-xs font-semibold h-4 flex items-center">
                    Status *
                  </Label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger id="demo-status" className="h-9 text-xs">
                      <SelectValue placeholder="Select demo status" />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set([...STATUS_OPTIONS, status].filter(Boolean))).map((st) => (
                        <SelectItem key={st} value={st}>
                          {st}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="payment-received" className="text-xs font-semibold h-4 flex items-center">
                    Payment received (₹)
                  </Label>
                  <Input
                    id="payment-received"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 11799 (leave blank if unpaid)"
                    value={paymentReceived}
                    onChange={(e) => setPaymentReceived(e.target.value)}
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sales-agent-name" className="text-xs font-semibold h-4 flex items-center">
                    Sales Agent Name
                  </Label>
                  <Select
                    value={agentName || 'none'}
                    onValueChange={(v) => setAgentName(v === 'none' ? '' : v)}
                  >
                    <SelectTrigger id="sales-agent-name" className="h-9 text-xs">
                      <SelectValue placeholder="Select Sales Agent" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unassigned</SelectItem>
                      {salesAgentOptions.map((ag) => (
                        <SelectItem key={ag} value={ag}>
                          {ag}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 4: Source */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div className="space-y-1.5">
                  <Label htmlFor="demo-source" className="text-xs font-semibold h-4 flex items-center">
                    Source
                  </Label>
                  <Select
                    value={source || 'none'}
                    onValueChange={(v) => setSource(v === 'none' ? '' : v)}
                  >
                    <SelectTrigger id="demo-source" className="h-9 text-xs">
                      <SelectValue placeholder="Select Source" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Select Source</SelectItem>
                      {sourceOptions.map((src) => (
                        <SelectItem key={src} value={src}>
                          {src}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Optional Remarks */}
              <div className="space-y-1.5">
                <Label htmlFor="demo-notes" className="text-xs font-semibold">
                  Notes / Remarks (Optional)
                </Label>
                <Textarea
                  id="demo-notes"
                  rows={6}
                  placeholder="Optional internal notes about the demo session or payment follow-up..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="text-xs min-h-[140px]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/60">
                <Link href="/demos">
                  <Button type="button" variant="outline" size="sm" className="h-9 text-xs">
                    Cancel
                  </Button>
                </Link>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSaving}
                  className="h-9 px-4 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Save className="h-3.5 w-3.5" />
                  {isSaving ? 'Saving...' : isEditMode ? 'Update Demo' : 'Save Demo'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CreateDemoPage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex justify-center">
          <LoadingSpinner text="Loading Demo form..." />
        </div>
      }
    >
      <DemoFormInner />
    </Suspense>
  );
}
