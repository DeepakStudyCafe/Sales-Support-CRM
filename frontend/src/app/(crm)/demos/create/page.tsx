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
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function TimeAmPmInput({
  id,
  value24,
  onChange24,
  placeholder,
}: {
  id: string;
  value24: string;
  onChange24: (next24: string) => void;
  placeholder: string;
}) {
  const [textVal, setTextVal] = useState<string>('');
  const [period, setPeriod] = useState<'AM' | 'PM'>('PM');

  useEffect(() => {
    if (!value24 || !value24.includes(':')) {
      setTextVal('');
      return;
    }
    const [hStr, mStr] = value24.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const p: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    setPeriod(p);
    setTextVal(`${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }, [value24]);

  const commit = (rawText: string, nextPeriod: 'AM' | 'PM') => {
    const m = rawText.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) {
      if (!rawText.trim()) onChange24('');
      return;
    }
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 1 || h > 12 || min < 0 || min > 59) return;
    if (nextPeriod === 'PM' && h < 12) h += 12;
    else if (nextPeriod === 'AM' && h === 12) h = 0;
    onChange24(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputType = (e.nativeEvent as InputEvent)?.inputType || '';
    const isDeleting = inputType.startsWith('delete');
    const raw = e.target.value.replace(/[^\d:]/g, '').slice(0, 5);

    if (isDeleting) {
      setTextVal(raw);
      commit(raw, period);
      return;
    }

    const digits = raw.replace(/\D/g, '').slice(0, 4);
    let formatted = raw;
    if (!raw.includes(':') && digits.length >= 3) {
      formatted = `${digits.slice(0, 2)}:${digits.slice(2)}`;
    }
    setTextVal(formatted);
    commit(formatted, period);
  };

  const togglePeriod = () => {
    const nextPeriod: 'AM' | 'PM' = period === 'AM' ? 'PM' : 'AM';
    setPeriod(nextPeriod);
    commit(textVal, nextPeriod);
  };

  return (
    <div className="flex items-center h-9 rounded-md border border-input bg-background overflow-hidden focus-within:ring-1 focus-within:ring-ring">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        value={textVal}
        onChange={handleTextChange}
        maxLength={5}
        className="h-full w-full min-w-0 bg-transparent px-2.5 text-xs font-mono focus:outline-none"
      />
      <button
        type="button"
        onClick={togglePeriod}
        className="h-full px-2 border-l border-input bg-muted/60 hover:bg-muted text-[11px] font-semibold text-foreground shrink-0 transition-colors"
        title="Toggle AM / PM"
      >
        {period}
      </button>
    </div>
  );
}

function extract10DigitPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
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

  // Form fields matching Demo table & Excel columns + notes (all mandatory)
  const [demoDate, setDemoDate] = useState<string>(() => {
    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    return nowIst.toISOString().slice(0, 10);
  });
  const [startTime, setStartTime] = useState<string>('');
  const [endTime, setEndTime] = useState<string>('');
  const [clientName, setClientName] = useState<string>('');
  const [clientContact, setClientContact] = useState<string>('');
  const [clientType, setClientType] = useState<string>('');
  const [technicalPerson, setTechnicalPerson] = useState<string>('');
  const [status, setStatus] = useState<string>('Demo Done');
  const [paymentReceived, setPaymentReceived] = useState<string>('');
  const [agentName, setAgentName] = useState<string>('');
  const [source, setSource] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Load Support-role & Sales-role users & Source metadata from DB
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
          setClientContact(extract10DigitPhone(rec.client_contact));
          setClientType(rec.client_type || '');
          setTechnicalPerson(rec.technical_person || '');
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
    const contactDigits = clientContact.replace(/\D/g, '');
    if (contactDigits.length !== 10) {
      toast.error('Client Contact must be exactly 10 digits (+91)');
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
    if (!startTime || !endTime) {
      toast.error('Demo Time Slot (Start & End Time in AM/PM) is required');
      return;
    }
    if (!technicalPerson.trim()) {
      toast.error('Technical Person (Support Team) is required');
      return;
    }
    if (!status.trim()) {
      toast.error('Status is required');
      return;
    }
    if (paymentReceived.trim() === '' || Number.isNaN(Number(paymentReceived)) || Number(paymentReceived) < 0) {
      toast.error('Payment received is required (enter 0 if unpaid)');
      return;
    }
    if (!agentName.trim()) {
      toast.error('Sales Agent Name is required');
      return;
    }
    if (!source.trim()) {
      toast.error('Source is required');
      return;
    }

    setIsSaving(true);
    try {
      const slotStr = buildTimeSlotString(startTime, endTime);
      const payload = {
        demoDate,
        demoTimeSlot: slotStr,
        clientName: clientName.trim(),
        clientContact: `+91${contactDigits}`,
        clientType: clientType.trim(),
        technicalPerson: technicalPerson.trim(),
        status: status.trim(),
        paymentReceived: Number(paymentReceived),
        agentName: agentName.trim(),
        source: source.trim(),
        notes: notes.trim() || null,
      };

      if (isEditMode && editId) {
        await api.put(`/demos/${editId}`, payload);
        toast.success('Demo updated successfully');
      } else {
        await api.post('/demos', payload);
        toast.success('Demo created successfully');
      }
      let returnUrl = '/demos';
      if (isEditMode) {
        try {
          returnUrl = sessionStorage.getItem('demos_return_url') || '/demos';
        } catch {}
      }
      router.push(returnUrl);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save demo');
    } finally {
      setIsSaving(false);
    }
  };

  // Strictly dynamic CRM role lists (Support role -> Technical Person, Sales role -> Sales Agent Name)
  const techOptions = Array.from(new Set(supportUsers.map((u) => u.name).filter(Boolean)));
  const salesAgentOptions = Array.from(new Set(salesUsers.map((u) => u.name).filter(Boolean)));
  const sourceOptions = Array.from(
    new Set(meta.sources.filter((s) => Boolean(s) && s.trim().toLowerCase() !== 'demo side'))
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 text-xs"
            onClick={() => {
              let returnUrl = '/demos';
              if (isEditMode) {
                try {
                  returnUrl = sessionStorage.getItem('demos_return_url') || '/demos';
                } catch {}
              }
              router.push(returnUrl);
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Demos
          </Button>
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
                  <div className="flex items-center">
                    <span className="h-9 px-2.5 inline-flex items-center rounded-l-md border border-r-0 border-input bg-muted text-xs font-mono font-semibold text-foreground select-none">
                      +91
                    </span>
                    <Input
                      id="client-contact"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      pattern="\d{10}"
                      placeholder="10-digit number"
                      value={clientContact}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 10);
                        setClientContact(digitsOnly);
                      }}
                      className="h-9 text-xs font-mono rounded-l-none"
                      required
                    />
                  </div>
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
                    Demo Time Slot (AM / PM) *
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <TimeAmPmInput
                      id="demo-start-time"
                      value24={startTime}
                      onChange24={setStartTime}
                      placeholder="04:30"
                    />
                    <TimeAmPmInput
                      id="demo-end-time"
                      value24={endTime}
                      onChange24={setEndTime}
                      placeholder="05:30"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="technical-person" className="text-xs font-semibold h-4 flex items-center">
                    Technical Person (Support Team) *
                  </Label>
                  <Select value={technicalPerson} onValueChange={setTechnicalPerson}>
                    <SelectTrigger id="technical-person" className="h-9 text-xs">
                      <SelectValue placeholder="Select Support Executive" />
                    </SelectTrigger>
                    <SelectContent>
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
                    Payment received (₹) *
                  </Label>
                  <Input
                    id="payment-received"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 11799 (enter 0 if unpaid)"
                    value={paymentReceived}
                    onChange={(e) => setPaymentReceived(e.target.value)}
                    className="h-9 text-xs font-mono"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sales-agent-name" className="text-xs font-semibold h-4 flex items-center">
                    Sales Agent Name *
                  </Label>
                  <Select value={agentName} onValueChange={setAgentName}>
                    <SelectTrigger id="sales-agent-name" className="h-9 text-xs">
                      <SelectValue placeholder="Select Sales Agent" />
                    </SelectTrigger>
                    <SelectContent>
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
                    Source *
                  </Label>
                  <Select value={source} onValueChange={setSource}>
                    <SelectTrigger id="demo-source" className="h-9 text-xs">
                      <SelectValue placeholder="Select Source" />
                    </SelectTrigger>
                    <SelectContent>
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
