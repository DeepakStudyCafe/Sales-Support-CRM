"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { Plus, FileText, Trash2, AlertTriangle, RefreshCw } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
}

const QUOTE_STATUSES = ['Draft', 'Sent', 'Approved', 'Accepted', 'Rejected', 'Expired'];

export default function QuotationsPage() {
  const [quotations, setQuotations] = useState<any[]>([]);
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(10, 'limit');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [taxRate, setTaxRate] = useState('18');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<LineItem[]>([
    { description: '', quantity: 1, unit_price: 0, discount_percent: 0 },
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchQuotations = useCallback(async (opts?: { silent?: boolean }) => {
    if (!urlReady) return;
    if (!opts?.silent) {
      setIsLoading(true);
    }
    setLoadError(null);
    try {
      const res = await api.get('/quotations', {
        params: {
          page: pagination.page,
          limit: pagination.limit,
          status: statusFilter !== 'all' ? statusFilter : undefined,
          search: searchQuery || undefined,
        },
      });
      if (res.data?.success) {
        setQuotations(res.data.data || []);
        if (res.data.pagination) applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to load quotations';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      if (!opts?.silent) {
        setIsLoading(false);
      }
    }
  }, [urlReady, pagination.page, pagination.limit, statusFilter, searchQuery, applyServerPagination]);

  useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  const loadReferenceEntities = useCallback(async () => {
    try {
      const [custRes, oppRes] = await Promise.all([
        api.get('/customers', { params: { limit: 100 } }),
        api.get('/opportunities', { params: { limit: 100 } }),
      ]);
      setCustomers(custRes.data?.data || []);
      setOpportunities(oppRes.data?.data || []);
    } catch {
      toast.error('Failed to load customers or opportunities for quotation linking');
    }
  }, []);

  const openCreateModal = () => {
    setCreateOpen(true);
    if (customers.length === 0 && opportunities.length === 0) {
      loadReferenceEntities();
    }
  };

  const updateItem = (idx: number, patch: Partial<LineItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const subtotalPreview = items.reduce((acc, it) => {
    const gross = Number(it.quantity || 0) * Number(it.unit_price || 0);
    return acc + gross * (1 - Number(it.discount_percent || 0) / 100);
  }, 0);
  const taxPreview = subtotalPreview * (Number(taxRate || 0) / 100);
  const totalPreview = subtotalPreview + taxPreview;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId && !opportunityId) {
      toast.error('Please select either a Customer or an Opportunity');
      return;
    }
    const cleanItems = items
      .filter((it) => it.description.trim() && it.quantity > 0)
      .map((it) => ({
        description: it.description.trim(),
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
        discount_percent: Number(it.discount_percent || 0),
      }));

    if (cleanItems.length === 0) {
      toast.error('Please enter at least one valid line item');
      return;
    }

    setIsSubmitting(true);
    try {
      await api.post('/quotations', {
        customerId: customerId || undefined,
        opportunityId: opportunityId || undefined,
        items: cleanItems,
        taxRate: Number(taxRate || 0),
        validUntil: validUntil || undefined,
        notes: notes.trim() || undefined,
        status: 'Draft',
      });
      toast.success('Quotation created successfully');
      setCreateOpen(false);
      setCustomerId('');
      setOpportunityId('');
      setValidUntil('');
      setNotes('');
      setItems([{ description: '', quantity: 1, unit_price: 0, discount_percent: 0 }]);
      fetchQuotations({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create quotation');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await api.patch(`/quotations/${id}/status`, { status });
      toast.success(`Quotation status updated to ${status}`);
      fetchQuotations({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/quotations/${id}`);
      toast.success('Quotation deleted');
      fetchQuotations({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete quotation');
    }
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'quote_number',
      header: 'Quote #',
      render: (q) => (
        <div className="flex items-center gap-2 font-mono font-semibold text-primary">
          <FileText className="h-3.5 w-3.5" />
          <span>{q.quote_number}</span>
        </div>
      ),
    },
    {
      key: 'customer_name',
      header: 'Customer / Opportunity',
      render: (q) => (
        <div className="flex flex-col">
          <span className="font-medium text-sm">{q.customer_name || q.opportunity_title || '—'}</span>
          {q.customer_company && (
            <span className="text-[11px] text-muted-foreground">{q.customer_company}</span>
          )}
          {q.customer_name && q.opportunity_title && (
            <span className="text-[11px] text-muted-foreground">Deal: {q.opportunity_title}</span>
          )}
        </div>
      ),
    },
    {
      key: 'total_value',
      header: 'Total Value',
      render: (q) => (
        <div className="flex flex-col">
          <span className="font-bold text-foreground">{formatCurrency(Number(q.total_value || 0))}</span>
          <span className="text-[10px] text-muted-foreground">
            Subtotal {formatCurrency(Number(q.subtotal || 0))} + Tax {formatCurrency(Number(q.tax_amount || 0))}
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (q) => (
        <Select value={q.status || 'Draft'} onValueChange={(val) => handleStatusChange(q.id, val)}>
          <SelectTrigger className="w-[120px] h-7 text-xs">
            <StatusBadge status={q.status || 'Draft'} />
          </SelectTrigger>
          <SelectContent>
            {QUOTE_STATUSES.map((s) => (
              <SelectItem key={s} value={s} className="text-xs">{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ),
    },
    {
      key: 'valid_until',
      header: 'Valid Until',
      render: (q) => (q.valid_until ? formatDate(q.valid_until) : '—'),
    },
    {
      key: 'actions',
      header: '',
      render: (q) => (
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-destructive hover:text-destructive"
          onClick={() => handleDelete(q.id)}
          title="Delete quotation"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quotations & Proposals"
        subtitle="Manage business quotations and approvals"
        breadcrumbs={[
          { label: 'Sales', href: '/leads' },
          { label: 'Quotations' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => fetchQuotations()} disabled={isLoading}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={openCreateModal}>
              <Plus className="h-4 w-4 mr-1.5" /> New Quotation
            </Button>
          </div>
        }
      />

      {loadError && (
        <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => fetchQuotations()}>Retry</Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search quote #, customer, or deal..."
          className="max-w-xs h-9 text-xs"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setPagination((p) => ({ ...p, page: 1 }));
          }}
        />
        <Select
          value={statusFilter}
          onValueChange={(v) => {
            setStatusFilter(v);
            setPagination((p) => ({ ...p, page: 1 }));
          }}
        >
          <SelectTrigger className="w-[150px] h-9 text-xs">
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {QUOTE_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <DataTable
        columns={columns}
        data={quotations}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Quotation</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4 py-2">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Customer</Label>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select customer..." />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.first_name} {c.last_name || ''} {c.company ? `(${c.company})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Opportunity (Optional)</Label>
                <Select value={opportunityId} onValueChange={setOpportunityId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Link to deal..." />
                  </SelectTrigger>
                  <SelectContent>
                    {opportunities.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Line Items</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      { description: '', quantity: 1, unit_price: 0, discount_percent: 0 },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add Item
                </Button>
              </div>
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end p-2 border rounded-lg">
                  <div className="col-span-5">
                    <Label className="text-[11px]">Description</Label>
                    <Input
                      required
                      placeholder="Product / Service"
                      value={item.description}
                      onChange={(e) => updateItem(idx, { description: e.target.value })}
                    />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">Qty</Label>
                    <Input
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-span-3">
                    <Label className="text-[11px]">Unit Price</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={item.unit_price}
                      onChange={(e) => updateItem(idx, { unit_price: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-span-2 flex items-center gap-1">
                    <div className="flex-1">
                      <Label className="text-[11px]">Disc %</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={item.discount_percent}
                        onChange={(e) => updateItem(idx, { discount_percent: Number(e.target.value) })}
                      />
                    </div>
                    {items.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-8 text-destructive mt-4"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Tax Rate (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Valid Until</Label>
                <Input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes & Terms</Label>
              <Textarea
                rows={2}
                placeholder="Payment terms or delivery conditions..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="p-3 rounded-lg bg-muted/40 flex justify-between text-xs font-medium">
              <span>Subtotal: {formatCurrency(subtotalPreview)}</span>
              <span>Tax: {formatCurrency(taxPreview)}</span>
              <span className="font-bold text-primary">Total: {formatCurrency(totalPreview)}</span>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Creating...' : 'Create Quotation'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
