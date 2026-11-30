"use client";

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Headphones, Plus } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

interface CreateTicketTabProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  initialLeadId?: string;
  initialCustomerId?: string;
}

export function CreateTicketTab({ onSuccess, onCancel, initialLeadId, initialCustomerId }: CreateTicketTabProps) {
  const [categories, setCategories] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    categoryId: '',
    priority: 'Medium',
    customerId: initialCustomerId || '',
    leadId: initialLeadId || '',
    assignedTo: '',
  });

  useEffect(() => {
    async function loadMeta() {
      try {
        const [catRes, userRes, custRes, leadRes] = await Promise.all([
          api.get('/tickets/categories/all').catch(() => ({ data: { success: false, data: [] } })),
          api.get('/users?limit=100').catch(() => ({ data: { success: false, data: [] } })),
          api.get('/customers?limit=100').catch(() => ({ data: { success: false, data: [] } })),
          api.get('/leads?limit=100').catch(() => ({ data: { success: false, data: [] } })),
        ]);
        if (catRes.data?.success && catRes.data.data) setCategories(catRes.data.data);
        if (userRes.data?.success && userRes.data.data) setUsers(userRes.data.data);
        if (custRes.data?.success && custRes.data.data) setCustomers(custRes.data.data);
        if (leadRes.data?.success && leadRes.data.data) setLeads(leadRes.data.data);
      } catch {
        // Ignored
      }
    }
    loadMeta();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      toast.error('Ticket subject / title is required');
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.post('/tickets', {
        title: formData.title.trim(),
        description: formData.description.trim() || undefined,
        categoryId: formData.categoryId || undefined,
        priority: formData.priority,
        customerId: formData.customerId || undefined,
        leadId: formData.leadId || undefined,
        assignedTo: formData.assignedTo || undefined,
      });

      if (res.data?.success) {
        toast.success('Support ticket created successfully');
        setFormData({
          title: '',
          description: '',
          categoryId: '',
          priority: 'Medium',
          customerId: '',
          leadId: '',
          assignedTo: '',
        });
        onSuccess?.();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create ticket');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto py-2">
      <form onSubmit={handleSubmit}>
        <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <Headphones className="h-5 w-5 text-indigo-600" />
              <div>
                <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Create Support Ticket
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Log customer incident, service request, billing issue, or technical inquiry
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            <div className="space-y-1.5">
              <Label htmlFor="ticket_title" className="text-xs font-semibold">
                Ticket Subject / Summary <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="ticket_title"
                placeholder="e.g. Payment gateway failure on order checkout"
                value={formData.title}
                onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                className="h-9 text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Category</Label>
                <Select
                  value={formData.categoryId}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, categoryId: val }))}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Priority / Urgency</Label>
                <Select
                  value={formData.priority}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, priority: val }))}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Low" className="text-xs">Low</SelectItem>
                    <SelectItem value="Medium" className="text-xs">Medium</SelectItem>
                    <SelectItem value="High" className="text-xs">High</SelectItem>
                    <SelectItem value="Urgent" className="text-xs">Urgent</SelectItem>
                    <SelectItem value="Critical" className="text-xs">Critical (SLA Emergency)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Associated Customer</Label>
                <Select
                  value={formData.customerId}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, customerId: val }))}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Customer (Optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.first_name} {c.last_name || ''} ({c.phone || c.email})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Associated Lead</Label>
                <Select
                  value={formData.leadId}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, leadId: val }))}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Lead (Optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    {leads.map((l) => (
                      <SelectItem key={l.id} value={l.id} className="text-xs">
                        {l.first_name} {l.last_name || ''} ({l.phone})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Assign Support Executive</Label>
              <Select
                value={formData.assignedTo}
                onValueChange={(val) => setFormData((prev) => ({ ...prev, assignedTo: val }))}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Assign to an agent..." />
                </SelectTrigger>
                <SelectContent>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id} className="text-xs">
                      {u.first_name} {u.last_name} ({u.role_name || 'Agent'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket_desc" className="text-xs font-semibold">Issue Details & Customer Requirements</Label>
              <Textarea
                id="ticket_desc"
                placeholder="Describe the issue, troubleshooting steps, and customer expectations..."
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                rows={4}
                className="text-xs"
              />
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
              {isLoading ? 'Creating Ticket...' : 'Create Ticket'}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
