"use client";

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Tag, Plus, RefreshCw, FolderTree } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

export function TicketCategoriesTab() {
  const [categories, setCategories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // New category form
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultPriority, setDefaultPriority] = useState('Medium');

  const fetchCategories = async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/tickets/categories/all');
      if (res.data?.success && res.data.data) {
        setCategories(res.data.data);
      }
    } catch {
      toast.error('Failed to load ticket categories');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Category name is required');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post('/tickets/categories', {
        name: name.trim(),
        description: description.trim() || undefined,
        defaultPriority,
      });

      if (res.data?.success) {
        toast.success(`Category "${name}" created successfully`);
        setIsDialogOpen(false);
        setName('');
        setDescription('');
        setDefaultPriority('Medium');
        fetchCategories();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to create category');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 py-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          <FolderTree className="h-4 w-4 text-indigo-600" />
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Support Ticket Categories & Classification
            </h3>
            <p className="text-xs text-slate-500">
              Define ticket routing departments, default priority levels, and SLA associations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchCategories}
            disabled={isLoading}
            className="h-8 text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>

          <Button
            size="sm"
            onClick={() => setIsDialogOpen(true)}
            className="h-8 text-xs font-semibold gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Plus className="h-3 w-3" /> Add Category
          </Button>
        </div>
      </div>

      <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
        <CardContent className="p-6">
          {isLoading ? (
            <div className="py-12 text-center">
              <LoadingSpinner size="md" text="Loading categories..." />
            </div>
          ) : categories.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No categories configured yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {categories.map((c) => (
                <div
                  key={c.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-2 hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                      {c.name}
                    </span>
                    <PriorityBadge priority={c.default_priority || 'Medium'} />
                  </div>
                  {c.description && (
                    <p className="text-xs text-slate-500 line-clamp-2">
                      {c.description}
                    </p>
                  )}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                    <span>Active SLA Rules</span>
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      {c.ticket_count !== undefined ? `${c.ticket_count} tickets` : 'Standard'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Category Modal */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Tag className="h-4 w-4 text-indigo-600" />
              Create Support Category
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateCategory} className="space-y-4 py-2 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="cat_name" className="text-xs font-semibold">Category Name *</Label>
              <Input
                id="cat_name"
                placeholder="e.g. Billing, Technical Support, Hardware"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 text-xs"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Default Priority Level</Label>
              <Select value={defaultPriority} onValueChange={setDefaultPriority}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Low" className="text-xs">Low</SelectItem>
                  <SelectItem value="Medium" className="text-xs">Medium</SelectItem>
                  <SelectItem value="High" className="text-xs">High</SelectItem>
                  <SelectItem value="Urgent" className="text-xs">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cat_desc" className="text-xs font-semibold">Description</Label>
              <Textarea
                id="cat_desc"
                placeholder="Brief purpose of this category..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                className="text-xs"
              />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button variant="outline" size="sm" type="button" onClick={() => setIsDialogOpen(false)} className="text-xs">
                Cancel
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={isSubmitting || !name.trim()}
                className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isSubmitting ? 'Creating...' : 'Create Category'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
