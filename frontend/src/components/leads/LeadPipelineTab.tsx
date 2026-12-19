"use client";

import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Phone, ArrowRight, User, Plus, RefreshCw, Kanban } from 'lucide-react';
import api from '@/services/api';
import { DEFAULT_LEAD_STATUSES, fetchLeadStatuses } from '@/lib/leadStatuses';
import Link from 'next/link';
import { toast } from 'sonner';

const STAGE_STYLE_MAP: Record<string, { color: string; pill: string }> = {
  new: { color: 'border-t-sky-500', pill: 'bg-sky-50 text-sky-700' },
  assigned: { color: 'border-t-indigo-500', pill: 'bg-indigo-50 text-indigo-700' },
  contacted: { color: 'border-t-amber-500', pill: 'bg-amber-50 text-amber-700' },
  interested: { color: 'border-t-teal-500', pill: 'bg-teal-50 text-teal-700' },
  'not connected': { color: 'border-t-slate-400', pill: 'bg-slate-100 text-slate-700' },
  'not interested': { color: 'border-t-red-500', pill: 'bg-red-50 text-red-700' },
  'follow-up': { color: 'border-t-purple-500', pill: 'bg-purple-50 text-purple-700' },
  converted: { color: 'border-t-emerald-500', pill: 'bg-emerald-50 text-emerald-700' },
  lost: { color: 'border-t-rose-500', pill: 'bg-rose-50 text-rose-700' },
};

interface LeadPipelineTabProps {
  onAddLead?: () => void;
}

export function LeadPipelineTab({ onAddLead }: LeadPipelineTabProps) {
  const [stageNames, setStageNames] = useState<string[]>([...DEFAULT_LEAD_STATUSES]);
  const [leadsByStage, setLeadsByStage] = useState<Record<string, any[]>>({});
  const [isLoading, setIsLoading] = useState(true);

  const stages = stageNames.map((name) => {
    const style = STAGE_STYLE_MAP[name.toLowerCase()] || {
      color: 'border-t-slate-400',
      pill: 'bg-slate-100 text-slate-700',
    };
    return { id: name, title: name, ...style };
  });

  const fetchLeads = async () => {
    setIsLoading(true);
    try {
      const [statusList, res] = await Promise.all([
        fetchLeadStatuses(),
        api.get('/leads?limit=150'),
      ]);
      setStageNames(statusList);
      if (res.data?.success && res.data.data) {
        const grouped: Record<string, any[]> = {};
        for (const st of statusList) {
          grouped[st] = [];
        }

        res.data.data.forEach((lead: any) => {
          const st = lead.status || 'New';
          if (!grouped[st]) grouped[st] = [];
          grouped[st].push(lead);
        });
        setLeadsByStage(grouped);
      }
    } catch {
      toast.error('Failed to load pipeline leads');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads();
  }, []);

  const moveStage = async (leadId: string, currentStage: string, newStage: string) => {
    try {
      const res = await api.put(`/leads/${leadId}`, { status: newStage });
      if (res.data?.success) {
        toast.success(`Lead moved to ${newStage}`);
        fetchLeads();
      }
    } catch {
      toast.error('Failed to update stage');
    }
  };

  return (
    <div className="space-y-4 py-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          <Kanban className="h-4 w-4 text-indigo-600" />
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Interactive Lead Pipeline Kanban
            </h3>
            <p className="text-xs text-slate-500">
              Drag or advance prospective deals through qualification stages
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchLeads}
            disabled={isLoading}
            className="h-8 text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>

          {onAddLead && (
            <Button
              size="sm"
              onClick={onAddLead}
              className="h-8 text-xs font-semibold gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <Plus className="h-3 w-3" /> Add Lead
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="py-20 text-center">
          <LoadingSpinner size="lg" text="Loading visual pipeline board..." />
        </div>
      ) : (
        <div className="flex gap-3.5 overflow-x-auto pb-4">
          {stages.map((stage) => {
            const stageLeads = leadsByStage[stage.id] || [];
            return (
              <div
                key={stage.id}
                className={`flex flex-col rounded-xl border border-t-4 bg-slate-50/50 dark:bg-slate-900/40 p-3 min-w-[235px] w-[235px] shrink-0 border-slate-200 dark:border-slate-800 ${stage.color}`}
              >
                {/* Stage Header */}
                <div className="flex items-center justify-between mb-3 px-1">
                  <h4 className="text-[11px] font-bold tracking-tight text-slate-700 dark:text-slate-300 uppercase">
                    {stage.title}
                  </h4>
                  <span className={`flex h-5 px-1.5 items-center justify-center rounded-full text-[10px] font-bold border ${stage.pill}`}>
                    {stageLeads.length}
                  </span>
                </div>

                {/* Cards Container */}
                <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[calc(100vh-280px)] pr-0.5">
                  {stageLeads.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-xs text-slate-400">
                      No leads in this stage
                    </div>
                  ) : (
                    stageLeads.map((lead: any) => (
                      <Card
                        key={lead.id}
                        className="p-3 shadow-2xs hover:shadow-sm transition-all duration-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      >
                        <div className="flex items-start justify-between gap-1 mb-1">
                          <Link
                            href={`/contact-360?id=${lead.id}`}
                            className="font-bold text-xs text-indigo-600 hover:underline line-clamp-1"
                          >
                            {lead.first_name} {lead.last_name || ''}
                          </Link>
                          {lead.priority && <PriorityBadge priority={lead.priority} />}
                        </div>

                        {lead.company && (
                          <p className="text-[11px] text-slate-500 font-medium mb-2 line-clamp-1">
                            {lead.company}
                          </p>
                        )}

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 font-mono">
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {lead.phone}
                          </span>
                        </div>

                        <div className="flex items-center justify-between pt-2 mt-1">
                          <span className="text-[10px] text-slate-400 flex items-center gap-0.5 truncate max-w-[90px]" title={lead.assigned_to_name}>
                            <User className="h-2.5 w-2.5" />
                            {lead.assigned_to_name ? lead.assigned_to_name.split(' ')[0] : 'Unassigned'}
                          </span>

                          {/* Quick stage advance */}
                          {stage.id !== 'Converted' && stage.id !== 'Lost' && (
                            <button
                              type="button"
                              onClick={() => {
                                const currentIndex = stages.findIndex((s) => s.id === stage.id);
                                if (currentIndex < stages.length - 1) {
                                  moveStage(lead.id, stage.id, stages[currentIndex + 1].id);
                                }
                              }}
                              className="text-[10px] font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-0.5 transition-colors"
                              title="Advance to next stage"
                            >
                              Advance <ArrowRight className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      </Card>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
