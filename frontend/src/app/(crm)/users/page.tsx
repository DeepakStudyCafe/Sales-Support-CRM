"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { formatDate } from '@/lib/utils';
import {
  Users,
  UserPlus,
  KeyRound,
  UserCheck,
  UserX,
  Copy,
  Check,
  Mail,
  Phone,
  FolderTree,
  History,
  Trash2,
  Edit3,
  RefreshCw,
  Eye,
  EyeOff,
} from 'lucide-react';
import api from '@/services/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';

export default function AllUsersPage() {
  const router = useRouter();
  const { user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.roleName === 'Super Admin';
  const [activeTab, setActiveTab] = useState<'all' | 'teams' | 'roles' | 'history'>('all');
  const [users, setUsers] = useState<any[]>([]);
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [deleteUserName, setDeleteUserName] = useState<string>('');
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(10, 'limit');
  const [isLoading, setIsLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [isSyncingIvr, setIsSyncingIvr] = useState(false);
  const [revealedPwdRows, setRevealedPwdRows] = useState<Record<string, boolean>>({});
  const [copiedField, setCopiedField] = useState<{ id: string; type: 'email' | 'password' } | null>(null);
  const [teamOptions, setTeamOptions] = useState<Array<{ id: string; name: string; department_name?: string; member_count?: number }>>([]);
  const [roleOptions, setRoleOptions] = useState<Array<{ id: string; name: string }>>([]);

  const fetchFilterOptions = useCallback(() => {
    Promise.all([
      api.get('/teams').catch(() => null),
      api.get('/roles').catch(() => null),
    ]).then(([teamsRes, rolesRes]) => {
      if (teamsRes?.data?.success && Array.isArray(teamsRes.data.data)) {
        setTeamOptions(teamsRes.data.data);
      }
      if (rolesRes?.data?.success && Array.isArray(rolesRes.data.data)) {
        setRoleOptions(rolesRes.data.data);
      }
    });
  }, []);

  useEffect(() => {
    if (activeTab === 'all') {
      fetchFilterOptions();
    }
  }, [activeTab, fetchFilterOptions]);

  const buildFilterParams = useCallback(() => {
    const teamId = roleFilter.startsWith('team:') ? roleFilter.slice(5) : undefined;
    const roleId = roleFilter.startsWith('role:') ? roleFilter.slice(5) : undefined;
    return {
      page: pagination.page,
      limit: pagination.limit,
      search: searchQuery || undefined,
      isActive: statusFilter === 'all' ? undefined : statusFilter === 'active',
      teamId,
      roleId,
    };
  }, [pagination.page, pagination.limit, searchQuery, statusFilter, roleFilter]);

  const fetchUsers = useCallback(async (opts?: { silent?: boolean }) => {
    if (!urlReady) return;
    if (!opts?.silent) {
      setIsLoading(true);
    }
    try {
      const res = await api.get('/users', {
        params: buildFilterParams(),
      });

      if (res.data.success && res.data.data) {
        setUsers(res.data.data);
        if (res.data.pagination) applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
      }
    } catch {
      toast.error('Failed to load users');
    } finally {
      if (!opts?.silent) {
        setIsLoading(false);
      }
    }
  }, [urlReady, buildFilterParams, applyServerPagination]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleSyncIvr = async () => {
    setIsSyncingIvr(true);
    try {
      await Promise.all([
        api.post('/ivr/agents/sync').catch(() => null),
        api.post('/ivr/portal/sync-all').catch(() => null),
      ]);
      const res = await api.get('/users', {
        params: {
          ...buildFilterParams(),
          syncIvr: 'true',
        },
      });
      if (res.data?.success && res.data?.data) {
        setUsers(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
      fetchFilterOptions();
      toast.success('Synced IVR agents, extensions, DIDs & settings');
    } catch {
      toast.error('Failed to sync from IVR');
    } finally {
      setIsSyncingIvr(false);
    }
  };

  const handleToggleStatus = async (user: any) => {
    try {
      const action = user.is_active ? 'deactivate' : 'activate';
      await api.patch(`/users/${user.id}/${action}`);
      toast.success(`User ${user.is_active ? 'deactivated' : 'activated'} successfully`);
      fetchUsers({ silent: true });
    } catch {
      toast.error('Failed to update user status');
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUserId) return;
    setIsDeletingUser(true);
    try {
      const res = await api.delete(`/users/${deleteUserId}`);
      toast.success(res.data?.message || 'User deleted successfully');
      setDeleteUserId(null);
      fetchUsers({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to delete user');
    } finally {
      setIsDeletingUser(false);
    }
  };

  const formatPhoneIndian10 = (phone?: string | null): string | null => {
    if (!phone) return null;
    const digits = String(phone).replace(/\D/g, '');
    if (!digits) return null;
    const tenDigits = digits.length >= 10 ? digits.slice(-10) : digits;
    return `+91${tenDigits}`;
  };

  const AVATAR_BG_PALETTE = [
    'bg-purple-500',
    'bg-amber-500',
    'bg-teal-500',
    'bg-fuchsia-500',
    'bg-indigo-500',
    'bg-sky-500',
    'bg-emerald-500',
    'bg-rose-500',
  ];

  const getAvatarBgClass = (row: any): string => {
    const seed = `${row.first_name || ''}${row.last_name || ''}${row.email || ''}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    return AVATAR_BG_PALETTE[hash % AVATAR_BG_PALETTE.length];
  };

  const getTeamBadgeClass = (teamLabel?: string | null, roleName?: string | null): string => {
    if (roleName === 'Super Admin') {
      return 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
    }
    const label = `${teamLabel || ''} ${roleName || ''}`.toLowerCase();
    if (label.includes('sales')) {
      return 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800';
    }
    if (label.includes('support') || label.includes('helpdesk')) {
      return 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    }
    if (label.includes('marketing') || label.includes('seo') || label.includes('social')) {
      return 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800';
    }
    if (label.includes('hr') || label.includes('talent') || label.includes('employee')) {
      return 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800';
    }
    return 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800';
  };

  const getDepartmentBadgeClass = (deptName?: string | null): string => {
    const low = (deptName || '').toLowerCase();
    if (low.includes('information technology') || low === 'it') {
      return 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800';
    }
    if (low.includes('digital marketing')) {
      return 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800';
    }
    if (low.includes('human resources') || low === 'hr') {
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    }
    if (low.includes('sales')) {
      return 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    }
    if (low.includes('support')) {
      return 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800';
    }
    if (low.includes('operations')) {
      return 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800';
    }
    if (low.includes('admin')) {
      return 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800';
    }
    return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700';
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'name',
      header: 'Full Name',
      sortable: true,
      cell: (row) => {
        const formattedPhone = formatPhoneIndian10(row.phone);
        const initial = String(row.first_name || row.email || 'A')
          .trim()
          .charAt(0)
          .toUpperCase();
        return (
          <div className="flex items-center gap-3">
            <div
              className={`h-9 w-9 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-xs ${getAvatarBgClass(
                row
              )}`}
            >
              {initial}
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-semibold text-foreground text-xs whitespace-nowrap">
                {row.first_name} {row.last_name}
              </span>
              {formattedPhone ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-normal text-muted-foreground whitespace-nowrap">
                  <Phone className="h-2.5 w-2.5 text-emerald-600 shrink-0" />
                  {formattedPhone}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">—</span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'email',
      header: 'Email & Password',
      cell: (row) => {
        const isPwdRevealed = Boolean(revealedPwdRows[row.id]);
        const pwd = row.visible_password as string | null | undefined;
        const emailCopied = copiedField?.id === row.id && copiedField?.type === 'email';
        const pwdCopied = copiedField?.id === row.id && copiedField?.type === 'password';
        return (
          <div className="flex flex-col gap-1">
            <div className="group/email flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-sky-600 shrink-0" />
              <span className="text-xs font-medium text-foreground whitespace-nowrap">
                {row.email}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigator.clipboard.writeText(row.email);
                  setCopiedField({ id: row.id, type: 'email' });
                  toast.success('Email copied');
                  setTimeout(() => setCopiedField(null), 1500);
                }}
                className={`p-0.5 text-muted-foreground hover:text-foreground rounded shrink-0 transition-opacity ${
                  emailCopied ? 'opacity-100' : 'opacity-0 group-hover/email:opacity-100'
                }`}
                title="Copy email"
              >
                {emailCopied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            {pwd ? (
              <div className="group/pwd flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span className="text-xs font-medium text-foreground whitespace-nowrap select-all">
                  {isPwdRevealed ? pwd : '••••••••'}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRevealedPwdRows((prev) => ({ ...prev, [row.id]: !prev[row.id] }));
                  }}
                  className="p-0.5 text-muted-foreground hover:text-foreground rounded shrink-0"
                  title={isPwdRevealed ? 'Hide password' : 'Show password'}
                >
                  {isPwdRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigator.clipboard.writeText(pwd);
                    setCopiedField({ id: row.id, type: 'password' });
                    toast.success('Password copied');
                    setTimeout(() => setCopiedField(null), 1500);
                  }}
                  className={`p-0.5 text-muted-foreground hover:text-foreground rounded shrink-0 transition-opacity ${
                    pwdCopied ? 'opacity-100' : 'opacity-0 group-hover/pwd:opacity-100'
                  }`}
                  title="Copy password"
                >
                  {pwdCopied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            ) : row.role_name !== 'Super Admin' ? (
              <Link
                href={`/users/create?edit=${row.id}`}
                className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline font-medium"
              >
                <KeyRound className="h-3.5 w-3.5" /> Set / View Password
              </Link>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'role_name',
      header: 'Team',
      sortable: true,
      cell: (row) => {
        const teamLabel = row.team_name || row.role_name;
        return (
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${getTeamBadgeClass(
              teamLabel,
              row.role_name
            )}`}
          >
            {teamLabel}
          </span>
        );
      },
    },
    {
      key: 'department',
      header: 'Department',
      cell: (row) => {
        const deptLabel = row.department_name || 'General';
        return (
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${getDepartmentBadgeClass(
              deptLabel
            )}`}
          >
            {deptLabel}
          </span>
        );
      },
    },
    {
      key: 'is_active',
      header: 'Status',
      cell: (row) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
            row.is_active
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
              : 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-400'
          }`}
        >
          {row.is_active ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'last_login_at',
      header: 'Last Login',
      cell: (row) => (
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {row.last_login_at ? formatDate(row.last_login_at) : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => {
        if (row.role_name === 'Super Admin') return null;
        return (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
              title="Edit Agent"
              onClick={() => router.push(`/users/create?edit=${row.id}`)}
            >
              <Edit3 className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={`h-8 w-8 ${
                row.is_active
                  ? 'text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                  : 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
              title={row.is_active ? 'Deactivate User' : 'Activate User'}
              onClick={() => handleToggleStatus(row)}
            >
              {row.is_active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
            </Button>
            {isSuperAdmin && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50"
                title="Delete User"
                onClick={() => {
                  setDeleteUserId(row.id);
                  setDeleteUserName(`${row.first_name} ${row.last_name}`);
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Employees Management Hub"
        subtitle="Manage agents, teams, departments, permissions, and IVR extensions"
        breadcrumbs={[
          { label: 'Employees Management', href: '/users' },
          { label: 'All Agents' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncIvr}
              disabled={isSyncingIvr}
              className="h-9 gap-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingIvr ? 'animate-spin' : ''}`} />
              {isSyncingIvr ? 'Syncing IVR...' : 'Sync from IVR'}
            </Button>
            <ExcelExportButton module="users" label="Export Agents" />
            <Link href="/users/create">
              <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground">
                <UserPlus className="h-3.5 w-3.5" /> Create Agent
              </Button>
            </Link>
          </div>
        }
      />

      {/* Unified Tabbed Navigation Hub */}
      <div className="flex items-center gap-2 border-b border-border pb-1 overflow-x-auto">
        <button
          onClick={() => setActiveTab('all')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'all'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          All Agents
          <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-white/20">
            {pagination.total}
          </span>
        </button>

        <Link href="/users/teams">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <FolderTree className="h-3.5 w-3.5" />
            Teams & Departments
          </button>
        </Link>

        <Link href="/activity-logs/login-history">
          <button className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all">
            <History className="h-3.5 w-3.5" />
            Login & Activity History
          </button>
        </Link>
      </div>

      {/* Agents Table */}
      <DataTable
        columns={columns}
        data={users}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
        onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
        onSearch={(q) => {
          setSearchQuery(q);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        searchPlaceholder="Search by name, email, or phone..."
        filterSlot={
          <div className="flex gap-2">
            <Select
              value={roleFilter}
              onValueChange={(val) => {
                setRoleFilter(val);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="w-[190px] h-9 text-xs">
                <SelectValue placeholder="All Teams" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value="all">All Teams</SelectItem>
                {teamOptions.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Teams</SelectLabel>
                    {teamOptions.map((t) => (
                      <SelectItem key={`team-${t.id}`} value={`team:${t.id}`}>
                        {t.name}
                        {Number(t.member_count) > 0 ? ` (${t.member_count})` : ''}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {roleOptions.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Base Roles</SelectLabel>
                    {roleOptions.map((r) => (
                      <SelectItem key={`role-${r.id}`} value={`role:${r.id}`}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="w-[110px] h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      />

      {/* Delete User Confirmation Dialog (Super Admin Only) */}
      <Dialog open={!!deleteUserId} onOpenChange={(open) => !open && setDeleteUserId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" />
              Delete User Account
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs text-muted-foreground">
            <p>
              Are you sure you want to permanently delete the account for{' '}
              <strong className="text-foreground">{deleteUserName}</strong>?
            </p>
            <p className="rounded bg-rose-50 dark:bg-rose-950/40 p-2.5 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
              This action cannot be undone. All assigned leads and permissions should be transferred beforehand.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteUserId(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleDeleteUser}
              isLoading={isDeletingUser}
              className="font-semibold"
            >
              Confirm Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
