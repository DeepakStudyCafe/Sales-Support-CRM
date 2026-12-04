"use client";

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { AlertCircle, CheckCircle2, UserPlus, Sparkles } from 'lucide-react';
import { leadService } from '@/services/lead.service';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

interface AddLeadTabProps {
  onSuccess?: () => void;
  onCancel?: () => void;
}

export function AddLeadTab({ onSuccess, onCancel }: AddLeadTabProps) {
  const [sources, setSources] = useState<{ id: string; name: string }[]>([]);
  const [users, setUsers] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [duplicateLead, setDuplicateLead] = useState<any>(null);

  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    alt_phone: '',
    email: '',
    company: '',
    source_id: '',
    status: 'New',
    priority: 'Medium',
    assigned_to: '',
    city: '',
    state: '',
    country: 'India',
    notes: '',
  });

  useEffect(() => {
    async function loadDropdowns() {
      try {
        const [srcRes, userRes] = await Promise.all([
          leadService.getSources(),
          api.get('/users/assignable'),
        ]);
        if (srcRes.data?.success && srcRes.data.data) {
          setSources(srcRes.data.data);
        }
        if (userRes.data?.success && userRes.data.data) {
          setUsers(userRes.data.data);
        }
      } catch {
        // Ignored
      }
    }
    loadDropdowns();
  }, []);

  const handleChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (duplicateLead && (field === 'phone' || field === 'email')) {
      setDuplicateLead(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent, skipDuplicate = false) => {
    e.preventDefault();
    if (!formData.first_name || !formData.phone) {
      toast.error('First name and primary phone number are mandatory');
      return;
    }

    setIsLoading(true);
    setDuplicateLead(null);

    try {
      const payload: any = {
        ...formData,
        source_id: formData.source_id || undefined,
        assigned_to: formData.assigned_to || undefined,
        skipDuplicateCheck: skipDuplicate,
      };

      const res = await api.post('/leads', payload);

      if (res.data?.success) {
        if (res.data.data?.duplicate) {
          setDuplicateLead(res.data.data.existingLead);
          toast.warning('Duplicate lead detected with matching phone or email');
        } else {
          toast.success('Lead created successfully');
          setFormData({
            first_name: '',
            last_name: '',
            phone: '',
            alt_phone: '',
            email: '',
            company: '',
            source_id: '',
            status: 'New',
            priority: 'Medium',
            assigned_to: '',
            city: '',
            state: '',
            country: 'India',
            notes: '',
          });
          onSuccess?.();
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create lead');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto py-2">
      {duplicateLead && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <h4 className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                Potential Duplicate Lead Record Found
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                A lead with the same phone ({duplicateLead.phone}) or email ({duplicateLead.email})
                already exists: <strong>{duplicateLead.first_name} {duplicateLead.last_name}</strong>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1 pl-7">
            <Link href={`/contact-360?id=${duplicateLead.id}`}>
              <Button size="sm" variant="outline" className="text-xs h-8">
                View Client 360° Profile
              </Button>
            </Link>
            <Button
              size="sm"
              variant="default"
              className="text-xs h-8"
              onClick={(e) => handleSubmit(e, true)}
              disabled={isLoading}
            >
              Save Anyway (Ignore Duplicate)
            </Button>
          </div>
        </div>
      )}

      <form onSubmit={(e) => handleSubmit(e, false)}>
        <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-indigo-600" />
              <div>
                <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Add New Lead Record
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Capture prospect contact details, origin source, and immediate executive assignment
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            {/* Name Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="first_name" className="text-xs font-semibold">
                  First Name <span className="text-rose-500">*</span>
                </Label>
                <Input
                  id="first_name"
                  placeholder="e.g. Rahul"
                  value={formData.first_name}
                  onChange={(e) => handleChange('first_name', e.target.value)}
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="last_name" className="text-xs font-semibold">
                  Last Name
                </Label>
                <Input
                  id="last_name"
                  placeholder="e.g. Sharma"
                  value={formData.last_name}
                  onChange={(e) => handleChange('last_name', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Phone & Alt Phone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="phone" className="text-xs font-semibold">
                  Primary Phone Number <span className="text-rose-500">*</span>
                </Label>
                <Input
                  id="phone"
                  placeholder="e.g. +91 9876543210"
                  value={formData.phone}
                  onChange={(e) => handleChange('phone', e.target.value)}
                  className="h-9 text-xs font-mono"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="alt_phone" className="text-xs font-semibold">
                  Alternate Phone
                </Label>
                <Input
                  id="alt_phone"
                  placeholder="e.g. +91 9876543211"
                  value={formData.alt_phone}
                  onChange={(e) => handleChange('alt_phone', e.target.value)}
                  className="h-9 text-xs font-mono"
                />
              </div>
            </div>

            {/* Email & Company */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold">
                  Email Address
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="rahul@example.com"
                  value={formData.email}
                  onChange={(e) => handleChange('email', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="company" className="text-xs font-semibold">
                  Company / Organization
                </Label>
                <Input
                  id="company"
                  placeholder="e.g. Acme Corp India"
                  value={formData.company}
                  onChange={(e) => handleChange('company', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Pipeline & Assignment Section */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Sales Pipeline & Assignment
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Lead Source</Label>
                  <Select
                    value={formData.source_id}
                    onValueChange={(val) => handleChange('source_id', val)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Select Source" />
                    </SelectTrigger>
                    <SelectContent>
                      {sources.map((s) => (
                        <SelectItem key={s.id} value={s.id} className="text-xs">
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Lead Status</Label>
                  <Select
                    value={formData.status}
                    onValueChange={(val) => handleChange('status', val)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="New" className="text-xs">New</SelectItem>
                      <SelectItem value="Assigned" className="text-xs">Assigned</SelectItem>
                      <SelectItem value="Contacted" className="text-xs">Contacted</SelectItem>
                      <SelectItem value="Interested" className="text-xs">Interested</SelectItem>
                      <SelectItem value="Follow-up" className="text-xs">Follow-up</SelectItem>
                      <SelectItem value="Qualified" className="text-xs">Qualified</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Priority</Label>
                  <Select
                    value={formData.priority}
                    onValueChange={(val) => handleChange('priority', val)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Low" className="text-xs">Low</SelectItem>
                      <SelectItem value="Medium" className="text-xs">Medium</SelectItem>
                      <SelectItem value="High" className="text-xs">High</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Assigned Sales Executive</Label>
                  <Select
                    value={formData.assigned_to}
                    onValueChange={(val) => handleChange('assigned_to', val)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Assign to an employee..." />
                    </SelectTrigger>
                    <SelectContent>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id} className="text-xs">
                          {u.first_name} {u.last_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="city" className="text-xs font-semibold">City / Region</Label>
                  <Input
                    id="city"
                    placeholder="e.g. Mumbai, Maharashtra"
                    value={formData.city}
                    onChange={(e) => handleChange('city', e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Notes */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="notes" className="text-xs font-semibold">Initial Requirements & Notes</Label>
                <Textarea
                  id="notes"
                  placeholder="Record customer's inquiry requirements, budget, or discussion notes..."
                  value={formData.notes}
                  onChange={(e) => handleChange('notes', e.target.value)}
                  rows={3}
                  className="text-xs"
                />
              </div>
            </div>
          </CardContent>

          <CardFooter className="flex justify-end gap-2.5 border-t border-slate-100 dark:border-slate-800 p-4 bg-slate-50/50 dark:bg-slate-900/40">
            {onCancel && (
              <Button variant="outline" type="button" onClick={onCancel} className="h-9 text-xs">
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              disabled={isLoading}
              className="h-9 px-5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs"
            >
              {isLoading ? 'Saving Lead...' : 'Save Lead Record'}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
