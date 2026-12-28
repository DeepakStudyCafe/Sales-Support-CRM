"use client";

import React, { useEffect, useState, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import axios from 'axios';
import { resolveApiBaseUrl } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Star,
  CheckCircle2,
  AlertTriangle,
  Headphones,
  Loader2,
  Send,
  Tag,
} from 'lucide-react';

interface TicketFeedbackContext {
  id: string;
  ticket_number: string;
  title: string;
  status: string;
  category_name?: string | null;
  customer_name?: string | null;
  resolved_by_name?: string | null;
  resolved_by_team_name?: string | null;
  csat_score?: number | null;
  csat_feedback?: string | null;
  csat_submitted_at?: string | null;
}

const RATING_LABELS: Record<number, { text: string; tone: string }> = {
  1: { text: 'Poor', tone: 'text-rose-700 bg-rose-50 border-rose-200' },
  2: { text: 'Fair', tone: 'text-orange-700 bg-orange-50 border-orange-200' },
  3: { text: 'Good', tone: 'text-amber-700 bg-amber-50 border-amber-200' },
  4: { text: 'Very Good', tone: 'text-sky-700 bg-sky-50 border-sky-200' },
  5: { text: 'Excellent', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
};

function getInitials(name?: string | null): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'SA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function TicketFeedbackContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const urlRating = Number(searchParams.get('rating') || 0);
  const hasValidUrlRating = urlRating >= 1 && urlRating <= 5;

  const [context, setContext] = useState<TicketFeedbackContext | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [rating, setRating] = useState<number>(hasValidUrlRating ? urlRating : 0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [feedback, setFeedback] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const autoSubmittedRef = useRef(false);

  const apiBase = resolveApiBaseUrl(typeof window !== 'undefined' ? window.location : undefined);

  useEffect(() => {
    if (!token) {
      setErrorMsg('Feedback link is missing a valid security token.');
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    const run = async () => {
      try {
        const res = await axios.get(`${apiBase}/public/ticket-feedback`, { params: { token } });
        if (cancelled) return;

        if (!res.data?.success || !res.data?.data) {
          setErrorMsg('Could not load ticket feedback details.');
          return;
        }

        const loaded: TicketFeedbackContext = res.data.data;
        setContext(loaded);
        if (loaded.csat_feedback) setFeedback(loaded.csat_feedback);

        // If client clicked a specific star inside the email, save that rating right away!
        if (hasValidUrlRating && !autoSubmittedRef.current) {
          autoSubmittedRef.current = true;
          setRating(urlRating);
          const saveRes = await axios.post(`${apiBase}/public/ticket-feedback`, {
            token,
            rating: urlRating,
            feedback: loaded.csat_feedback || undefined,
          });
          if (!cancelled && saveRes.data?.success) {
            if (saveRes.data.data) setContext(saveRes.data.data);
            setSubmitted(true);
          }
        } else if (loaded.csat_score && loaded.csat_score >= 1 && loaded.csat_score <= 5) {
          setRating(loaded.csat_score);
          setSubmitted(true);
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.response?.data?.message || 'This feedback link is invalid or has expired.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [token, apiBase, hasValidUrlRating, urlRating]);

  const handleStarClick = async (starValue: number) => {
    setRating(starValue);
    setNoteSaved(false);
    if (!token) return;
    setIsSubmitting(true);
    try {
      const res = await axios.post(`${apiBase}/public/ticket-feedback`, {
        token,
        rating: starValue,
        feedback: feedback.trim() || undefined,
      });
      if (res.data?.success) {
        if (res.data.data) setContext(res.data.data);
        setSubmitted(true);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to save your rating.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating < 1 || rating > 5) return;

    setIsSubmitting(true);
    try {
      const res = await axios.post(`${apiBase}/public/ticket-feedback`, {
        token,
        rating,
        feedback: feedback.trim() || undefined,
      });
      if (res.data?.success) {
        if (res.data.data) setContext(res.data.data);
        setSubmitted(true);
        setNoteSaved(true);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to save your feedback.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
          <p className="text-sm font-medium text-slate-600">
            {hasValidUrlRating ? 'Saving your rating...' : 'Loading feedback form...'}
          </p>
        </div>
      </div>
    );
  }

  if (errorMsg && !context) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-8 text-center shadow-sm space-y-3">
          <AlertTriangle className="h-12 w-12 text-amber-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Unable to Open Feedback Form</h1>
          <p className="text-sm text-slate-600">{errorMsg}</p>
        </div>
      </div>
    );
  }

  const agentName = context?.resolved_by_name || 'Support Team';
  const showTeam =
    context?.resolved_by_team_name &&
    context.resolved_by_team_name.toLowerCase() !== agentName.toLowerCase() &&
    context.resolved_by_team_name.toLowerCase() !== 'super admin';
  const activeStar = hoverRating || rating;
  const ratingMeta = activeStar >= 1 ? RATING_LABELS[activeStar] : null;

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-lg w-full rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {/* Clean Header */}
        <div className="px-6 py-5 border-b border-slate-100 bg-white">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Headphones className="h-4 w-4 text-indigo-600" /> AutomationCafe Support
            </span>
            {context?.ticket_number && (
              <span className="font-mono font-semibold text-slate-600">{context.ticket_number}</span>
            )}
          </div>
          <h1 className="text-lg font-bold text-slate-900 mt-2.5 leading-snug">
            {context?.title || 'Support Ticket Feedback'}
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-500">
            <span>Hi {context?.customer_name || 'there'}</span>
            {context?.category_name && (
              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                <Tag className="h-3 w-3" /> {context.category_name}
              </span>
            )}
            <span className="rounded bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 font-medium">
              {context?.status || 'Resolved'}
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Status Notice if auto-recorded */}
          {submitted && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div className="text-xs text-emerald-900">
                <p className="font-bold">
                  {noteSaved
                    ? 'Thank you! Your rating and comment have been saved.'
                    : `Recorded ${rating} / 5 stars for ${agentName}!`}
                </p>
                <p className="text-emerald-700 mt-0.5">
                  You can adjust your stars or add an optional note below anytime.
                </p>
              </div>
            </div>
          )}

          {/* Agent Row */}
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white font-bold text-xs">
              {getInitials(agentName)}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Handled By
              </p>
              <p className="text-sm font-bold text-slate-900 truncate">{agentName}</p>
              {showTeam && (
                <p className="text-xs text-slate-500">{context?.resolved_by_team_name}</p>
              )}
            </div>
          </div>

          {/* 5-Star Rating Row */}
          <div className="text-center space-y-2.5 pt-1">
            <p className="text-sm font-semibold text-slate-900">
              Rate your experience with {agentName}
            </p>
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = star <= activeStar;
                return (
                  <button
                    key={star}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleStarClick(star)}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    aria-label={`Rate ${star} out of 5 stars`}
                    className="group p-1 rounded-lg transition-transform hover:scale-110 focus:outline-none"
                  >
                    <Star
                      className={`h-9 w-9 transition-colors ${
                        filled
                          ? 'fill-amber-400 text-amber-500'
                          : 'text-slate-300 group-hover:text-amber-300'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            <div className="min-h-[24px] flex justify-center">
              {ratingMeta ? (
                <Badge variant="outline" className={`text-xs font-semibold px-2.5 py-0.5 ${ratingMeta.tone}`}>
                  {activeStar} / 5 &mdash; {ratingMeta.text}
                </Badge>
              ) : (
                <span className="text-xs text-slate-400">Click a star above — saves immediately</span>
              )}
            </div>
          </div>

          {/* Optional Comment Box */}
          <form onSubmit={handleSaveComment} className="space-y-3 pt-2 border-t border-slate-100">
            <label htmlFor="feedback-comment" className="block text-xs font-semibold text-slate-700">
              Add a quick comment for {agentName} (Optional)
            </label>
            <Textarea
              id="feedback-comment"
              value={feedback}
              onChange={(e) => {
                setFeedback(e.target.value);
                setNoteSaved(false);
              }}
              placeholder={`Share how ${agentName} helped or anything we can improve...`}
              rows={3}
              maxLength={1000}
              className="text-sm bg-white"
            />
            {errorMsg && (
              <p className="text-xs text-rose-600 font-medium">{errorMsg}</p>
            )}
            <Button
              type="submit"
              disabled={isSubmitting || rating < 1}
              className="w-full h-10 text-xs font-bold gap-2 bg-slate-900 hover:bg-slate-800 text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" /> {submitted ? 'Save Optional Comment' : 'Submit Rating'}
                </>
              )}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function TicketFeedbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        </div>
      }
    >
      <TicketFeedbackContent />
    </Suspense>
  );
}
