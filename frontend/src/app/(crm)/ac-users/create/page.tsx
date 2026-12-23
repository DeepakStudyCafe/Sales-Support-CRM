"use client";

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AccessRestrictedCard } from '@/components/external/AccessRestrictedCard';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { toast } from 'sonner';
import { ArrowLeft, Save, UserPlus, Loader2, Eye, EyeOff } from 'lucide-react';

function UserFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');
  const isEditMode = Boolean(editId);

  const { isLoading: authLoading, hasPermission } = useAuth();
  const canAccess = isEditMode
    ? hasPermission('external-users', 'all', 'edit')
    : hasPermission('external-users', 'all', 'create');

  const [isLoadingRecord, setIsLoadingRecord] = useState<boolean>(isEditMode);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [mobile, setMobile] = useState<string>('');
  const [profession, setProfession] = useState<string>('');
  const [stateVal, setStateVal] = useState<string>('');
  const [allowedDeviceLimit, setAllowedDeviceLimit] = useState<string>('1');

  useEffect(() => {
    if (!editId || authLoading || !canAccess) {
      setIsLoadingRecord(false);
      return;
    }
    setIsLoadingRecord(true);
    api
      .get(`/external-users/${editId}`)
      .then((res) => {
        if (res.data?.success && res.data?.data) {
          const u = res.data.data;
          setUsername(u.Username || '');
          setPassword('');
          setFullName(u.FullName || '');
          setEmail(u.Email || '');
          setMobile(u.Mobile || '');
          setProfession(u.Profession || '');
          setStateVal(u.State || '');
          setAllowedDeviceLimit(String(u.AllowedDeviceLimit ?? 1));
        }
      })
      .catch((err: any) => {
        toast.error(err?.response?.data?.message || 'Failed to load user profile');
      })
      .finally(() => setIsLoadingRecord(false));
  }, [editId, authLoading, canAccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      toast.error('Username is required');
      return;
    }
    if (!isEditMode && !password.trim()) {
      toast.error('Password is required when creating a user');
      return;
    }
    if (!fullName.trim() || !email.trim()) {
      toast.error('Full Name and Email are required');
      return;
    }

    setIsSaving(true);
    try {
      const payload: Record<string, any> = {
        username: username.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        mobile: mobile.trim(),
        profession: profession.trim(),
        state: stateVal.trim(),
        allowedDeviceLimit: Math.max(1, Number(allowedDeviceLimit || 1)),
      };
      if (password.trim()) {
        payload.password = password.trim();
      }

      if (isEditMode && editId) {
        await api.put(`/external-users/${editId}`, payload);
        toast.success('User updated successfully');
        router.push(`/ac-users/${editId}`);
      } else {
        await api.post('/external-users', payload);
        toast.success('User created successfully');
        router.push('/ac-users');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save user');
    } finally {
      setIsSaving(false);
    }
  };

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Verifying permissions..." />
      </div>
    );
  }

  if (!canAccess) {
    return <AccessRestrictedCard moduleLabel="User Management (Create / Edit)" />;
  }

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title={isEditMode ? 'Edit User' : 'Create User'}
        subtitle={
          isEditMode
            ? 'Update AutomationCafe user profile, contact details, and device limit'
            : 'Register a new AutomationCafe desktop/web user account'
        }
        breadcrumbs={[
          { label: 'User Management', href: '/ac-users' },
          { label: isEditMode ? 'Edit User' : 'Create User' },
        ]}
        actions={
          <Link href={isEditMode && editId ? `/ac-users/${editId}` : '/ac-users'}>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Button>
          </Link>
        }
      />

      <Card className="max-w-3xl border-slate-200/80 dark:border-slate-800 bg-card shadow-none">
        <CardHeader className="px-6 py-4 border-b border-border/60 flex flex-row items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center">
            <UserPlus className="h-4 w-4" />
          </div>
          <div>
            <CardTitle className="text-sm font-semibold">User Account Details</CardTitle>
            <CardDescription className="text-[11px]">
              Synced live with AutomationCafe user directory
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="p-6">
          {isLoadingRecord ? (
            <div className="py-12 flex justify-center">
              <LoadingSpinner text="Loading user profile..." />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ac-username" className="text-xs font-semibold">
                    Username *
                  </Label>
                  <Input
                    id="ac-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. rohan_ca"
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ac-password" className="text-xs font-semibold">
                    {isEditMode ? 'Password (leave blank to keep unchanged)' : 'Password *'}
                  </Label>
                  <div className="relative">
                    <Input
                      id="ac-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isEditMode ? '•••••••• (unchanged)' : 'Enter password'}
                      className="h-9 pr-9 text-xs"
                      required={!isEditMode}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ac-fullname" className="text-xs font-semibold">
                    Full Name *
                  </Label>
                  <Input
                    id="ac-fullname"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Rohan Sharma"
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ac-email" className="text-xs font-semibold">
                    Email *
                  </Label>
                  <Input
                    id="ac-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. rohan@example.com"
                    className="h-9 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ac-mobile" className="text-xs font-semibold">
                    Mobile
                  </Label>
                  <Input
                    id="ac-mobile"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ac-profession" className="text-xs font-semibold">
                    Profession
                  </Label>
                  <Input
                    id="ac-profession"
                    value={profession}
                    onChange={(e) => setProfession(e.target.value)}
                    placeholder="e.g. Chartered Accountant"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ac-state" className="text-xs font-semibold">
                    State
                  </Label>
                  <Input
                    id="ac-state"
                    value={stateVal}
                    onChange={(e) => setStateVal(e.target.value)}
                    placeholder="e.g. Delhi"
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ac-device-limit" className="text-xs font-semibold">
                    Allowed Device Limit
                  </Label>
                  <Input
                    id="ac-device-limit"
                    type="number"
                    min="1"
                    value={allowedDeviceLimit}
                    onChange={(e) => setAllowedDeviceLimit(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/60">
                <Link href={isEditMode && editId ? `/ac-users/${editId}` : '/ac-users'}>
                  <Button type="button" variant="outline" size="sm" className="h-9 text-xs">
                    Cancel
                  </Button>
                </Link>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSaving}
                  className="h-9 px-4 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  {isEditMode ? 'Update User' : 'Create User'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CreateExternalUserPage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex justify-center">
          <LoadingSpinner text="Loading User form..." />
        </div>
      }
    >
      <UserFormInner />
    </Suspense>
  );
}
