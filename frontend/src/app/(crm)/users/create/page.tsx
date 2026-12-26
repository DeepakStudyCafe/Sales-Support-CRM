"use client";

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { UserPlus, ChevronLeft, CheckCircle2, Eye, EyeOff, Copy, Check } from 'lucide-react';
import {
  ModulePermissionSelector,
  PermissionCatalogItem,
} from '@/components/users/ModulePermissionSelector';
import { OrgStructureSelects, RoleOption } from '@/components/users/OrgStructureSelects';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { toast } from 'sonner';

function CreateAgentForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');
  const isEditMode = Boolean(editId);

  const { user: currentUser, refreshAuth } = useAuth();
  const isSuperAdmin = currentUser?.roleName === 'Super Admin';
  const canViewPassword =
    currentUser?.roleName === 'Super Admin' || currentUser?.roleName === 'Admin';

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingUser, setIsLoadingUser] = useState(false);
  const [isLoadingPerms, setIsLoadingPerms] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPwd, setCopiedPwd] = useState(false);

  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [permissionsCatalog, setPermissionsCatalog] = useState<PermissionCatalogItem[]>([]);
  const [defaultPermissionIds, setDefaultPermissionIds] = useState<string[]>([]);
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<string[]>([]);
  const [loadedOriginalPassword, setLoadedOriginalPassword] = useState<string>('');

  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    roleName: 'Sales',
    roleId: '',
    teamId: '',
    departmentId: '',
  });

  // Load dynamic roles + permission catalog from backend DB
  useEffect(() => {
    let active = true;
    const loadCatalog = async () => {
      setIsLoadingPerms(true);
      try {
        const [rolesRes, permsRes] = await Promise.all([
          api.get('/roles'),
          api.get('/roles/permissions'),
        ]);
        if (!active) return;
        const loadedRoles: RoleOption[] = rolesRes.data?.data || [];
        const loadedCatalog: PermissionCatalogItem[] = permsRes.data?.data || [];
        setRoles(loadedRoles);
        setPermissionsCatalog(loadedCatalog);

        if (!editId) {
          const initialRole = loadedRoles.find((r) => r.name === 'Sales') || loadedRoles[0];
          if (initialRole) {
            setFormData((prev) => ({
              ...prev,
              roleName: initialRole.name,
              roleId: initialRole.id,
            }));
            const rpRes = await api.get(`/roles/${initialRole.id}/permissions`);
            if (!active) return;
            const defaults = (rpRes.data?.data || [])
              .filter((rp: any) => Boolean(rp.granted))
              .map((rp: any) => rp.permission_id || rp.id)
              .filter(Boolean);
            setDefaultPermissionIds(defaults);
            setSelectedPermissionIds(defaults);
          }
        }
      } catch {
        toast.error('Failed to load permission catalog');
      } finally {
        if (active) setIsLoadingPerms(false);
      }
    };
    loadCatalog();
    return () => {
      active = false;
    };
  }, [editId]);

  const fetchRoleDefaults = useCallback(
    async (targetRoleName: string, targetRoleId?: string) => {
      const resolvedId =
        targetRoleId ||
        roles.find((r) => r.name.toLowerCase() === targetRoleName.toLowerCase())?.id;
      if (!resolvedId) return [];
      try {
        const res = await api.get(`/roles/${resolvedId}/permissions`);
        const defaults: string[] = (res.data?.data || [])
          .filter((rp: any) => Boolean(rp.granted))
          .map((rp: any) => rp.permission_id || rp.id)
          .filter(Boolean);
        setDefaultPermissionIds(defaults);
        return defaults;
      } catch {
        return [];
      }
    },
    [roles]
  );

  // Load agent details in Edit mode
  useEffect(() => {
    if (!editId) return;
    let active = true;
    setIsLoadingUser(true);
    api
      .get(`/users/${editId}`)
      .then(async (res) => {
        if (!active) return;
        const u = res.data?.data;
        if (u) {
          const loadedRole = u.role_name || 'Sales';
          const initialPwd = u.visible_password || '';
          setLoadedOriginalPassword(initialPwd);
          setFormData({
            first_name: u.first_name || '',
            last_name: u.last_name || '',
            email: u.email || '',
            phone: u.phone || '',
            password: initialPwd,
            roleName: loadedRole,
            roleId: u.role_id || '',
            teamId: u.team_id || '',
            departmentId: u.department_id || '',
          });
          const defaults = await fetchRoleDefaults(loadedRole, u.role_id);
          if (!active) return;
          if (Array.isArray(u.permissionIds) && u.permissionIds.length > 0) {
            setSelectedPermissionIds(u.permissionIds);
          } else {
            setSelectedPermissionIds(defaults);
          }
        }
      })
      .catch(() => {
        toast.error('Failed to load agent details');
      })
      .finally(() => {
        if (active) setIsLoadingUser(false);
      });
    return () => {
      active = false;
    };
  }, [editId, fetchRoleDefaults]);

  const handleOrgChange = useCallback(
    async (next: {
      roleName: string;
      roleId?: string;
      teamId?: string;
      departmentId?: string;
    }) => {
      const roleChanged = next.roleName !== formData.roleName;
      setFormData((prev) => ({
        ...prev,
        roleName: next.roleName,
        roleId: next.roleId || prev.roleId,
        teamId: next.teamId ?? '',
        departmentId: next.departmentId ?? prev.departmentId,
      }));
      if (roleChanged && next.roleName !== 'Super Admin') {
        const defaults = await fetchRoleDefaults(next.roleName, next.roleId);
        if (!isEditMode || defaults.length > 0) {
          setSelectedPermissionIds(defaults);
        }
      }
    },
    [formData.roleName, fetchRoleDefaults, isEditMode]
  );

  const handleCopyPassword = async () => {
    if (!formData.password) return;
    try {
      await navigator.clipboard.writeText(formData.password);
      setCopiedPwd(true);
      toast.success('Password copied');
      setTimeout(() => setCopiedPwd(false), 1800);
    } catch {
      toast.error('Failed to copy password');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !formData.first_name.trim() ||
      !formData.last_name.trim() ||
      !formData.email.trim() ||
      !formData.departmentId
    ) {
      toast.error('Please fill in Name, Email, and Department');
      return;
    }
    if (!isEditMode && formData.password.trim().length < 8) {
      toast.error('Initial password must be at least 8 characters');
      return;
    }
    if (isEditMode && formData.password.trim() && formData.password.trim().length < 8) {
      toast.error('Updated password must be at least 8 characters');
      return;
    }

    setIsSubmitting(true);
    try {
      const passwordToSend = isEditMode
        ? formData.password.trim() && formData.password.trim() !== loadedOriginalPassword
          ? formData.password.trim()
          : undefined
        : formData.password.trim();

      const res = isEditMode
        ? await api.put(`/users/${editId}`, {
            first_name: formData.first_name.trim(),
            last_name: formData.last_name.trim(),
            phone: formData.phone.trim() || undefined,
            password: passwordToSend,
            roleName: formData.roleName,
            team_id: formData.teamId || null,
            department_id: formData.departmentId || null,
            permissionIds: formData.roleName !== 'Super Admin' ? selectedPermissionIds : undefined,
          })
        : await api.post('/users', {
            first_name: formData.first_name.trim(),
            last_name: formData.last_name.trim(),
            email: formData.email.trim(),
            phone: formData.phone.trim() || undefined,
            password: passwordToSend,
            roleName: formData.roleName,
            team_id: formData.teamId || null,
            department_id: formData.departmentId || null,
            permissionIds: formData.roleName !== 'Super Admin' ? selectedPermissionIds : undefined,
          });

      if (res.data?.success) {
        toast.success(
          isEditMode
            ? 'Agent profile, password & permissions updated'
            : 'Agent created with configured Department, Team & permissions'
        );
        if (editId && editId === currentUser?.id) {
          await refreshAuth().catch(() => {});
        }
        router.push('/users');
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          (isEditMode ? 'Failed to update agent' : 'Failed to create agent')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl pb-6">
      <PageHeader
        title={isEditMode ? 'Edit Agent' : 'Create Agent'}
        subtitle={
          isEditMode
            ? 'Update agent details, password, Department, Team, and permissions'
            : 'Create an agent with Department, Team, password, and granular permissions'
        }
        breadcrumbs={[
          { label: 'Agent Management', href: '/users' },
          { label: isEditMode ? 'Edit Agent' : 'Create Agent' },
        ]}
        actions={
          <Button variant="outline" size="sm" onClick={() => router.push('/users')} className="h-9 gap-1.5 text-xs">
            <ChevronLeft className="h-4 w-4" /> Back to Agents
          </Button>
        }
      />

      <Card>
        <CardHeader className="pb-4 border-b">
          <CardTitle className="text-base flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            {isEditMode ? 'Agent Profile, Password & Permissions' : 'New Agent Details'}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          {isLoadingUser ? (
            <div className="py-12 flex justify-center">
              <LoadingSpinner text="Loading agent profile..." />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="first_name" className="text-xs font-semibold">
                    First Name *
                  </Label>
                  <Input
                    id="first_name"
                    value={formData.first_name}
                    onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                    placeholder="e.g. Rahul"
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="last_name" className="text-xs font-semibold">
                    Last Name *
                  </Label>
                  <Input
                    id="last_name"
                    value={formData.last_name}
                    onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                    placeholder="e.g. Patel"
                    className="h-9 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-semibold">
                    Email Address *
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="agent@studycafe.in"
                    disabled={isEditMode}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs font-semibold">
                    Phone Number
                  </Label>
                  <Input
                    id="phone"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+91 9876543210"
                    className="h-9 text-xs"
                  />
                </div>

                {(canViewPassword || !isEditMode) && (
                  <div className="space-y-1.5">
                    <Label htmlFor="password" className="text-xs font-semibold">
                      {isEditMode ? 'Agent Password (View / Update)' : 'Initial Password *'}
                    </Label>
                    <div className="relative flex items-center">
                      <Input
                        id="password"
                        type={showPassword || isEditMode ? 'text' : 'password'}
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        placeholder={
                          isEditMode
                            ? loadedOriginalPassword
                              ? 'Update password (min 8 chars)'
                              : 'Enter new password to sync (min 8 chars)'
                            : 'Min 8 characters'
                        }
                        className="h-9 text-xs pr-16 font-mono"
                        required={!isEditMode}
                      />
                      <div className="absolute right-1.5 flex items-center gap-0.5">
                        {!isEditMode && (
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="p-1 text-muted-foreground hover:text-foreground rounded"
                            title={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        )}
                        {formData.password && (
                          <button
                            type="button"
                            onClick={handleCopyPassword}
                            className="p-1 text-muted-foreground hover:text-foreground rounded"
                            title="Copy password"
                          >
                            {copiedPwd ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    {isEditMode && (
                      <p className="text-[10.5px] text-muted-foreground">
                        {loadedOriginalPassword
                          ? 'Current password shown above. Edit it to update.'
                          : 'Legacy password not cached yet — set a new one to view & sync.'}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <OrgStructureSelects
                roleName={formData.roleName}
                teamId={formData.teamId}
                departmentId={formData.departmentId}
                canCreateOrg={isSuperAdmin}
                allowSuperAdmin={isSuperAdmin}
                onChange={handleOrgChange}
              />

              {formData.roleName !== 'Super Admin' && (
                <ModulePermissionSelector
                  permissionsCatalog={permissionsCatalog}
                  defaultPermissionIds={defaultPermissionIds}
                  selectedPermissionIds={selectedPermissionIds}
                  onChange={setSelectedPermissionIds}
                  roleName={formData.roleName}
                  isLoading={isLoadingPerms}
                />
              )}

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t">
                <Button type="button" variant="outline" size="sm" onClick={() => router.push('/users')}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={isSubmitting} className="gap-1.5 px-5">
                  <CheckCircle2 className="h-4 w-4" />
                  {isSubmitting
                    ? isEditMode
                      ? 'Saving Changes...'
                      : 'Creating Agent...'
                    : isEditMode
                      ? 'Update Agent'
                      : 'Create Agent'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CreateAgentPage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex justify-center">
          <LoadingSpinner text="Loading agent form..." />
        </div>
      }
    >
      <CreateAgentForm />
    </Suspense>
  );
}
