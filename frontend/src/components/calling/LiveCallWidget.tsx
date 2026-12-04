"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSocket } from '@/contexts/SocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { PhoneIncoming, PhoneOutgoing, Radio, X, ExternalLink, ShieldAlert, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface LiveCallEventPayload {
  id?: string;
  callId?: string;
  event?: string;
  type?: string;
  direction?: 'inbound' | 'outbound' | string;
  callType?: string;
  status?: string;
  from?: string;
  to?: string;
  callerNumber?: string;
  calleeNumber?: string;
  did?: string;
  agentExt?: string;
  agentName?: string;
  contactName?: string;
  customerId?: string;
  leadId?: string;
  flowName?: string;
  timestamp?: string;
}

export function LiveCallWidget() {
  const { socket } = useSocket();
  const { isAuthenticated } = useAuth();
  const [activeEvent, setActiveEvent] = useState<LiveCallEventPayload | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!socket || !isAuthenticated) return;

    const handleCallEvent = (payload: LiveCallEventPayload) => {
      const normalizedStatus = (payload.status || payload.event || '').toLowerCase();
      setActiveEvent(payload);
      setDismissed(false);

      if (normalizedStatus.includes('ring') || normalizedStatus.includes('init') || normalizedStatus.includes('answer')) {
        setElapsedSeconds(0);
      }

      if (
        normalizedStatus === 'completed' ||
        normalizedStatus === 'ended' ||
        normalizedStatus === 'missed' ||
        normalizedStatus === 'failed'
      ) {
        setTimeout(() => {
          setActiveEvent((curr) =>
            curr && (curr.callId === payload.callId || curr.id === payload.id) ? null : curr
          );
        }, 6000);
      }
    };

    socket.on('ivr:call_event', handleCallEvent);
    return () => {
      socket.off('ivr:call_event', handleCallEvent);
    };
  }, [socket, isAuthenticated]);

  useEffect(() => {
    if (!activeEvent) return;
    const status = (activeEvent.status || activeEvent.event || '').toLowerCase();
    const isEnded =
      status === 'completed' || status === 'ended' || status === 'missed' || status === 'failed';
    if (isEnded) return;

    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [activeEvent]);

  if (!isAuthenticated || !activeEvent || dismissed) {
    return null;
  }

  const isInbound = (activeEvent.direction || '').toLowerCase() === 'inbound';
  const ev = activeEvent as Record<string, any>;
  const phoneDisplay =
    (isInbound
      ? ev.caller_number || ev.callerNumber || ev.from || ev.customer_number
      : ev.customer_number || ev.calleeNumber || ev.to || ev.caller_number) || 'Unknown Number';
  const statusText = ev.status || ev.event || 'Active';
  const statusLower = statusText.toLowerCase();
  const isBlocked = statusLower.includes('block');
  const isEnded =
    statusLower === 'completed' ||
    statusLower === 'ended' ||
    statusLower === 'missed' ||
    statusLower === 'failed';

  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const formattedTimer = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const contactId = ev.customerId || ev.customer_id || ev.leadId || ev.lead_id;
  const contactHref = contactId
    ? `/contact-360?id=${contactId}`
    : `/calling/callers?search=${encodeURIComponent(phoneDisplay)}`;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 w-84 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card text-card-foreground shadow-lg animate-in slide-in-from-bottom-4 duration-200"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border bg-muted/40 rounded-t-xl">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            {!isEnded && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                isBlocked ? 'bg-rose-500' : isEnded ? 'bg-slate-400' : 'bg-emerald-500'
              }`}
            />
          </span>
          <span className="text-xs font-semibold tracking-wide uppercase text-foreground flex items-center gap-1.5">
            <Radio className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            Live IVR Call
          </span>
          <Badge variant="outline" className="text-[10px] h-5 px-1.5 font-medium capitalize">
            {statusText}
          </Badge>
        </div>
        <div className="flex items-center gap-1.5">
          {!isEnded && (
            <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
              {formattedTimer}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-foreground"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss live call notification"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground truncate">
              {ev.contactName || ev.contact_name || phoneDisplay}
            </p>
            <p className="text-xs font-mono text-muted-foreground truncate">{phoneDisplay}</p>
          </div>
          <div
            className={`p-2 rounded-lg shrink-0 ${
              isBlocked
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                : isInbound
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                  : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400'
            }`}
          >
            {isBlocked ? (
              <ShieldAlert className="h-4 w-4" />
            ) : isInbound ? (
              <PhoneIncoming className="h-4 w-4" />
            ) : (
              <PhoneOutgoing className="h-4 w-4" />
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-[11px] text-muted-foreground bg-muted/30 rounded-lg p-2 border border-border/60">
          <div>
            <span className="block text-[10px] uppercase tracking-wider">DID / Route</span>
            <span className="font-mono font-medium text-foreground truncate block">
              {ev.did || ev.did_number || ev.flowName || ev.call_flow_name || 'Direct'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider">Agent / Ext</span>
            <span className="font-medium text-foreground truncate block">
              {ev.agentName || ev.agent_name || (ev.agentExt || ev.agent_extension ? `Ext ${ev.agentExt || ev.agent_extension}` : 'Unassigned')}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <Link href={contactHref} className="flex-1">
            <Button size="sm" variant="outline" className="w-full h-7 text-xs gap-1">
              <ExternalLink className="h-3 w-3" />
              {contactId ? 'Open 360 View' : 'Caller Timeline'}
            </Button>
          </Link>
          <Link href="/calling/live">
            <Button size="sm" className="h-7 text-xs gap-1 bg-indigo-600 hover:bg-indigo-700 text-white">
              <Volume2 className="h-3 w-3" /> Monitor
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
