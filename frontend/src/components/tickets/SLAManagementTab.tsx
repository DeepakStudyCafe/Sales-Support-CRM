"use client";

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Clock, ShieldCheck, Edit2, RefreshCw } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

export function SLAManagementTab() {
  const [slaList, setSlaList] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingSla, setEditingSla] = useState<any | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit form state
  const [firstResponseHours, setFirstResponseHours] = useState('');
  const [resolutionHours, setResolutionHours] = useState('');
  const [workingHoursOnly, setWorkingHoursOnly] = useState(true);

  const fetchSla = async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/tickets/sla/all');
      if (res.data?.success && res.data.data) {
        setSlaList(res.data.data);
      }
    } catch {
      toast.error('Failed to load SLA policies');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSla();
  }, []);

  const openEditModal = (sla: any) => {
    setEditingSla(sla);
    setFirstResponseHours(String(sla.first_response_hours));
    setResolutionHours(String(sla.resolution_hours));
    setWorkingHoursOnly(Boolean(sla.working_hours_only));
  };

  const handleUpdateSla = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSla) return;

    setIsSubmitting(true);
    try {
      const res = await api.put(`/tickets/sla/${editingSla.id}`, {
        firstResponseHours: parseFloat(firstResponseHours),
        resolutionHours: parseFloat(resolutionHours),
        workingHoursOnly,
      });

      if (res.data?.success) {
        toast.success(`SLA policy for ${editingSla.priority} updated successfully`);
        setEditingSla(null);
        fetchSla();
      }
    } catch {
      toast.error('Failed to update SLA configuration');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 py-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Service Level Agreement (SLA) & Response Thresholds
            </h3>
            <p className="text-xs text-slate-500">
              Set target response times and resolution deadlines per ticket priority level
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchSla}
          disabled={isLoading}
          className="h-8 text-xs font-semibold gap-1.5"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
        <CardContent className="p-6">
          {isLoading ? (
            <div className="py-12 text-center">
              <LoadingSpinner size="md" text="Loading SLA policies..." />
            </div>
          ) : slaList.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No SLA policies defined.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {slaList.map((sla) => (
                <div
                  key={sla.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <PriorityBadge priority={sla.priority} />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEditModal(sla)}
                      className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
                    >
                      <Edit2 className="h-3 w-3 mr-1" /> Edit
                    </Button>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-500">
                      <span>First Response:</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                        {sla.first_response_hours}h
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-slate-500">
                      <span>Resolution Target:</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                        {sla.resolution_hours}h
                      </span>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Working Hours:</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {sla.working_hours_only ? 'Enabled' : '24x7 Calendar'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Modal */}
      {editingSla && (
        <Dialog open={!!editingSla} onOpenChange={(open) => !open && setEditingSla(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold flex items-center gap-2">
                <Clock className="h-4 w-4 text-emerald-600" />
                Configure SLA: {editingSla.priority} Priority
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleUpdateSla} className="space-y-4 py-2 text-xs">
              <div className="space-y-1.5">
                <Label htmlFor="first_resp" className="text-xs font-semibold">First Response Target (Hours) *</Label>
                <Input
                  id="first_resp"
                  type="number"
                  step="0.5"
                  value={firstResponseHours}
                  onChange={(e) => setFirstResponseHours(e.target.value)}
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="res_hours" className="text-xs font-semibold">Resolution Deadline (Hours) *</Label>
                <Input
                  id="res_hours"
                  type="number"
                  step="0.5"
                  value={resolutionHours}
                  onChange={(e) => setResolutionHours(e.target.value)}
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="space-y-0.5">
                  <Label className="text-xs font-semibold">Business Working Hours Only</Label>
                  <p className="text-[11px] text-slate-400">Do not count weekends and non-office hours</p>
                </div>
                <Switch
                  checked={workingHoursOnly}
                  onCheckedChange={setWorkingHoursOnly}
                />
              </div>

              <DialogFooter className="gap-2 pt-2">
                <Button variant="outline" size="sm" type="button" onClick={() => setEditingSla(null)} className="text-xs">
                  Cancel
                </Button>
                <Button
                  size="sm"
                  type="submit"
                  disabled={isSubmitting}
                  className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  {isSubmitting ? 'Updating...' : 'Save SLA Policy'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
