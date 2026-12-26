"use client";

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ExcelImportModal } from '@/components/shared/ExcelImportModal';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { formatDate } from '@/lib/utils';
import {
  Plus,
  Headphones,
  AlertTriangle,
  UserCheck,
  CheckCircle2,
  FileSpreadsheet,
  Flame,
  User,
  ShieldCheck,
  FolderTree,
  Archive,
  AlertCircle,
  Users,
  Eye,
  SlidersHorizontal,
  Phone,
  Mail,
} from 'lucide-react';
import api from '@/services/api';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { CreateTicketTab } from '@/components/tickets/CreateTicketTab';
import { TicketCategoriesTab } from '@/components/tickets/TicketCategoriesTab';
import { SLAManagementTab } from '@/components/tickets/SLAManagementTab';
import { QuickManageModal } from '@/components/shared/QuickManageModal';

type TicketTab = 'all' | 'my' | 'assigned' | 'escalations' | 'resolved' | 'create' | 'categories' | 'sla';

function TicketsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab') as TicketTab | null;

  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TicketTab>(tabParam || 'all');

  const [tickets, setTickets] = useState<any[]>([]);
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(10, 'limit');
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isAllFilteredSelected, setIsAllFilteredSelected] = useState(false);

  // Modals
  const [quickManageTicket, setQuickManageTicket] = useState<any | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [isBulkStatusOpen, setIsBulkStatusOpen] = useState(false);
  const [targetAgentId, setTargetAgentId] = useState('');
  const [targetStatus, setTargetStatus] = useState('In Progress');
  const [agentsList, setAgentsList] = useState<any[]>([]);

  useEffect(() => {
    if (tabParam && tabParam !== activeTab) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const handleTabChange = (tab: TicketTab) => {
    setActiveTab(tab);
    setPagination((prev) => ({ ...prev, page: 1 }));
    setSelectedIds([]);
    router.replace(`/tickets?tab=${tab}`, { scroll: false });
  };

  useEffect(() => {
    api.get('/users/assignable').then((res) => {
      if (res.data?.success && res.data?.data) {
        setAgentsList(res.data.data);
      }
    }).catch(() => {});
  }, []);

  const fetchTickets = useCallback(async (opts?: { silent?: boolean }) => {
    if (!urlReady || ['create', 'categories', 'sla'].includes(activeTab)) {
      return;
    }

    if (!opts?.silent) {
      setIsLoading(true);
    }
    try {
      const params: any = {
        page: pagination.page,
        limit: pagination.limit,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        priority: priorityFilter !== 'all' ? priorityFilter : undefined,
        search: searchQuery || undefined,
      };

      if (activeTab === 'my') {
        params.assignedTo = user?.id;
      } else if (activeTab === 'assigned') {
        if (agentFilter !== 'all') {
          params.assignedTo = agentFilter;
        }
      } else if (activeTab === 'resolved') {
        params.status = statusFilter !== 'all' ? statusFilter : 'Resolved';
      }

      const res = await api.get('/tickets', { params });

      if (res.data.success && res.data.data) {
        let ticketData = res.data.data;

        if (activeTab === 'escalations') {
          const now = new Date();
          ticketData = ticketData.filter((t: any) => {
            const isOverdue = t.resolution_due_at && new Date(t.resolution_due_at) < now;
            const isHighSev = ['Urgent', 'Critical'].includes(t.priority);
            const isPending = !['Resolved', 'Closed'].includes(t.status);
            return isPending && (isOverdue || isHighSev);
          });
        }

        setTickets(ticketData);
        if (res.data.pagination) {
          if (activeTab === 'escalations') {
            applyServerPagination(
              {
                ...res.data.pagination,
                total: ticketData.length,
                totalPages: Math.max(1, Math.ceil(ticketData.length / pagination.limit)),
              },
              { preservePage: opts?.silent }
            );
          } else {
            applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
          }
        }
      }
    } catch {
      toast.error('Failed to load tickets');
    } finally {
      if (!opts?.silent) {
        setIsLoading(false);
      }
    }
  }, [urlReady, pagination.page, pagination.limit, statusFilter, priorityFilter, agentFilter, searchQuery, activeTab, user?.id, applyServerPagination]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  // Bulk Actions
  const handleBulkAssign = async () => {
    if (!targetAgentId) {
      toast.error('Please select an agent to assign');
      return;
    }
    try {
      const res = await api.post('/bulk/action', {
        module: 'tickets',
        action: 'assign',
        ids: selectedIds,
        payload: { assignedTo: targetAgentId },
      });
      toast.success(res.data?.message || `Assigned ${selectedIds.length} tickets.`);
      setIsBulkAssignOpen(false);
      setSelectedIds([]);
      fetchTickets({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to assign tickets');
    }
  };

  const handleBulkStatus = async () => {
    try {
      const res = await api.post('/bulk/action', {
        module: 'tickets',
        action: 'status',
        ids: selectedIds,
        payload: { status: targetStatus },
      });
      toast.success(res.data?.message || `Updated status for ${selectedIds.length} tickets.`);
      setIsBulkStatusOpen(false);
      setSelectedIds([]);
      fetchTickets({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update ticket status');
    }
  };

  const handleBulkEscalate = async () => {
    try {
      const res = await api.post('/bulk/action', {
        module: 'tickets',
        action: 'escalate',
        ids: selectedIds,
      });
      toast.success(res.data?.message || `Escalated ${selectedIds.length} tickets to Critical SLA.`);
      setSelectedIds([]);
      fetchTickets({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to escalate tickets');
    }
  };

  const handleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedIds([]);
      setIsAllFilteredSelected(false);
    } else {
      setSelectedIds(tickets.map((t) => t.id));
      setIsAllFilteredSelected(true);
      toast.info(`Selected all ${pagination.total} tickets matching filter.`);
    }
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'ticket_number',
      header: 'Ticket #',
      render: (t) => (
        <Link
          href={`/tickets/${t.id}`}
          className="font-mono text-xs font-bold text-primary hover:underline"
        >
          {t.ticket_number}
        </Link>
      ),
    },
    {
      key: 'title',
      header: 'Subject & Category',
      render: (t) => (
        <div className="flex flex-col max-w-[230px]">
          <Link
            href={`/tickets/${t.id}`}
            className="font-semibold text-xs text-foreground hover:text-indigo-600 hover:underline line-clamp-1"
          >
            {t.title}
          </Link>
          <span className="text-[11px] text-muted-foreground line-clamp-1">
            {t.category_name || 'Technical Support'}
          </span>
        </div>
      ),
    },
    {
      key: 'client',
      header: 'Client Name, Phone & Email',
      render: (t) => {
        const clientName = t.customer_name && t.customer_name.trim() ? t.customer_name.trim() : 'Enterprise Client';
        const targetId = t.customer_id || t.lead_id;
        const href = targetId
          ? `/contact-360?id=${targetId}${t.customer_phone ? `&phone=${encodeURIComponent(t.customer_phone)}` : ''}`
          : t.customer_phone
          ? `/contact-360?phone=${encodeURIComponent(t.customer_phone)}`
          : null;

        return (
          <div className="flex flex-col gap-0.5 min-w-[165px]">
            {href ? (
              <Link
                href={href}
                className="font-semibold text-xs text-indigo-600 dark:text-indigo-400 hover:underline line-clamp-1"
                title="View Client 360° Details"
              >
                {clientName}
              </Link>
            ) : (
              <span className="font-semibold text-xs text-foreground line-clamp-1">{clientName}</span>
            )}
            {t.customer_phone && (
              <span className="text-[11px] font-mono text-foreground/90 flex items-center gap-1">
                <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
                {t.customer_phone}
              </span>
            )}
            {t.customer_email && (
              <span className="text-[11px] text-muted-foreground flex items-center gap-1 line-clamp-1">
                <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                <span className="truncate max-w-[180px]">{t.customer_email}</span>
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (t) => <PriorityBadge priority={t.priority} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (t) => <StatusBadge status={t.status} />,
    },
    {
      key: 'assigned_to',
      header: 'Assigned Agent',
      render: (t) => (
        <span className="text-xs text-muted-foreground">
          {t.assigned_to_name || 'Unassigned Queue'}
        </span>
      ),
    },
    {
      key: 'sla',
      header: 'Resolution Target',
      render: (t) => {
        const isBreached = t.resolution_due_at && new Date(t.resolution_due_at) < new Date() && t.status !== 'Resolved';
        return (
          <div className="flex items-center gap-1 text-xs">
            {isBreached && <AlertTriangle className="h-3 w-3 text-rose-500" />}
            <span className={isBreached ? 'text-rose-600 font-semibold' : 'text-muted-foreground'}>
              {t.resolution_due_at ? formatDate(t.resolution_due_at) : 'Standard SLA'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'created_at',
      header: 'Created Date',
      render: (t) => (
        <span className="text-xs text-muted-foreground">{formatDate(t.created_at)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) => (
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
            onClick={() => setQuickManageTicket(t)}
            title="Quick Manage, Remarks & Status"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </Button>

          <Link href={`/tickets/${t.id}`}>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              title="View Ticket Details"
            >
              <Eye className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Support Tickets Hub"
        subtitle="Manage support tickets and SLA resolution"
        breadcrumbs={[
          { label: 'Support', href: '/tickets' },
          { label: 'Tickets Hub' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsImportModalOpen(true)}
              className="h-9 gap-1.5 text-xs border-emerald-600/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Import Excel
            </Button>

            <ExcelExportButton module="tickets" selectedIds={selectedIds} label="Export Excel" />

            <Button
              size="sm"
              onClick={() => handleTabChange('create')}
              className="h-9 gap-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" /> Create Ticket
            </Button>
          </div>
        }
      />

      {/* Sub-module Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-border pb-2 overflow-x-auto">
        <button
          onClick={() => handleTabChange('all')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'all'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Headphones className="h-3.5 w-3.5" />
          All Tickets
          {activeTab === 'all' && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-white/20">
              {pagination.total}
            </span>
          )}
        </button>

        <button
          onClick={() => handleTabChange('my')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'my'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          My Tickets
        </button>

        <button
          onClick={() => handleTabChange('assigned')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'assigned'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <UserCheck className="h-3.5 w-3.5" />
          Assigned Queue
        </button>

        <button
          onClick={() => handleTabChange('escalations')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'escalations'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Flame className="h-3.5 w-3.5 text-rose-500" />
          Escalations & Overdue
        </button>

        <button
          onClick={() => handleTabChange('resolved')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'resolved'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          Resolved & Closed
        </button>

        <button
          onClick={() => handleTabChange('categories')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'categories'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <FolderTree className="h-3.5 w-3.5" />
          Ticket Categories
        </button>

        <button
          onClick={() => handleTabChange('sla')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
            activeTab === 'sla'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          SLA Management
        </button>
      </div>

      {/* Render Active Tab Content */}
      {activeTab === 'create' ? (
        <CreateTicketTab
          onSuccess={() => handleTabChange('all')}
          onCancel={() => handleTabChange('all')}
        />
      ) : activeTab === 'categories' ? (
        <TicketCategoriesTab />
      ) : activeTab === 'sla' ? (
        <SLAManagementTab />
      ) : (
        <>
          {/* Tickets Table with Bulk Operations */}
          <DataTable
            columns={columns}
            data={tickets}
            pagination={pagination}
            isLoading={isLoading}
            onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
            onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
            onSearch={(q) => {
              setSearchQuery(q);
              setPagination((prev) => ({ ...prev, page: 1 }));
            }}
            searchPlaceholder="Search ticket #, subject, name, phone, or email..."
            selectedIds={selectedIds}
            onSelectChange={setSelectedIds}
            onSelectAllFiltered={handleSelectAllFiltered}
            isAllFilteredSelected={isAllFilteredSelected}
            bulkActions={[
              {
                label: 'Assign Agent',
                icon: <UserCheck className="h-3.5 w-3.5" />,
                onClick: () => setIsBulkAssignOpen(true),
              },
              {
                label: 'Update Status',
                icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                onClick: () => setIsBulkStatusOpen(true),
              },
              {
                label: 'Escalate to Critical',
                icon: <Flame className="h-3.5 w-3.5 text-rose-400" />,
                onClick: handleBulkEscalate,
              },
            ]}
            filterSlot={
              <div className="flex items-center gap-2 flex-nowrap shrink-0">
                {activeTab === 'assigned' && (
                  <Select
                    value={agentFilter}
                    onValueChange={(val) => {
                      setAgentFilter(val);
                      setPagination((prev) => ({ ...prev, page: 1 }));
                    }}
                  >
                    <SelectTrigger className="w-[140px] h-9 text-xs">
                      <SelectValue placeholder="All Agents" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Agents</SelectItem>
                      {agentsList.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.first_name} {a.last_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {activeTab !== 'resolved' && (
                  <Select
                    value={statusFilter}
                    onValueChange={(val) => {
                      setStatusFilter(val);
                      setPagination((prev) => ({ ...prev, page: 1 }));
                    }}
                  >
                    <SelectTrigger className="w-[120px] h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Status</SelectItem>
                      <SelectItem value="Open">Open</SelectItem>
                      <SelectItem value="In Progress">In Progress</SelectItem>
                      <SelectItem value="Waiting for Customer">Waiting</SelectItem>
                      <SelectItem value="Resolved">Resolved</SelectItem>
                      <SelectItem value="Closed">Closed</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                <Select
                  value={priorityFilter}
                  onValueChange={(val) => {
                    setPriorityFilter(val);
                    setPagination((prev) => ({ ...prev, page: 1 }));
                  }}
                >
                  <SelectTrigger className="w-[110px] h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Priority</SelectItem>
                    <SelectItem value="Low">Low</SelectItem>
                    <SelectItem value="Medium">Medium</SelectItem>
                    <SelectItem value="High">High</SelectItem>
                    <SelectItem value="Critical">Critical</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            }
          />
        </>
      )}

      {/* Excel Import Modal */}
      <ExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        module="tickets"
        onSuccess={() => {
          fetchTickets({ silent: true });
          toast.success('Tickets imported successfully!');
        }}
      />

      {/* Bulk Assign Dialog */}
      <Dialog open={isBulkAssignOpen} onOpenChange={setIsBulkAssignOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <UserCheck className="h-5 w-5 text-indigo-600" />
              Reassign {selectedIds.length} Selected Tickets
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select Support Agent</Label>
              <Select value={targetAgentId} onValueChange={setTargetAgentId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose support engineer..." />
                </SelectTrigger>
                <SelectContent>
                  {agentsList.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.first_name} {a.last_name} ({a.role_name || a.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsBulkAssignOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleBulkAssign} className="bg-primary text-xs">
              Confirm Assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Status Dialog */}
      <Dialog open={isBulkStatusOpen} onOpenChange={setIsBulkStatusOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <CheckCircle2 className="h-5 w-5 text-indigo-600" />
              Update Status for {selectedIds.length} Tickets
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select New Ticket Status</Label>
              <Select value={targetStatus} onValueChange={setTargetStatus}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Open">Open</SelectItem>
                  <SelectItem value="In Progress">In Progress</SelectItem>
                  <SelectItem value="Waiting for Customer">Waiting for Customer</SelectItem>
                  <SelectItem value="Resolved">Resolved</SelectItem>
                  <SelectItem value="Closed">Closed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsBulkStatusOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleBulkStatus} className="bg-primary text-xs">
              Apply Status Change
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quick Manage, Remarks & Status Modal */}
      {quickManageTicket && (
        <QuickManageModal
          isOpen={!!quickManageTicket}
          onClose={() => setQuickManageTicket(null)}
          entityType="ticket"
          entity={quickManageTicket}
          onSuccess={() => {
            fetchTickets({ silent: true });
          }}
        />
      )}
    </div>
  );
}

export default function AllTicketsPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center"><LoadingSpinner size="lg" text="Loading Support Tickets..." /></div>}>
      <TicketsPageContent />
    </Suspense>
  );
}
