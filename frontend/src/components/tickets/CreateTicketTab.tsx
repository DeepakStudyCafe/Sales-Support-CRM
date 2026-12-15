"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import {
  Headphones,
  User,
  Phone,
  Mail,
  Building,
  CheckCircle2,
  Search,
  X,
  Sparkles,
  Users,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import api from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

interface CreateTicketTabProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  initialLeadId?: string;
  initialCustomerId?: string;
}

export function CreateTicketTab({
  onSuccess,
  onCancel,
  initialLeadId,
  initialCustomerId,
}: CreateTicketTabProps) {
  const { user: currentUser } = useAuth();
  const [categories, setCategories] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    categoryId: '',
    priority: 'Medium',
    assignedTo: '',
    // User / Contact Details
    customerId: initialCustomerId || '',
    leadId: initialLeadId || '',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    company: '',
  });

  // Autocomplete / Search State
  const [matchedContacts, setMatchedContacts] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedContact, setSelectedContact] = useState<any | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Load Categories & Support Agents
  useEffect(() => {
    async function loadMeta() {
      try {
        const [catRes, userRes] = await Promise.all([
          api.get('/tickets/categories/all').catch(() => ({ data: { success: false, data: [] } })),
          api.get('/users/assignable').catch(() => ({ data: { success: false, data: [] } })),
        ]);
        if (catRes.data?.success && catRes.data.data) setCategories(catRes.data.data);
        if (userRes.data?.success && userRes.data.data) setUsers(userRes.data.data);
      } catch {
        // Ignored
      }
    }
    loadMeta();
  }, []);

  // Pre-populate if initialCustomerId or initialLeadId is provided
  useEffect(() => {
    if (initialCustomerId) {
      api.get(`/customers/${initialCustomerId}`).then((res) => {
        if (res.data?.success && res.data?.data) {
          const cust = res.data.data;
          setFormData((prev) => ({
            ...prev,
            customerId: cust.id,
            customerName: `${cust.first_name} ${cust.last_name || ''}`.trim(),
            customerPhone: cust.phone || '',
            customerEmail: cust.email || '',
            company: cust.company || '',
          }));
          setSelectedContact({
            ...cust,
            contact_type: 'Customer',
          });
        }
      }).catch(() => {});
    } else if (initialLeadId) {
      api.get(`/leads/${initialLeadId}`).then((res) => {
        if (res.data?.success && res.data?.data) {
          const lead = res.data.data;
          setFormData((prev) => ({
            ...prev,
            leadId: lead.id,
            customerId: lead.converted_to_customer_id || '',
            customerName: `${lead.first_name} ${lead.last_name || ''}`.trim(),
            customerPhone: lead.phone || '',
            customerEmail: lead.email || '',
            company: lead.company || '',
          }));
          setSelectedContact({
            ...lead,
            contact_type: lead.converted_to_customer_id ? 'Customer' : 'Lead',
          });
        }
      }).catch(() => {});
    }
  }, [initialCustomerId, initialLeadId]);

  // Handle outside click to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced CRM Contact Lookup
  const triggerLookup = useCallback((query: string) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    const cleanQuery = query.trim();
    if (!cleanQuery || cleanQuery.length < 2) {
      setMatchedContacts([]);
      setShowDropdown(false);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await api.get(`/contact-360?search=${encodeURIComponent(cleanQuery)}`);
        if (res.data?.success && res.data?.data?.matches) {
          setMatchedContacts(res.data.data.matches);
          setShowDropdown(true);
        } else {
          setMatchedContacts([]);
        }
      } catch {
        setMatchedContacts([]);
      } finally {
        setIsSearching(false);
      }
    }, 280);
  }, []);

  // Handle Input Changes with auto-search
  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setFormData((prev) => ({ ...prev, customerPhone: val }));
    if (!selectedContact) {
      triggerLookup(val);
    }
  };

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setFormData((prev) => ({ ...prev, customerEmail: val }));
    if (!selectedContact) {
      triggerLookup(val);
    }
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setFormData((prev) => ({ ...prev, customerName: val }));
    if (!selectedContact && val.length >= 3) {
      triggerLookup(val);
    }
  };

  // Select Matched CRM Contact from Dropdown
  const handleSelectContact = (contact: any) => {
    const fullName = `${contact.first_name || ''} ${contact.last_name || ''}`.trim();
    const isCust = contact.contact_type === 'Customer';

    setFormData((prev) => ({
      ...prev,
      customerName: fullName,
      customerPhone: contact.phone || '',
      customerEmail: contact.email || '',
      company: contact.company || '',
      customerId: isCust ? contact.id : (contact.converted_to_customer_id || ''),
      leadId: !isCust ? contact.id : '',
    }));

    setSelectedContact(contact);
    setShowDropdown(false);
    toast.success(`Linked to CRM ${contact.contact_type}: ${fullName}`);
  };

  // Clear / Unlink Contact
  const handleUnlinkContact = () => {
    setSelectedContact(null);
    setFormData((prev) => ({
      ...prev,
      customerId: '',
      leadId: '',
    }));
    toast.info('Contact unlinked. You can enter new details or pick another contact.');
  };

  // Form Submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.title.trim()) {
      toast.error('Ticket subject / summary is required');
      return;
    }

    if (!formData.customerPhone && !formData.customerName && !formData.customerId && !formData.leadId) {
      toast.error('Please enter customer phone number or customer name');
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.post('/tickets', {
        title: formData.title.trim(),
        description: formData.description.trim() || undefined,
        categoryId: formData.categoryId || undefined,
        priority: formData.priority,
        assignedTo: formData.assignedTo || undefined,
        customerId: formData.customerId || undefined,
        leadId: formData.leadId || undefined,
        customerName: formData.customerName.trim() || undefined,
        customerPhone: formData.customerPhone.trim() || undefined,
        customerEmail: formData.customerEmail.trim() || undefined,
        company: formData.company.trim() || undefined,
      });

      if (res.data?.success) {
        toast.success('Support ticket created successfully and linked to customer profile');
        setFormData({
          title: '',
          description: '',
          categoryId: '',
          priority: 'Medium',
          assignedTo: '',
          customerId: '',
          leadId: '',
          customerName: '',
          customerPhone: '',
          customerEmail: '',
          company: '',
        });
        setSelectedContact(null);
        onSuccess?.();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create ticket');
    } finally {
      setIsLoading(false);
    }
  };

  // Helper for contact initials
  const getInitials = (name?: string) => {
    if (!name || !name.trim()) return 'C';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  return (
    <div className="space-y-6 max-w-4xl py-2">
      <form onSubmit={handleSubmit}>
        <Card className="border border-border/80 bg-card shadow-xs">
          <CardHeader className="border-b border-border/60 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600">
                <Headphones className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-sm font-bold text-foreground">
                  Create Support Ticket
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Log customer inquiry, technical issue, or service request linked to their omnichannel timeline
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            {/* ========================================================================= */}
            {/* SECTION 1: CLIENT / USER INFORMATION (WITH AUTOCOMPLETE DROPDOWN) */}
            {/* ========================================================================= */}
            <div className="p-4 rounded-xl border border-indigo-100 dark:border-indigo-950/60 bg-indigo-50/20 dark:bg-indigo-950/10 space-y-3.5 relative" ref={dropdownRef}>
              {/* Clean Section Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-indigo-100 dark:border-indigo-950/80">
                <div className="flex items-center gap-2">
                  <div className="h-6 w-6 rounded-md bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <User className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-foreground">
                      Client & Contact Information
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      (Auto-detects existing CRM customer or creates a new profile)
                    </span>
                  </div>
                </div>

                {selectedContact && (
                  <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                      Linked {selectedContact.contact_type}: {formData.customerName}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={handleUnlinkContact}
                      className="h-6 px-1.5 text-[10px] text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="Unlink contact"
                    >
                      <X className="h-3 w-3 mr-0.5" /> Unlink
                    </Button>
                  </div>
                )}
              </div>

              {/* Contact Input Fields Container (Relative for Dropdown) */}
              <div className="relative">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Customer Name (First) */}
                  <div className="space-y-1">
                    <Label htmlFor="cust_name" className="text-xs font-semibold flex items-center h-4">
                      Customer Name <span className="text-rose-500 ml-0.5">*</span>
                    </Label>
                    <div className="relative">
                      <User className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground/70 pointer-events-none" />
                      <Input
                        id="cust_name"
                        placeholder="e.g. Rajesh Kumar"
                        value={formData.customerName}
                        onChange={handleNameChange}
                        className="h-8 text-xs bg-background pl-8"
                        required
                      />
                    </div>
                  </div>

                  {/* Phone Number */}
                  <div className="space-y-1">
                    <Label htmlFor="cust_phone" className="text-xs font-semibold flex items-center h-4">
                      Phone Number <span className="text-rose-500 ml-0.5">*</span>
                    </Label>
                    <div className="relative">
                      <Phone className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground/70 pointer-events-none" />
                      <Input
                        id="cust_phone"
                        placeholder="e.g. +91 98765 43210"
                        value={formData.customerPhone}
                        onChange={handlePhoneChange}
                        onFocus={() => {
                          if (matchedContacts.length > 0 && !selectedContact) {
                            setShowDropdown(true);
                          }
                        }}
                        className="h-8 text-xs bg-background pl-8 pr-8"
                        required
                      />
                      {isSearching && (
                        <div className="absolute right-2.5 top-2 pointer-events-none">
                          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Email Address */}
                  <div className="space-y-1">
                    <Label htmlFor="cust_email" className="text-xs font-semibold flex items-center h-4">
                      Email Address
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground/70 pointer-events-none" />
                      <Input
                        id="cust_email"
                        type="email"
                        placeholder="e.g. customer@example.com"
                        value={formData.customerEmail}
                        onChange={handleEmailChange}
                        onFocus={() => {
                          if (matchedContacts.length > 0 && !selectedContact) {
                            setShowDropdown(true);
                          }
                        }}
                        className="h-8 text-xs bg-background pl-8"
                      />
                    </div>
                  </div>

                  {/* Company Name */}
                  <div className="space-y-1">
                    <Label htmlFor="cust_company" className="text-xs font-semibold flex items-center h-4">
                      Company / Organization (Optional)
                    </Label>
                    <div className="relative">
                      <Building className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground/70 pointer-events-none" />
                      <Input
                        id="cust_company"
                        placeholder="e.g. Acme Technologies Pvt Ltd"
                        value={formData.company}
                        onChange={(e) => setFormData((prev) => ({ ...prev, company: e.target.value }))}
                        className="h-8 text-xs bg-background pl-8"
                      />
                    </div>
                  </div>
                </div>

                {/* FLOATING AUTO-SUGGEST DROPDOWN (Directly below inputs) */}
                {showDropdown && matchedContacts.length > 0 && !selectedContact && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-border shadow-2xl bg-card overflow-hidden animate-in fade-in-50 slide-in-from-top-1">
                    <div className="p-2 px-3 border-b border-border/60 bg-muted/40 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-foreground flex items-center gap-1.5">
                        <Sparkles className="h-3 w-3 text-indigo-600" />
                        Matching CRM Contacts ({matchedContacts.length} found)
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Click to auto-fill & link history timeline
                      </span>
                    </div>

                    <div className="max-h-56 overflow-y-auto divide-y divide-border/40">
                      {matchedContacts.map((contact) => {
                        const fullName = `${contact.first_name || ''} ${contact.last_name || ''}`.trim();
                        const isCustomer = contact.contact_type === 'Customer';
                        const initials = getInitials(fullName);

                        return (
                          <button
                            key={`${contact.contact_type}-${contact.id}`}
                            type="button"
                            onClick={() => handleSelectContact(contact)}
                            className="w-full text-left p-2.5 px-3.5 hover:bg-muted/60 transition-colors flex items-center justify-between gap-3 group"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="h-7 w-7 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center text-[10px] font-bold shrink-0">
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                                    {fullName}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                                      isCustomer
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    }`}
                                  >
                                    {contact.contact_type || 'Lead'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] text-muted-foreground pt-0.5">
                                  <span className="flex items-center gap-1 font-mono">
                                    <Phone className="h-3 w-3 text-muted-foreground/60" /> {contact.phone}
                                  </span>
                                  {contact.email && (
                                    <span className="flex items-center gap-1 truncate max-w-[160px]">
                                      <Mail className="h-3 w-3 text-muted-foreground/60" /> {contact.email}
                                    </span>
                                  )}
                                  {contact.company && (
                                    <span className="flex items-center gap-1 truncate max-w-[120px]">
                                      <Building className="h-3 w-3 text-muted-foreground/60" /> {contact.company}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 text-xs font-semibold text-primary opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                              Link <CheckCircle2 className="h-3.5 w-3.5" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Status Hint (Stable fixed min-height to prevent layout shifts) */}
              <div className="min-h-[18px] text-[11px] text-muted-foreground flex items-center">
                {selectedContact ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    All prior sales conversations, calling audio records, and support tickets for this contact will be unified on their Contact 360 timeline.
                  </span>
                ) : formData.customerPhone && matchedContacts.length === 0 && !isSearching ? (
                  <span className="text-slate-500 flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                    New Contact: Creating this ticket will automatically register a new Customer record so their complete lifecycle timeline begins here.
                  </span>
                ) : null}
              </div>
            </div>

            {/* ========================================================================= */}
            {/* SECTION 2: CATEGORY, PRIORITY, ASSIGNMENT & TICKET SUMMARY */}
            {/* ========================================================================= */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* Category */}
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Category</Label>
                <Select
                  value={formData.categoryId}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, categoryId: val }))}
                >
                  <SelectTrigger className="h-8 text-xs">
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

              {/* Priority */}
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Priority / Urgency</Label>
                <Select
                  value={formData.priority}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, priority: val }))}
                >
                  <SelectTrigger className="h-8 text-xs">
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

              {/* Assigned Executive / Solve Myself */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs font-semibold">Assign Support Executive</Label>
                  {currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, assignedTo: currentUser.id }))}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded border transition-colors ${
                        formData.assignedTo === currentUser.id
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                      }`}
                    >
                      Solve Myself
                    </button>
                  )}
                </div>
                <Select
                  value={formData.assignedTo}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, assignedTo: val }))}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Solve myself or assign..." />
                  </SelectTrigger>
                  <SelectContent>
                    {currentUser?.id && (
                      <SelectItem value={currentUser.id} className="text-xs font-semibold text-indigo-600">
                        Assign to Myself ({currentUser.fullName || currentUser.firstName || 'Me'} - I will solve)
                      </SelectItem>
                    )}
                    {users
                      .filter((u) => u.id !== currentUser?.id)
                      .map((u) => (
                        <SelectItem key={u.id} value={u.id} className="text-xs">
                          {u.first_name} {u.last_name} ({u.role_name || 'Agent'})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket_title" className="text-xs font-semibold">
                Ticket Subject / Summary <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="ticket_title"
                placeholder="e.g. Payment gateway failure on order checkout"
                value={formData.title}
                onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                className="h-8 text-xs bg-background"
                required
              />
            </div>

            {/* Issue Description */}
            <div className="space-y-1.5">
              <Label htmlFor="ticket_desc" className="text-xs font-semibold">
                Issue Details & Customer Requirements
              </Label>
              <Textarea
                id="ticket_desc"
                placeholder="Describe the issue, troubleshooting steps, and customer expectations..."
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                rows={3}
                className="text-xs resize-none bg-background"
              />
            </div>
          </CardContent>

          <CardFooter className="flex justify-end gap-2.5 border-t border-border/60 p-3.5 bg-muted/20">
            {onCancel && (
              <Button variant="outline" type="button" onClick={onCancel} className="h-8 text-xs">
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              disabled={isLoading}
              className="h-8 px-5 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs gap-1.5"
            >
              {isLoading ? (
                <>
                  <LoadingSpinner size="sm" /> Creating Ticket...
                </>
              ) : (
                <>
                  <Headphones className="h-3.5 w-3.5" /> Create Ticket & Link History
                </>
              )}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
