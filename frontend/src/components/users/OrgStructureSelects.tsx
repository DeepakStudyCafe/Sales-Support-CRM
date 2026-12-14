"use client";

import React from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const ROLE_OPTIONS = ['Super Admin', 'Admin', 'Sales', 'Support'] as const;

interface OrgStructureSelectsProps {
  roleName: string;
  onChange: (roleName: string) => void;
}

export function OrgStructureSelects({
  roleName,
  onChange,
}: OrgStructureSelectsProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t">
      <div className="space-y-1.5">
        <Label htmlFor="role_select">Role *</Label>
        <Select
          value={roleName || 'Sales'}
          onValueChange={(value) => onChange(value)}
        >
          <SelectTrigger id="role_select">
            <SelectValue placeholder="Select role" />
          </SelectTrigger>
          <SelectContent>
            {ROLE_OPTIONS.map((role) => (
              <SelectItem key={role} value={role}>
                {role}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
