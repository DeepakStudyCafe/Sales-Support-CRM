"use client";

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Plus, Users, Building2 } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

export interface TeamItem {
  id: string;
  name: string;
  department_id?: string | null;
  department_name?: string | null;
  default_role?: string | null;
}

export interface DepartmentItem {
  id: string;
  name: string;
  description?: string | null;
}

export interface RoleOption {
  id: string;
  name: string;
}

interface OrgStructureSelectsProps {
  roleName: string;
  teamId?: string;
  departmentId?: string;
  canCreateOrg?: boolean;
  allowSuperAdmin?: boolean;
  onChange: (next: {
    roleName: string;
    roleId?: string;
    teamId?: string;
    departmentId?: string;
  }) => void;
}

export function OrgStructureSelects({
  roleName,
  teamId = '',
  departmentId = '',
  canCreateOrg = false,
  allowSuperAdmin = false,
  onChange,
}: OrgStructureSelectsProps) {
  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  // Quick Create Team modal
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamDeptId, setNewTeamDeptId] = useState('');
  const [newTeamRole, setNewTeamRole] = useState<string>('Sales');
  const [newTeamDesc, setNewTeamDesc] = useState('');
  const [savingTeam, setSavingTeam] = useState(false);

  // Quick Create Department modal
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptDesc, setNewDeptDesc] = useState('');
  const [savingDept, setSavingDept] = useState(false);

  const loadOrg = useCallback(async () => {
    try {
      const [dRes, tRes, rRes] = await Promise.all([
        api.get('/teams/departments/all'),
        api.get('/teams'),
        api.get('/roles'),
      ]);
      if (dRes.data?.success && Array.isArray(dRes.data.data)) {
        setDepartments(dRes.data.data);
      }
      if (tRes.data?.success && Array.isArray(tRes.data.data)) {
        setTeams(tRes.data.data);
      }
      if (rRes.data?.success && Array.isArray(rRes.data.data)) {
        setRoles(rRes.data.data);
      }
      setIsLoaded(true);
    } catch {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadOrg();
  }, [loadOrg]);

  const roleChoices = useMemo(
    () =>
      roles.filter((r) => allowSuperAdmin || r.name !== 'Super Admin'),
    [roles, allowSuperAdmin]
  );

  // Teams filtered dynamically by selected Department
  const filteredTeams = useMemo(() => {
    if (!departmentId) return [];
    return teams.filter((t) => t.department_id === departmentId);
  }, [teams, departmentId]);

  // Helper to resolve roleId dynamically from roles list
  const getRoleIdByName = useCallback(
    (name: string) => roles.find((r) => r.name.toLowerCase() === name.toLowerCase())?.id,
    [roles]
  );

  // Auto-select matching department if user was loaded with only teamId
  useEffect(() => {
    if (!isLoaded) return;
    if (!departmentId && teamId) {
      const team = teams.find((t) => t.id === teamId);
      if (team?.department_id) {
        const nextRole = team.default_role || roleName || 'Sales';
        onChange({
          roleName: nextRole,
          roleId: getRoleIdByName(nextRole),
          teamId: team.id,
          departmentId: team.department_id,
        });
      }
    }
  }, [isLoaded, departmentId, teamId, teams, roleName, getRoleIdByName, onChange]);

  const handleDeptSelect = (nextDeptId: string) => {
    const deptTeams = teams.filter((t) => t.department_id === nextDeptId);
    const keepTeam = deptTeams.find((t) => t.id === teamId);
    const autoTeam = keepTeam || (deptTeams.length === 1 ? deptTeams[0] : undefined);
    const resolvedRole =
      autoTeam?.default_role ||
      (roleName === 'Super Admin' && allowSuperAdmin ? 'Super Admin' : 'Sales');

    onChange({
      departmentId: nextDeptId,
      teamId: autoTeam?.id || '',
      roleName: resolvedRole,
      roleId: getRoleIdByName(resolvedRole),
    });
  };

  const handleTeamSelect = (nextTeamId: string) => {
    if (nextTeamId.startsWith('role:')) {
      const nextRole = nextTeamId.slice(5);
      onChange({
        departmentId,
        teamId: '',
        roleName: nextRole,
        roleId: getRoleIdByName(nextRole),
      });
      return;
    }

    const found = teams.find((t) => t.id === nextTeamId);
    const nextRole =
      found?.default_role ||
      (roleName === 'Super Admin' && allowSuperAdmin ? 'Super Admin' : 'Sales');
    onChange({
      departmentId: found?.department_id || departmentId,
      teamId: nextTeamId,
      roleName: nextRole,
      roleId: getRoleIdByName(nextRole),
    });
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeptName.trim()) {
      toast.error('Department name is required');
      return;
    }
    setSavingDept(true);
    try {
      const res = await api.post('/teams/departments', {
        name: newDeptName.trim(),
        description: newDeptDesc.trim() || undefined,
      });
      if (res.data?.success) {
        const createdId = res.data.data?.id;
        toast.success(`Department "${newDeptName.trim()}" created`);
        setDeptModalOpen(false);
        setNewDeptName('');
        setNewDeptDesc('');
        await loadOrg();
        if (createdId) {
          onChange({
            departmentId: createdId,
            teamId: '',
            roleName: roleName || 'Sales',
            roleId: getRoleIdByName(roleName || 'Sales'),
          });
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create department');
    } finally {
      setSavingDept(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) {
      toast.error('Team name is required');
      return;
    }
    const targetDeptId = newTeamDeptId || departmentId;
    if (!targetDeptId) {
      toast.error('Please select a Department for this team');
      return;
    }
    setSavingTeam(true);
    try {
      const res = await api.post('/teams', {
        name: newTeamName.trim(),
        department_id: targetDeptId,
        default_role: newTeamRole,
        description: newTeamDesc.trim() || undefined,
      });
      if (res.data?.success) {
        const createdId = res.data.data?.id;
        toast.success(`Team "${newTeamName.trim()}" created`);
        setTeamModalOpen(false);
        setNewTeamName('');
        setNewTeamDesc('');
        await loadOrg();
        if (createdId) {
          onChange({
            departmentId: targetDeptId,
            teamId: createdId,
            roleName: newTeamRole,
            roleId: getRoleIdByName(newTeamRole),
          });
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create team');
    } finally {
      setSavingTeam(false);
    }
  };

  const selectTeamValue =
    teamId && filteredTeams.some((t) => t.id === teamId)
      ? teamId
      : roleName === 'Super Admin' && allowSuperAdmin
      ? 'role:Super Admin'
      : '';

  const nonSuperAdminRoles = roles.filter((r) => r.name !== 'Super Admin');

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t">
        {/* 1. Department Field FIRST */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="department_select" className="text-xs font-semibold">
              Department *
            </Label>
            {canCreateOrg && (
              <button
                type="button"
                onClick={() => setDeptModalOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
              >
                <Plus className="h-3 w-3" /> New Department
              </button>
            )}
          </div>
          <Select value={departmentId} onValueChange={handleDeptSelect}>
            <SelectTrigger id="department_select" className="h-9 text-xs">
              <SelectValue placeholder="Select department first..." />
            </SelectTrigger>
            <SelectContent>
              {departments.map((dept) => (
                <SelectItem key={dept.id} value={dept.id}>
                  {dept.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[10.5px] text-muted-foreground">
            Choose department to filter available teams dynamically.
          </p>
        </div>

        {/* 2. Team Field SECOND (Filtered by selected Department) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="team_select" className="text-xs font-semibold">
              Team *
            </Label>
            {canCreateOrg && (
              <button
                type="button"
                onClick={() => {
                  setNewTeamDeptId(departmentId || '');
                  setNewTeamRole(
                    roleName === 'Support' || roleName === 'Admin' ? roleName : 'Sales'
                  );
                  setTeamModalOpen(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
              >
                <Plus className="h-3 w-3" /> New Team
              </button>
            )}
          </div>
          <Select
            value={selectTeamValue}
            onValueChange={handleTeamSelect}
            disabled={!departmentId && !(allowSuperAdmin && roleName === 'Super Admin')}
          >
            <SelectTrigger id="team_select" className="h-9 text-xs">
              <SelectValue
                placeholder={
                  !departmentId
                    ? 'Select a department first...'
                    : filteredTeams.length === 0
                    ? 'No teams in this department (create one)'
                    : 'Select team...'
                }
              />
            </SelectTrigger>
            <SelectContent>
              {filteredTeams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
              {allowSuperAdmin && (
                <SelectItem value="role:Super Admin">
                  Super Admin
                </SelectItem>
              )}
              {departmentId && filteredTeams.length === 0 && (
                roleChoices
                  .filter((r) => r.name !== 'Super Admin')
                  .map((r) => (
                    <SelectItem key={`role:${r.name}`} value={`role:${r.name}`}>
                      {r.name}
                    </SelectItem>
                  ))
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Quick Create Team Modal (Super Admin) */}
      <Dialog open={teamModalOpen} onOpenChange={setTeamModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-primary" />
              Create New Team
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateTeam} className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="quick-team-name" className="text-xs font-semibold">
                Team Name *
              </Label>
              <Input
                id="quick-team-name"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder="e.g. Performance Marketing, Cloud IT"
                className="h-9 text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Department *</Label>
                <Select value={newTeamDeptId} onValueChange={setNewTeamDeptId}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Department" />
                  </SelectTrigger>
                  <SelectContent>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Default Access Profile *</Label>
                <Select value={newTeamRole} onValueChange={setNewTeamRole}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {nonSuperAdminRoles.map((r) => (
                      <SelectItem key={r.id} value={r.name}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="quick-team-desc" className="text-xs font-semibold">
                Description
              </Label>
              <Textarea
                id="quick-team-desc"
                value={newTeamDesc}
                onChange={(e) => setNewTeamDesc(e.target.value)}
                placeholder="Optional team responsibilities..."
                rows={2}
                className="text-xs"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setTeamModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingTeam}>
                {savingTeam ? 'Creating...' : 'Create Team'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Create Department Modal (Super Admin) */}
      <Dialog open={deptModalOpen} onOpenChange={setDeptModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-primary" />
              Create New Department
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateDepartment} className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="quick-dept-name" className="text-xs font-semibold">
                Department Name *
              </Label>
              <Input
                id="quick-dept-name"
                value={newDeptName}
                onChange={(e) => setNewDeptName(e.target.value)}
                placeholder="e.g. Finance, Operations, Legal"
                className="h-9 text-xs"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="quick-dept-desc" className="text-xs font-semibold">
                Description
              </Label>
              <Textarea
                id="quick-dept-desc"
                value={newDeptDesc}
                onChange={(e) => setNewDeptDesc(e.target.value)}
                placeholder="Optional department overview..."
                rows={2}
                className="text-xs"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setDeptModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingDept}>
                {savingDept ? 'Creating...' : 'Create Department'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
