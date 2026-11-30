"use client";

import React, { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Tag, Plus, RefreshCw, Compass } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

export function LeadSourcesTab() {
  const [sources, setSources] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [newSourceName, setNewSourceName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchSources = async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/leads/sources');
      if (res.data?.success && res.data.data) {
        setSources(res.data.data);
      }
    } catch {
      toast.error('Failed to load lead sources');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSources();
  }, []);

  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceName.trim()) {
      toast.error('Source name is required');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post('/leads/sources', { name: newSourceName.trim() });
      if (res.data?.success) {
        toast.success(`Source "${newSourceName}" added successfully`);
        setModalOpen(false);
        setNewSourceName('');
        fetchSources();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to add source');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 py-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-indigo-600" />
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Lead Marketing Sources & Acquisition Channels
            </h3>
            <p className="text-xs text-slate-500">
              Manage lead generation sources, ads, campaign origins, and partner references
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchSources}
            disabled={isLoading}
            className="h-8 text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>

          <Button
            size="sm"
            onClick={() => setModalOpen(true)}
            className="h-8 text-xs font-semibold gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Plus className="h-3 w-3" /> Add Lead Source
          </Button>
        </div>
      </div>

      <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
        <CardContent className="p-6">
          {isLoading ? (
            <div className="py-12 text-center">
              <LoadingSpinner size="md" text="Loading lead sources..." />
            </div>
          ) : sources.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No lead sources configured yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {sources.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors shadow-2xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800 flex items-center justify-center shrink-0">
                      <Tag className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {s.name}
                      </span>
                      {s.lead_count !== undefined && (
                        <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {s.lead_count} Leads
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Source Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Tag className="h-4 w-4 text-indigo-600" />
              Add Lead Source
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateSource} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="source_name" className="text-xs font-semibold">
                Source Channel Name *
              </Label>
              <Input
                id="source_name"
                placeholder="e.g. Google Ads, WhatsApp Campaign, Referral"
                value={newSourceName}
                onChange={(e) => setNewSourceName(e.target.value)}
                className="h-9 text-xs"
                required
              />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button variant="outline" size="sm" type="button" onClick={() => setModalOpen(false)} className="text-xs">
                Cancel
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={isSubmitting || !newSourceName.trim()}
                className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isSubmitting ? 'Saving...' : 'Add Source'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
