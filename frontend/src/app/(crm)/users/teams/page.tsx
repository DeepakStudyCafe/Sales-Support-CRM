"use client";

import React, { useState, useEffect } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, Building2, Plus, RefreshCw, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { toast } from 'sonner';

const NO_DEPT_VALUE = '__none__';

export default function TeamsAndDepartmentsPage() {
  const { user, hasPermission } = useAuth();
  const canCreate = hasPermission('users', 'teams', 'create');
  const canEdit = hasPermission('users', 'teams', 'edit');
  const canDelete = user?.roleName === 'Super Admin';

  const [teams, setTeams] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [roles, setRoles] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Team Create / Edit Dialog
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<any | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [teamDeptId, setTeamDeptId] = useState(NO_DEPT_VALUE);
  const [teamDefaultRole, setTeamDefaultRole] = useState('Sales');
  const [isSubmittingTeam, setIsSubmittingTeam] = useState(false);

  // Department Create / Edit Dialog
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<any | null>(null);
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [isSubmittingDept, setIsSubmittingDept] = useState(false);

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'team' | 'department';
    item: any;
  } | null>(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [teamsRes, deptsRes, rolesRes] = await Promise.all([
        api.get('/teams'),
        api.get('/teams/departments/all'),
        api.get('/roles'),
      ]);
      if (teamsRes.data.success) setTeams(teamsRes.data.data);
      if (deptsRes.data.success) setDepartments(deptsRes.data.data);
      if (rolesRes.data.success) {
        setRoles((rolesRes.data.data || []).filter((r: any) => r.name !== 'Super Admin'));
      }
    } catch {
      toast.error('Failed to load organization structure');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const openCreateTeamModal = () => {
    setEditingTeam(null);
    setTeamName('');
    setTeamDesc('');
    setTeamDeptId(NO_DEPT_VALUE);
    setTeamDefaultRole('Sales');
    setIsTeamModalOpen(true);
  };

  const openEditTeamModal = (team: any) => {
    setEditingTeam(team);
    setTeamName(team.name || '');
    setTeamDesc(team.description || '');
    setTeamDeptId(team.department_id || NO_DEPT_VALUE);
    setTeamDefaultRole(team.default_role || 'Sales');
    setIsTeamModalOpen(true);
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim()) return;

    setIsSubmittingTeam(true);
    const payload = {
      name: teamName.trim(),
      description: teamDesc.trim() || null,
      department_id: teamDeptId && teamDeptId !== NO_DEPT_VALUE ? teamDeptId : null,
      default_role: teamDefaultRole,
    };

    try {
      if (editingTeam) {
        const res = await api.put(`/teams/${editingTeam.id}`, payload);
        if (res.data.success) {
          toast.success('Team updated successfully');
          setIsTeamModalOpen(false);
          setEditingTeam(null);
          fetchData();
        }
      } else {
        const res = await api.post('/teams', payload);
        if (res.data.success) {
          toast.success('Team created successfully');
          setIsTeamModalOpen(false);
          fetchData();
        }
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          (editingTeam ? 'Failed to update team' : 'Failed to create team')
      );
    } finally {
      setIsSubmittingTeam(false);
    }
  };

  const openCreateDeptModal = () => {
    setEditingDept(null);
    setDeptName('');
    setDeptDesc('');
    setIsDeptModalOpen(true);
  };

  const openEditDeptModal = (dept: any) => {
    setEditingDept(dept);
    setDeptName(dept.name || '');
    setDeptDesc(dept.description || '');
    setIsDeptModalOpen(true);
  };

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) return;

    setIsSubmittingDept(true);
    const payload = {
      name: deptName.trim(),
      description: deptDesc.trim() || null,
    };

    try {
      if (editingDept) {
        const res = await api.put(`/teams/departments/${editingDept.id}`, payload);
        if (res.data.success) {
          toast.success('Department updated successfully');
          setIsDeptModalOpen(false);
          setEditingDept(null);
          fetchData();
        }
      } else {
        const res = await api.post('/teams/departments', payload);
        if (res.data.success) {
          toast.success('Department created successfully');
          setIsDeptModalOpen(false);
          fetchData();
        }
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          (editingDept ? 'Failed to update department' : 'Failed to create department')
      );
    } finally {
      setIsSubmittingDept(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const { type, item } = deleteTarget;
    try {
      if (type === 'team') {
        const res = await api.delete(`/teams/${item.id}`);
        if (res.data.success) {
          toast.success(`Team "${item.name}" deleted`);
          fetchData();
        }
      } else {
        const res = await api.delete(`/teams/departments/${item.id}`);
        if (res.data.success) {
          toast.success(`Department "${item.name}" deleted`);
          fetchData();
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || `Failed to delete ${type}`);
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teams & Departments"
        subtitle="Manage departments and team structure"
        breadcrumbs={[
          { label: 'Employees Management', href: '/users' },
          { label: 'Teams & Departments' },
        ]}
        actions={
          canCreate ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={openCreateDeptModal} className="gap-1.5">
                <Building2 className="h-4 w-4" /> Add Department
              </Button>
              <Button onClick={openCreateTeamModal} className="gap-1.5">
                <Plus className="h-4 w-4" /> Add Team
              </Button>
            </div>
          ) : undefined
        }
      />

      <Tabs defaultValue="teams" className="w-full">
        <TabsList>
          <TabsTrigger value="teams" className="gap-2">
            <Users className="h-4 w-4" /> Teams ({teams.length})
          </TabsTrigger>
          <TabsTrigger value="departments" className="gap-2">
            <Building2 className="h-4 w-4" /> Departments ({departments.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="teams" className="pt-4">
          {isLoading ? (
            <div className="py-12 text-center text-muted-foreground">
              <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2" />
              Loading teams...
            </div>
          ) : teams.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground border rounded-lg bg-card p-6">
              <Users className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="font-semibold text-foreground">No Teams Defined</p>
              <p className="text-sm">Click &quot;Add Team&quot; to organize employees into functional units.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {teams.map((t) => (
                <Card key={t.id} className="flex flex-col justify-between">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base flex items-start justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <Users className="h-4 w-4 text-primary shrink-0" />
                        <span className="truncate">{t.name}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-xs bg-primary/10 text-primary font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap">
                          {t.member_count ?? 0} members
                        </span>
                        {canEdit && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                            onClick={() => openEditTeamModal(t)}
                            title="Edit Team"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget({ type: 'team', item: t })}
                            title="Delete Team"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <p className="text-muted-foreground text-xs min-h-[36px]">
                      {t.description || 'No description provided.'}
                    </p>
                    <div className="pt-2 border-t flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Department:</span>
                      <span className="font-medium text-foreground">{t.department_name || 'General'}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Access Profile:</span>
                      <span className="font-medium text-primary">{t.default_role || 'Sales'}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="departments" className="pt-4">
          {isLoading ? (
            <div className="py-12 text-center text-muted-foreground">
              <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2" />
              Loading departments...
            </div>
          ) : departments.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground border rounded-lg bg-card p-6">
              <Building2 className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="font-semibold text-foreground">No Departments Defined</p>
              <p className="text-sm">Create high-level departments such as Sales, Support, Operations.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {departments.map((d) => (
                <Card key={d.id} className="flex flex-col justify-between">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base flex items-start justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <Building2 className="h-4 w-4 text-primary shrink-0" />
                        <span className="truncate">{d.name}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {typeof d.team_count === 'number' && (
                          <span className="text-xs bg-primary/10 text-primary font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap">
                            {d.team_count} teams
                          </span>
                        )}
                        {canEdit && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                            onClick={() => openEditDeptModal(d)}
                            title="Edit Department"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget({ type: 'department', item: d })}
                            title="Delete Department"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <p className="text-muted-foreground text-xs min-h-[36px]">
                      {d.description || 'No description provided.'}
                    </p>
                    {typeof d.member_count === 'number' && (
                      <div className="pt-2 border-t flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Members:</span>
                        <span className="font-medium text-foreground">{d.member_count}</span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Create / Edit Team Dialog */}
      <Dialog
        open={isTeamModalOpen}
        onOpenChange={(open) => {
          setIsTeamModalOpen(open);
          if (!open) setEditingTeam(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTeam ? 'Edit Team' : 'Add New Team'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTeam} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="t-name">Team Name *</Label>
              <Input
                id="t-name"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="e.g. Inbound Sales - North, Tier 2 Support"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="t-desc">Description</Label>
              <Textarea
                id="t-desc"
                value={teamDesc}
                onChange={(e) => setTeamDesc(e.target.value)}
                placeholder="Team responsibilities..."
                rows={3}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select value={teamDeptId} onValueChange={setTeamDeptId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select Department" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_DEPT_VALUE}>General (No Department)</SelectItem>
                    {departments.map((dept) => (
                      <SelectItem key={dept.id} value={dept.id}>
                        {dept.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Default Access Profile</Label>
                <Select value={teamDefaultRole} onValueChange={setTeamDefaultRole}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((r) => (
                      <SelectItem key={r.id} value={r.name}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsTeamModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingTeam || !teamName.trim()}>
                {isSubmittingTeam
                  ? editingTeam
                    ? 'Saving...'
                    : 'Creating...'
                  : editingTeam
                    ? 'Save Changes'
                    : 'Create Team'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Department Dialog */}
      <Dialog
        open={isDeptModalOpen}
        onOpenChange={(open) => {
          setIsDeptModalOpen(open);
          if (!open) setEditingDept(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingDept ? 'Edit Department' : 'Add New Department'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveDepartment} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="d-name">Department Name *</Label>
              <Input
                id="d-name"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="e.g. Sales, Customer Support, Marketing"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="d-desc">Description</Label>
              <Textarea
                id="d-desc"
                value={deptDesc}
                onChange={(e) => setDeptDesc(e.target.value)}
                placeholder="Department function..."
                rows={3}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsDeptModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingDept || !deptName.trim()}>
                {isSubmittingDept
                  ? editingDept
                    ? 'Saving...'
                    : 'Creating...'
                  : editingDept
                    ? 'Save Changes'
                    : 'Create Department'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={
          deleteTarget?.type === 'team'
            ? `Delete Team "${deleteTarget.item?.name}"`
            : `Delete Department "${deleteTarget?.item?.name}"`
        }
        description={
          deleteTarget && deleteTarget.type === 'team'
            ? `Are you sure you want to delete this team?${
                (deleteTarget.item?.member_count ?? 0) > 0
                  ? ` ${deleteTarget.item.member_count} assigned employee(s) will be unassigned from this team.`
                  : ''
              } This action cannot be undone.`
            : `Are you sure you want to delete this department?${
                (deleteTarget?.item?.team_count ?? 0) > 0
                  ? ` ${deleteTarget?.item?.team_count} linked team(s) will be moved to General.`
                  : ''
              } This action cannot be undone.`
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

