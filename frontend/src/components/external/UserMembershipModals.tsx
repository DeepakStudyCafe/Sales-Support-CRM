"use client";

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import api from '@/services/api';
import { toast } from 'sonner';
import { Crown, Clock, Loader2, Infinity as InfinityIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getIstDateIso } from './externalFormat';

export interface ExternalPlan {
  PlanID: string | number;
  PlanName: string;
  AllowedModules?: string | null;
  IsActive?: boolean | number;
}

export interface ExternalUserSummary {
  UserID: string | number;
  Username?: string | null;
  FullName?: string | null;
  Email?: string | null;
  PlanID?: string | number | null;
  PlanName?: string | null;
  TrialExpiryDate?: string | null;
  PDFScannedLimit?: number | null;
  BankPDFScannedLimit?: number | null;
  RazorpayPaymentID?: string | null;
  IsPartialPayment?: boolean | number | null;
  PartialPaymentDetails?: string | null;
}

function addMonthsIst(months: number): string {
  const base = new Date(`${getIstDateIso(0)}T00:00:00.000Z`);
  base.setUTCMonth(base.getUTCMonth() + months);
  return base.toISOString().slice(0, 10);
}

interface UserActionModalProps {
  user: ExternalUserSummary | null;
  initialMode?: 'grant' | 'extend';
  onClose: () => void;
  onSuccess: () => void;
}

export function UserActionModal({
  user,
  initialMode = 'grant',
  onClose,
  onSuccess,
}: UserActionModalProps) {
  const [mode, setMode] = useState<'grant' | 'extend'>(initialMode);

  // Grant Membership state
  const [plans, setPlans] = useState<ExternalPlan[]>([]);
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>([]);
  const [isLifetime, setIsLifetime] = useState<boolean>(false);
  const [expiryDate, setExpiryDate] = useState<string>(() => addMonthsIst(12));
  const [razorpayPaymentId, setRazorpayPaymentId] = useState<string>('');
  const [isPartialPayment, setIsPartialPayment] = useState<boolean>(false);
  const [partialPaymentDetails, setPartialPaymentDetails] = useState<string>('');
  const [sendGrantEmail, setSendGrantEmail] = useState<boolean>(true);

  // Extend Trial state
  const [newExpiryDate, setNewExpiryDate] = useState<string>(() => getIstDateIso(7));
  const [pdfScannedLimit, setPdfScannedLimit] = useState<string>('25');
  const [bankPdfScannedLimit, setBankPdfScannedLimit] = useState<string>('15');
  const [resetScans, setResetScans] = useState<boolean>(false);
  const [sendTrialEmail, setSendTrialEmail] = useState<boolean>(true);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, user]);

  useEffect(() => {
    if (!user) return;
    setSelectedPlanIds(user.PlanID ? [String(user.PlanID)] : []);
    const hasExpiry = Boolean(user.TrialExpiryDate);
    setIsLifetime(!hasExpiry && Boolean(user.PlanID));
    setExpiryDate(hasExpiry ? String(user.TrialExpiryDate).slice(0, 10) : addMonthsIst(12));
    setRazorpayPaymentId(user.RazorpayPaymentID || '');
    setIsPartialPayment(Boolean(user.IsPartialPayment));
    setPartialPaymentDetails(user.PartialPaymentDetails || '');
    setSendGrantEmail(true);

    setNewExpiryDate(hasExpiry ? String(user.TrialExpiryDate).slice(0, 10) : getIstDateIso(15));
    setPdfScannedLimit(String(user.PDFScannedLimit ?? 25));
    setBankPdfScannedLimit(String(user.BankPDFScannedLimit ?? 15));
    setResetScans(false);
    setSendTrialEmail(true);

    api
      .get('/external-users/plans')
      .then((res) => {
        const raw: ExternalPlan[] = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data)
            ? res.data
            : [];
        setPlans(raw);
      })
      .catch(() => {});
  }, [user]);

  const sortedPlans = useMemo(() => {
    return [...plans].sort((a, b) => {
      const aAll = String(a.PlanName || '').toLowerCase().includes('all tools') ? 0 : 1;
      const bAll = String(b.PlanName || '').toLowerCase().includes('all tools') ? 0 : 1;
      if (aAll !== bAll) return aAll - bAll;
      return String(a.PlanName || '').localeCompare(String(b.PlanName || ''));
    });
  }, [plans]);

  const togglePlan = (id: string) => {
    setSelectedPlanIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (selectedPlanIds.length === 0) {
      toast.error('Select at least one subscription plan');
      return;
    }
    if (!isLifetime && !expiryDate) {
      toast.error('Select an expiry date or choose Lifetime');
      return;
    }

    setIsSubmitting(true);
    try {
      const numericPlanIds = selectedPlanIds.map((id) => (/^\d+$/.test(id) ? Number(id) : id));
      const res = await api.post(`/external-users/${user.UserID}/grant-premium`, {
        planIds: numericPlanIds,
        expiryDate: isLifetime ? null : expiryDate,
        razorpayPaymentId: razorpayPaymentId.trim() || undefined,
        isPartialPayment,
        partialPaymentDetails: isPartialPayment ? partialPaymentDetails.trim() || undefined : '',
        sendEmail: sendGrantEmail,
      });
      toast.success(res.data?.message || `Membership granted to ${user.FullName || user.Username}`);
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to grant membership');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newExpiryDate) {
      toast.error('New expiry date is required');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post(`/external-users/${user.UserID}/extend-trial`, {
        newExpiryDate,
        pdfScannedLimit: Number(pdfScannedLimit || 0),
        bankPdfScannedLimit: Number(bankPdfScannedLimit || 0),
        resetScans,
        sendEmail: sendTrialEmail,
      });
      toast.success(res.data?.message || `Trial extended for ${user.FullName || user.Username}`);
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to extend trial');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={!!user} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {mode === 'grant' ? (
              <Crown className="h-4 w-4 text-amber-500" />
            ) : (
              <Clock className="h-4 w-4 text-purple-600" />
            )}
            {mode === 'grant' ? 'Grant / Manage Membership' : 'Extend Trial & Quotas'}
          </DialogTitle>
          <DialogDescription className="text-xs">
            <strong className="text-foreground">{user?.FullName || user?.Username}</strong>{' '}
            {user?.Email ? `(${user.Email})` : ''}
          </DialogDescription>
        </DialogHeader>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-muted/60 border">
          <button
            type="button"
            onClick={() => setMode('grant')}
            className={cn(
              'flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-colors',
              mode === 'grant'
                ? 'bg-background text-foreground shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Crown className="h-3.5 w-3.5 text-amber-500" />
            Grant Membership
          </button>
          <button
            type="button"
            onClick={() => setMode('extend')}
            className={cn(
              'flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-colors',
              mode === 'extend'
                ? 'bg-background text-foreground shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Clock className="h-3.5 w-3.5 text-purple-600" />
            Extend Trial
          </button>
        </div>

        {mode === 'grant' ? (
          <form onSubmit={handleGrantSubmit} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Subscription Plans *</Label>
              <div className="max-h-40 overflow-y-auto rounded-lg border p-2 space-y-1 bg-muted/20">
                {sortedPlans.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-2 text-center">Loading plans...</p>
                ) : (
                  sortedPlans.map((plan) => {
                    const idStr = String(plan.PlanID);
                    const checked = selectedPlanIds.includes(idStr);
                    return (
                      <label
                        key={idStr}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-muted/60 cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePlan(idStr)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                        <span className="font-medium text-foreground flex-1">{plan.PlanName}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="grant-expiry" className="text-xs font-semibold">
                  Membership Expiry
                </Label>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { label: '1M', months: 1 },
                    { label: '3M', months: 3 },
                    { label: '6M', months: 6 },
                    { label: '1Y', months: 12 },
                  ].map((preset) => (
                    <Button
                      key={preset.label}
                      type="button"
                      size="sm"
                      variant={!isLifetime && expiryDate === addMonthsIst(preset.months) ? 'default' : 'outline'}
                      onClick={() => {
                        setIsLifetime(false);
                        setExpiryDate(addMonthsIst(preset.months));
                      }}
                      className="h-6 px-2 text-[11px]"
                    >
                      {preset.label}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant={isLifetime ? 'default' : 'outline'}
                    onClick={() => setIsLifetime(true)}
                    className={cn('h-6 px-2 text-[11px] gap-1', isLifetime && 'bg-[#00aeb5] hover:bg-[#008f95] text-white')}
                  >
                    <InfinityIcon className="h-3 w-3" />
                    Lifetime
                  </Button>
                </div>
              </div>
              {isLifetime ? (
                <div className="h-9 px-3 rounded-md border bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800 flex items-center text-xs font-semibold text-teal-700 dark:text-teal-300">
                  Lifetime Membership (No Expiry Date)
                </div>
              ) : (
                <Input
                  id="grant-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="h-9 text-xs"
                  required
                />
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="grant-rzp" className="text-xs font-semibold">
                Razorpay Payment ID (Optional)
              </Label>
              <Input
                id="grant-rzp"
                placeholder="e.g. pay_UEbiqQZjcB51Al"
                value={razorpayPaymentId}
                onChange={(e) => setRazorpayPaymentId(e.target.value)}
                className="h-9 text-xs"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border px-3 py-2 bg-muted/20">
              <div>
                <p className="text-xs font-semibold text-foreground">Partial Payment</p>
                <p className="text-[11px] text-muted-foreground">Mark this membership as partially paid</p>
              </div>
              <Switch checked={isPartialPayment} onCheckedChange={setIsPartialPayment} />
            </div>

            {isPartialPayment && (
              <div className="space-y-1.5">
                <Label htmlFor="partial-details" className="text-xs font-semibold">
                  Partial Payment Details
                </Label>
                <Textarea
                  id="partial-details"
                  rows={2}
                  placeholder="e.g. ₹5,000 paid via UPI, balance ₹6,800 pending"
                  value={partialPaymentDetails}
                  onChange={(e) => setPartialPaymentDetails(e.target.value)}
                  className="text-xs"
                />
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border px-3 py-2 bg-muted/20">
              <div>
                <p className="text-xs font-semibold text-foreground">Send Confirmation Email</p>
                <p className="text-[11px] text-muted-foreground">Email user about activated membership</p>
              </div>
              <Switch checked={sendGrantEmail} onCheckedChange={setSendGrantEmail} />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose} className="text-xs">
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="text-xs bg-[#00aeb5] hover:bg-[#008f95] text-white gap-1.5"
              >
                {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Grant Membership
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleExtendSubmit} className="space-y-4 pt-1">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="trial-expiry" className="text-xs font-semibold">
                  New Trial Expiry Date *
                </Label>
                <div className="flex items-center gap-1">
                  {[7, 15, 30].map((days) => (
                    <Button
                      key={days}
                      type="button"
                      size="sm"
                      variant={newExpiryDate === getIstDateIso(days) ? 'default' : 'outline'}
                      onClick={() => setNewExpiryDate(getIstDateIso(days))}
                      className="h-6 px-2 text-[11px]"
                    >
                      +{days}d
                    </Button>
                  ))}
                </div>
              </div>
              <Input
                id="trial-expiry"
                type="date"
                value={newExpiryDate}
                onChange={(e) => setNewExpiryDate(e.target.value)}
                className="h-9 text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pdf-limit" className="text-xs font-semibold">
                  PDF Scanned Limit
                </Label>
                <Input
                  id="pdf-limit"
                  type="number"
                  min="0"
                  value={pdfScannedLimit}
                  onChange={(e) => setPdfScannedLimit(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bank-limit" className="text-xs font-semibold">
                  Bank PDF Scanned Limit
                </Label>
                <Input
                  id="bank-limit"
                  type="number"
                  min="0"
                  value={bankPdfScannedLimit}
                  onChange={(e) => setBankPdfScannedLimit(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border px-3 py-2 bg-muted/20">
              <div>
                <p className="text-xs font-semibold text-foreground">Reset Scan Counters</p>
                <p className="text-[11px] text-muted-foreground">Reset used PDF &amp; Bank scan counts to 0</p>
              </div>
              <Switch checked={resetScans} onCheckedChange={setResetScans} />
            </div>

            <div className="flex items-center justify-between rounded-lg border px-3 py-2 bg-muted/20">
              <div>
                <p className="text-xs font-semibold text-foreground">Send Notification Email</p>
                <p className="text-[11px] text-muted-foreground">Email user about extended trial &amp; limits</p>
              </div>
              <Switch checked={sendTrialEmail} onCheckedChange={setSendTrialEmail} />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose} className="text-xs">
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="text-xs bg-purple-600 hover:bg-purple-700 text-white gap-1.5"
              >
                {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Extend Trial
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function GrantMembershipModal({
  user,
  onClose,
  onSuccess,
}: Omit<UserActionModalProps, 'initialMode'>) {
  return <UserActionModal user={user} initialMode="grant" onClose={onClose} onSuccess={onSuccess} />;
}

export function ExtendTrialModal({
  user,
  onClose,
  onSuccess,
}: Omit<UserActionModalProps, 'initialMode'>) {
  return <UserActionModal user={user} initialMode="extend" onClose={onClose} onSuccess={onSuccess} />;
}
