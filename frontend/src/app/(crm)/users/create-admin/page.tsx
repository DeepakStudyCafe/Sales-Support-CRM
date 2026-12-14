"use client";

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Shield, ChevronLeft, CheckCircle2 } from 'lucide-react';
import { ModulePermissionSelector } from '@/components/users/ModulePermissionSelector';
import { OrgStructureSelects } from '@/components/users/OrgStructureSelects';
import api from '@/services/api';
import { toast } from 'sonner';

function CreateAdminForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');
  const isEditMode = Boolean(editId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingUser, setIsLoadingUser] = useState(false);

  const [selectedModules, setSelectedModules] = useState<string[]>([
    'leads',
    'opportunities',
    'customers',
    'calling',
    'followups',
    'tickets',
    'users',
    'reports',
  ]);

  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    department_id: '',
    team_id: '',
  });

  useEffect(() => {
    if (!editId) return;
    setIsLoadingUser(true);
    api
      .get(`/users/${editId}`)
      .then((res) => {
        const u = res.data?.data;
        if (u) {
          setFormData({
            first_name: u.first_name || '',
            last_name: u.last_name || '',
            email: u.email || '',
            phone: u.phone || '',
            password: '',
            department_id: u.department_id || '',
            team_id: u.team_id || '',
          });
        }
      })
      .catch(() => {
        toast.error('Failed to load user details');
      })
      .finally(() => setIsLoadingUser(false));
  }, [editId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.first_name || !formData.last_name || !formData.email || (!isEditMode && !formData.password)) {
      toast.error('Please fill in all required fields');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = isEditMode
        ? await api.put(`/users/${editId}`, {
            first_name: formData.first_name,
            last_name: formData.last_name,
            phone: formData.phone || undefined,
            department_id: formData.department_id || undefined,
            team_id: formData.team_id || undefined,
          })
        : await api.post('/users', {
            first_name: formData.first_name,
            last_name: formData.last_name,
            email: formData.email,
            phone: formData.phone || undefined,
            password: formData.password,
            roleName: 'Admin',
            department_id: formData.department_id || undefined,
            team_id: formData.team_id || undefined,
            modules: selectedModules,
          });

      if (res.data.success) {
        toast.success(isEditMode ? 'Admin account updated successfully' : 'Admin account created with configured module permissions');
        router.push('/users');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || (isEditMode ? 'Failed to update admin' : 'Failed to create admin'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl pb-16">
      <PageHeader
        title={isEditMode ? 'Edit Admin Account' : 'Create Admin Account'}
        subtitle={isEditMode ? 'Update admin profile, department, and team' : 'Create an admin account with module access'}
        breadcrumbs={[
          { label: 'User Management', href: '/users' },
          { label: isEditMode ? 'Edit Admin' : 'Create Admin' },
        ]}
        actions={
          <Button variant="outline" onClick={() => router.push('/users')} className="gap-2">
            <ChevronLeft className="h-4 w-4" /> Cancel
          </Button>
        }
      />

      <Card>
        <CardHeader className="pb-4 border-b">
          <CardTitle className="text-base flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            Admin Account Information
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="first_name">First Name *</Label>
                <Input
                  id="first_name"
                  value={formData.first_name}
                  onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                  placeholder="e.g. Rahul"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="last_name">Last Name *</Label>
                <Input
                  id="last_name"
                  value={formData.last_name}
                  onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                  placeholder="e.g. Verma"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email Address *</Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="admin.rahul@company.com"
                  disabled={isEditMode}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone">Phone Number</Label>
                <Input
                  id="phone"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                />
              </div>
            </div>

            {!isEditMode && (
              <div className="space-y-1.5">
                <Label htmlFor="password">Initial Password *</Label>
                <Input
                  id="password"
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Min 8 characters (e.g. Admin@123)"
                  required
                />
                <p className="text-xs text-muted-foreground">The employee can update their password after signing in.</p>
              </div>
            )}

            <OrgStructureSelects
              departmentId={formData.department_id}
              teamId={formData.team_id}
              onChange={({ department_id, team_id }) =>
                setFormData((prev) => ({ ...prev, department_id, team_id }))
              }
            />

            {/* Interactive Module Permissions */}
            <div className="pt-2 border-t">
              <ModulePermissionSelector
                selectedModules={selectedModules}
                onChange={setSelectedModules}
                roleName="Admin"
              />
            </div>

            <div className="pt-4 flex justify-end gap-3 border-t">
              <Button type="button" variant="outline" onClick={() => router.push('/users')}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting || isLoadingUser} className="font-semibold gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                {isSubmitting ? 'Saving...' : isEditMode ? 'Save Changes' : 'Create Admin User'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function CreateAdminPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Loading...</div>}>
      <CreateAdminForm />
    </Suspense>
  );
}
