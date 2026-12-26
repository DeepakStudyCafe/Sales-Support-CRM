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
import { ArrowLeft, Save, Rocket } from 'lucide-react';

const STATUS_SUGGESTIONS = [
  'Pending',
  'In Progress',
  'Testing',
  'Done',
  'Done By Anas',
  'done 10 limit',
  'On Hold',
  'Blocked',
];

const PRIORITY_OPTIONS = ['Low', 'Medium', 'High', 'Urgent', 'Critical'];

function FutureUpdateFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');
  const isEditMode = Boolean(editId);

  const [isLoadingRecord, setIsLoadingRecord] = useState<boolean>(isEditMode);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [meta, setMeta] = useState<{
    statuses: string[];
    websites: string[];
    crmUsers: string[];
  }>({
    statuses: [],
    websites: [],
    crmUsers: [],
  });

  // Form fields (S No. auto-assigned on server)
  const [toolName, setToolName] = useState<string>('');
  const [status, setStatus] = useState<string>('Pending');
  const [website, setWebsite] = useState<string>('');
  const [assignedToName, setAssignedToName] = useState<string>('none');
  const [priority, setPriority] = useState<string>('none');
  const [notes, setNotes] = useState<string>('');

  // Load metadata suggestions & active CRM users
  useEffect(() => {
    api
      .get('/future-updates/meta')
      .then((res) => {
        if (res.data?.success && res.data?.data) {
          const d = res.data.data;
          setMeta({
            statuses: Array.isArray(d.statuses) ? d.statuses : [],
            websites: Array.isArray(d.websites) ? d.websites : [],
            crmUsers: Array.isArray(d.crmUsers)
              ? d.crmUsers
              : Array.isArray(d.assignedNames)
              ? d.assignedNames
              : [],
          });
        }
      })
      .catch(() => {});
  }, []);

  // Load existing record when editing via /future-updates/create?id=<id>
  useEffect(() => {
    if (!editId) {
      setIsLoadingRecord(false);
      return;
    }
    setIsLoadingRecord(true);
    api
      .get(`/future-updates/${editId}`)
      .then((res) => {
        if (res.data?.success && res.data?.data) {
          const rec = res.data.data;
          setToolName(rec.tool_name || '');
          setStatus(rec.status || 'Pending');
          setWebsite(rec.website || '');
          setAssignedToName(rec.assigned_to_name || 'none');
          setPriority(rec.priority || 'none');
          setNotes(rec.notes || '');
        }
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.message || 'Failed to load Future Update record');
      })
      .finally(() => {
        setIsLoadingRecord(false);
      });
  }, [editId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toolName.trim()) {
      toast.error('Tools to be added is required');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        toolName: toolName.trim(),
        status: status.trim() || 'Pending',
        website: website.trim() || null,
        assignedToName: assignedToName && assignedToName !== 'none' ? assignedToName.trim() : null,
        priority: priority && priority !== 'none' ? priority : null,
        notes: notes.trim() || null,
      };

      if (isEditMode && editId) {
        await api.put(`/future-updates/${editId}`, payload);
        toast.success('Future Update saved successfully');
      } else {
        await api.post('/future-updates', payload);
        toast.success('Future Update created successfully');
      }
      let returnUrl = '/future-updates';
      if (isEditMode) {
        try {
          returnUrl = sessionStorage.getItem('future_updates_return_url') || '/future-updates';
        } catch {}
      }
      router.push(returnUrl);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save Future Update');
    } finally {
      setIsSaving(false);
    }
  };

  const mergedStatuses = Array.from(new Set([...STATUS_SUGGESTIONS, ...meta.statuses, status].filter(Boolean)));
  const mergedPriorities = Array.from(
    new Set([...PRIORITY_OPTIONS, ...(priority && priority !== 'none' ? [priority] : [])])
  );
  const mergedUsers = Array.from(
    new Set([...meta.crmUsers, ...(assignedToName && assignedToName !== 'none' ? [assignedToName] : [])].filter(Boolean))
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEditMode ? 'Edit Future Update' : 'Add Future Update'}
        subtitle={
          isEditMode
            ? 'Update tool feature details, website, assignee, priority, and release status'
            : 'Add a new tool enhancement or website feature to the Future Updates roadmap'
        }
        breadcrumbs={[
          { label: 'Future Updates', href: '/future-updates' },
          { label: isEditMode ? 'Edit Update' : 'Add Update' },
        ]}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 text-xs"
            onClick={() => {
              let returnUrl = '/future-updates';
              if (isEditMode) {
                try {
                  returnUrl = sessionStorage.getItem('future_updates_return_url') || '/future-updates';
                } catch {}
              }
              router.push(returnUrl);
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Updates
          </Button>
        }
      />

      <Card className="max-w-3xl border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <CardHeader className="px-6 py-4 border-b border-border/60 flex flex-row items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center text-indigo-600">
              <Rocket className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold text-foreground">
                Future Update Details
              </CardTitle>
              <CardDescription className="text-[11px] text-muted-foreground">
                Matches Excel columns: S No., Tools to be added, Status, Website, Assigned to, Priority
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-7 sm:p-8">
          {isLoadingRecord ? (
            <div className="py-16 flex justify-center">
              <LoadingSpinner text="Loading update details..." />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-7">
              {/* Row 1: Status, Priority, Assigned to */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div className="space-y-1.5">
                  <Label htmlFor="fu-status" className="text-xs font-semibold h-4 flex items-center">
                    Status *
                  </Label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger id="fu-status" className="h-9 text-xs">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      {mergedStatuses.map((st) => (
                        <SelectItem key={st} value={st}>
                          {st}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="fu-priority" className="text-xs font-semibold h-4 flex items-center">
                    Priority
                  </Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger id="fu-priority" className="h-9 text-xs">
                      <SelectValue placeholder="Select priority" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None / Blank</SelectItem>
                      {mergedPriorities.map((pr) => (
                        <SelectItem key={pr} value={pr}>
                          {pr}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="fu-assigned" className="text-xs font-semibold h-4 flex items-center">
                    Assigned to
                  </Label>
                  <Select value={assignedToName} onValueChange={setAssignedToName}>
                    <SelectTrigger id="fu-assigned" className="h-9 text-xs">
                      <SelectValue placeholder="Select user" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unassigned</SelectItem>
                      {mergedUsers.map((uName) => (
                        <SelectItem key={uName} value={uName}>
                          {uName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 2: Website */}
              <div className="space-y-1.5">
                <Label htmlFor="fu-website" className="text-xs font-semibold h-4 flex items-center">
                  Website
                </Label>
                <Input
                  id="fu-website"
                  list="fu-website-list"
                  placeholder="e.g. automationcafe tool, automationcafe dashboard"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className="h-9 text-xs"
                />
                <datalist id="fu-website-list">
                  {Array.from(new Set(['automationcafe tool', 'automationcafe dashboard', ...meta.websites])).map((w) => (
                    <option key={w} value={w} />
                  ))}
                </datalist>
              </div>

              {/* Tools to be added */}
              <div className="space-y-1.5">
                <Label htmlFor="fu-tool" className="text-xs font-semibold">
                  Tools to be added *
                </Label>
                <Textarea
                  id="fu-tool"
                  rows={4}
                  placeholder="e.g. GSTR 2A downloader / Add excel import feature in automationcafe.in..."
                  value={toolName}
                  onChange={(e) => setToolName(e.target.value)}
                  className="text-xs min-h-[100px]"
                  required
                />
              </div>

              {/* Optional Internal Notes */}
              <div className="space-y-1.5">
                <Label htmlFor="fu-notes" className="text-xs font-semibold">
                  Notes / Remarks (Optional)
                </Label>
                <Textarea
                  id="fu-notes"
                  rows={4}
                  placeholder="Optional implementation details, test notes, or deployment remarks..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="text-xs min-h-[110px]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/60">
                <Link href="/future-updates">
                  <Button type="button" variant="outline" size="sm" className="h-9 text-xs">
                    Cancel
                  </Button>
                </Link>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSaving}
                  className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Save className="h-3.5 w-3.5" />
                  {isSaving ? 'Saving...' : isEditMode ? 'Update Record' : 'Save Update'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CreateFutureUpdatePage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex justify-center">
          <LoadingSpinner text="Loading form..." />
        </div>
      }
    >
      <FutureUpdateFormInner />
    </Suspense>
  );
}
