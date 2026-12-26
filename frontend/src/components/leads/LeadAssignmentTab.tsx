"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { PaginationMeta } from '@/types/api';
import api from '@/services/api';
import { toast } from 'sonner';
import { UserCheck, Users, ArrowRightLeft, CheckCircle2, AlertCircle, X, Shield, Phone, Building, UserPlus } from 'lucide-react';
import Link from 'next/link';

export function LeadAssignmentTab() {
  const [leads, setLeads] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [filterTab, setFilterTab] = useState<'all' | 'unassigned' | 'assigned'>('all');
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Assign Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [targetAgent, setTargetAgent] = useState('');
  const [assignmentReason, setAssignmentReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchLeads = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: any = {
        page: pagination.page,
        limit: pagination.limit,
      };
      if (selectedAgentFilter !== 'all') {
        params.assignedTo = selectedAgentFilter;
      }
      const res = await api.get('/leads', { params });
      if (res.data?.success && res.data.data) {
        setLeads(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch {
      toast.error('Failed to load leads list');
    } finally {
      setIsLoading(false);
    }
  }, [pagination.page, pagination.limit, selectedAgentFilter]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    async function loadAgents() {
      try {
        const res = await api.get('/users/assignable').catch(() => api.get('/users?limit=100&isActive=true'));
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setUsers(res.data.data);
        }
      } catch (err: any) {
        console.error('Failed to load agents list', err);
      }
    }
    loadAgents();
  }, []);

  // Filter leads based on active tab
  const filteredLeads = useMemo(() => {
    if (filterTab === 'unassigned') {
      return leads.filter((l) => !l.assigned_to);
    }
    if (filterTab === 'assigned') {
      return leads.filter((l) => !!l.assigned_to);
    }
    return leads;
  }, [leads, filterTab]);

  // Selected lead records
  const selectedLeadObjects = useMemo(() => {
    return leads.filter((l) => selectedIds.includes(String(l.id)));
  }, [leads, selectedIds]);

  // Dynamic team/role options derived from live assignable users
  const teamFilterOptions = useMemo(() => {
    const set = new Set<string>();
    users.forEach((u) => {
      const label = u.team_name || u.role_name;
      if (label) set.add(label);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [users]);

  // Filtered users for assignment
  const filteredAssignableUsers = useMemo(() => {
    if (roleFilter === 'all') return users;
    return users.filter((u) => (u.team_name || u.role_name) === roleFilter);
  }, [users, roleFilter]);

  const handleBulkAssign = async () => {
    if (!targetAgent) {
      toast.error('Please select an agent to assign these leads to');
      return;
    }
    if (selectedIds.length === 0) {
      toast.error('Please select at least one lead');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post('/leads/bulk-assign', {
        leadIds: selectedIds,
        assignedTo: targetAgent,
      });

      if (res.data?.success) {
        const targetObj = users.find((u) => u.id === targetAgent);
        const agentName = targetObj ? `${targetObj.first_name} ${targetObj.last_name}` : 'selected agent';
        toast.success(`Successfully assigned ${selectedIds.length} lead(s) to ${agentName}`);
        setAssignModalOpen(false);
        setSelectedIds([]);
        setTargetAgent('');
        setAssignmentReason('');
        fetchLeads();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to assign leads');
    } finally {
      setIsSubmitting(false);
    }
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'name',
      header: 'Lead Name',
      render: (l) => (
        <div className="flex flex-col">
          <Link href={`/contact-360?id=${l.id}`} className="font-bold text-xs text-indigo-600 hover:underline flex items-center gap-1.5">
            {l.first_name} {l.last_name || ''}
          </Link>
          <span className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
            <Building className="h-3 w-3" /> {l.company || 'Individual'}
          </span>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact Info',
      render: (l) => (
        <div className="flex flex-col text-xs font-mono">
          <span className="font-medium flex items-center gap-1 text-slate-800 dark:text-slate-200">
            <Phone className="h-3 w-3 text-slate-400" /> {l.phone}
          </span>
          {l.email && <span className="text-[11px] text-slate-500 font-sans">{l.email}</span>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => <StatusBadge status={l.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (l) => {
        const p = l.priority || 'Medium';
        const colors: Record<string, string> = {
          High: 'bg-red-50 text-red-700 border-red-200',
          Urgent: 'bg-rose-50 text-rose-700 border-rose-200',
          Medium: 'bg-amber-50 text-amber-700 border-amber-200',
          Low: 'bg-blue-50 text-blue-700 border-blue-200',
        };
        return <Badge variant="outline" className={`text-[10px] font-bold ${colors[p] || colors.Medium}`}>{p}</Badge>;
      },
    },
    {
      key: 'assigned_to_name',
      header: 'Current Assignee',
      render: (l) => (
        <div className="flex items-center gap-1.5">
          {l.assigned_to_name ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              <Users className="h-3 w-3 text-indigo-600" />
              {l.assigned_to_name}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
              <AlertCircle className="h-3 w-3" /> Unassigned
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'source_name',
      header: 'Lead Source',
      render: (l) => <span className="text-xs text-slate-500">{l.source_name || '-'}</span>,
    },
  ];

  return (
    <div className="space-y-4 py-2">
      {/* Quick Filter & Action Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setFilterTab('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
              filterTab === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            All Leads ({leads.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('unassigned')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all flex items-center gap-1 ${
              filterTab === 'unassigned'
                ? 'bg-amber-500 text-white shadow-2xs font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <AlertCircle className="h-3 w-3" />
            Unassigned Only
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('assigned')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
              filterTab === 'assigned'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            Assigned Only
          </button>
        </div>

        {/* Action Button & Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-48">
            <Select value={selectedAgentFilter} onValueChange={setSelectedAgentFilter}>
              <SelectTrigger className="h-8 text-xs bg-slate-50 dark:bg-slate-800">
                <SelectValue placeholder="Filter by Agent" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">All Agents</SelectItem>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id} className="text-xs">
                    {u.first_name} {u.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            size="sm"
            disabled={selectedIds.length === 0}
            onClick={() => setAssignModalOpen(true)}
            className="h-8 px-3 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs gap-1.5"
          >
            <UserCheck className="h-3.5 w-3.5" />
            Assign Selected ({selectedIds.length})
          </Button>
        </div>
      </div>

      {/* Leads Table */}
      <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
        <DataTable
          columns={columns}
          data={filteredLeads}
          pagination={pagination}
          isLoading={isLoading}
          selectedIds={selectedIds}
          onSelectChange={setSelectedIds}
          onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
          onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
        />
      </Card>

      {/* Assignment Modal */}
      <Dialog open={assignModalOpen} onOpenChange={setAssignModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-indigo-600" />
              Assign {selectedIds.length} Selected Lead(s)
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="p-2.5 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800">
              <p className="font-semibold text-indigo-900 dark:text-indigo-300">
                You are about to assign {selectedIds.length} lead(s) to a designated team member.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Filter by Team</Label>
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="All Teams" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Teams</SelectItem>
                  {teamFilterOptions.map((team) => (
                    <SelectItem key={team} value={team} className="text-xs">
                      {team}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select Target Executive *</Label>
              <Select value={targetAgent} onValueChange={setTargetAgent}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose an executive..." />
                </SelectTrigger>
                <SelectContent>
                  {filteredAssignableUsers.map((u) => (
                    <SelectItem key={u.id} value={u.id} className="text-xs">
                      {u.first_name} {u.last_name} ({u.team_name || u.role_name || 'Agent'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Assignment Note / Instructions</Label>
              <Input
                placeholder="e.g. Inbound high-intent inquiry from Mumbai"
                value={assignmentReason}
                onChange={(e) => setAssignmentReason(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setAssignModalOpen(false)} className="text-xs">
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={isSubmitting || !targetAgent}
              onClick={handleBulkAssign}
              className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {isSubmitting ? 'Assigning...' : 'Confirm Assignment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
