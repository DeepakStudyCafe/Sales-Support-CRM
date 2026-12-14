"use client";

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import api from '@/services/api';
import { toast } from 'sonner';

interface DepartmentOption {
  id: string;
  name: string;
}

interface TeamOption {
  id: string;
  name: string;
  department_id?: string | null;
  department_name?: string | null;
}

interface OrgStructureSelectsProps {
  departmentId: string;
  teamId: string;
  onChange: (next: { department_id: string; team_id: string }) => void;
}

export function OrgStructureSelects({
  departmentId,
  teamId,
  onChange,
}: OrgStructureSelectsProps) {
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function fetchOrgStructure() {
      setIsLoading(true);
      try {
        const [deptRes, teamRes] = await Promise.all([
          api.get('/teams/departments/all'),
          api.get('/teams'),
        ]);
        if (!active) return;
        if (deptRes.data?.success && Array.isArray(deptRes.data.data)) {
          setDepartments(deptRes.data.data);
        }
        if (teamRes.data?.success && Array.isArray(teamRes.data.data)) {
          setTeams(teamRes.data.data);
        }
      } catch (err: any) {
        if (active) {
          toast.error(err?.response?.data?.message || 'Failed to load departments & teams');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    fetchOrgStructure();
    return () => {
      active = false;
    };
  }, []);

  const visibleTeams = useMemo(() => {
    if (!departmentId) return teams;
    const matching = teams.filter(
      (t) => t.department_id === departmentId || !t.department_id
    );
    return matching.length > 0 ? matching : teams;
  }, [teams, departmentId]);

  const handleDepartmentChange = (nextDeptId: string) => {
    const resolvedDept = nextDeptId === '__none__' ? '' : nextDeptId;
    const currentTeamStillValid =
      !teamId ||
      !resolvedDept ||
      teams.some(
        (t) =>
          t.id === teamId &&
          (t.department_id === resolvedDept || !t.department_id)
      );
    onChange({
      department_id: resolvedDept,
      team_id: currentTeamStillValid ? teamId : '',
    });
  };

  const handleTeamChange = (nextTeamId: string) => {
    const resolvedTeam = nextTeamId === '__none__' ? '' : nextTeamId;
    onChange({
      department_id: departmentId,
      team_id: resolvedTeam,
    });
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label>Department</Label>
          {!isLoading && departments.length === 0 && (
            <Link
              href="/users/teams"
              className="text-[11px] font-medium text-primary hover:underline"
            >
              + Create Department
            </Link>
          )}
        </div>
        <Select
          key={`dept-${departments.length}-${departmentId || 'none'}`}
          value={departmentId || undefined}
          onValueChange={handleDepartmentChange}
          disabled={isLoading}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                isLoading
                  ? 'Loading departments...'
                  : departments.length === 0
                  ? 'No departments available'
                  : 'Select Department'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {departments.length === 0 ? (
              <SelectItem value="__empty_dept__" disabled>
                No departments configured yet
              </SelectItem>
            ) : (
              departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label>Team</Label>
          {!isLoading && teams.length === 0 && (
            <Link
              href="/users/teams"
              className="text-[11px] font-medium text-primary hover:underline"
            >
              + Create Team
            </Link>
          )}
        </div>
        <Select
          key={`team-${visibleTeams.length}-${teamId || 'none'}`}
          value={teamId || undefined}
          onValueChange={handleTeamChange}
          disabled={isLoading}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                isLoading
                  ? 'Loading teams...'
                  : visibleTeams.length === 0
                  ? 'No teams available'
                  : 'Select Team'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {visibleTeams.length === 0 ? (
              <SelectItem value="__empty_team__" disabled>
                No teams configured yet
              </SelectItem>
            ) : (
              visibleTeams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                  {t.department_name && !departmentId ? ` (${t.department_name})` : ''}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
