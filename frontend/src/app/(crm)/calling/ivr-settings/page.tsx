"use client";

import React, { useState, useEffect } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { IvrWebhooksAndLogs } from '@/components/calling/IvrWebhooksAndLogs';
import { IvrPortalSettingsTabs } from '@/components/calling/IvrPortalSettingsTabs';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';

export default function IVRSettingsPage() {
  const [healthStatus, setHealthStatus] = useState<any>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isRegisteringWebhook, setIsRegisteringWebhook] = useState(false);
  const [isSyncingLogs, setIsSyncingLogs] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const webhookUrl = typeof window !== 'undefined'
    ? `${process.env.NEXT_PUBLIC_API_URL || `${window.location.protocol}//${window.location.hostname}/api/v1`}/calls/webhook`
    : '/api/v1/calls/webhook';

  const checkHealth = async () => {
    setIsChecking(true);
    try {
      const res = await api.get('/calls/health');
      setHealthStatus(res.data.data);
    } catch {
      setHealthStatus({
        connected: false,
        message: 'Could not connect to backend telephony service',
      });
    } finally {
      setIsChecking(false);
    }
  };

  const handleRegisterWebhook = async () => {
    setIsRegisteringWebhook(true);
    try {
      const res = await api.post('/calls/register-webhook', { webhookUrl });
      if (res.data?.success) {
        toast.success(res.data.message || 'Webhook successfully registered with IVR Solutions');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to register webhook with IVR Solutions');
    } finally {
      setIsRegisteringWebhook(false);
    }
  };

  const handleSyncLogs = async () => {
    setIsSyncingLogs(true);
    try {
      const res = await api.post('/calls/sync-logs');
      if (res.data?.success) {
        toast.success(res.data.message || 'Call logs & recordings synced from IVR Solutions');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to sync logs from IVR Solutions');
    } finally {
      setIsSyncingLogs(false);
    }
  };

  const handleCopyWebhook = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
    toast.success('Inbound webhook URL copied to clipboard');
  };

  useEffect(() => {
    checkHealth();
  }, []);

  const endpointsList = [
    {
      name: 'Click-to-Call (C2C) Bridge',
      method: 'POST / GET',
      endpoint: '/api/c2c_post | /api/c2c_get',
      params: 'token, did, ext_no, phone, custom_id',
      purpose: 'Connects agent extension with customer phone number in real time.',
      status: 'Integrated',
    },
    {
      name: 'Call Detail Records (CDR) & Audio',
      method: 'POST / GET',
      endpoint: '/api/call_logs',
      params: 'token, from_date, to_date, phone, type',
      purpose: 'Fetches historical call duration, status (Answered/Missed), and audio recording URL.',
      status: 'Integrated',
    },
    {
      name: 'Click-to-Call History Logs',
      method: 'GET / POST',
      endpoint: '/api/ctc_logs',
      params: 'token, from_date, to_date, phone, ext_no',
      purpose: 'Tracks dedicated Click-to-Call agent interaction records and durations.',
      status: 'Integrated',
    },
    {
      name: 'Real-Time Inbound & Hangup Webhook',
      method: 'POST',
      endpoint: '/api/add_webhook_url',
      params: 'token, webhookurl, secret_key',
      purpose: 'Receives live call events, customer inbound calls, and recording URLs to our server.',
      status: 'Active',
    },
    {
      name: 'Auto-Dialer Campaign Controller',
      method: 'POST',
      endpoint: '/api/change_dialer_status',
      params: 'token, dialer_id, status (start | pause | stop)',
      purpose: 'Automates campaign calling: starts, pauses, or stops auto-dialer queues.',
      status: 'Integrated',
    },
    {
      name: 'Add Contacts to Dialer Queue',
      method: 'POST',
      endpoint: '/api/add_to_dialer',
      params: 'token, dialer_id, phones (comma-separated)',
      purpose: 'Pushes filtered leads and customer phone numbers into active campaign queues.',
      status: 'Integrated',
    },
    {
      name: 'Agent Live Telephony State',
      method: 'POST',
      endpoint: '/api/toggle_agent_status',
      params: 'token, agent_id, status (active | inactive)',
      purpose: 'Sets agent availability in the IVR queue for inbound distribution.',
      status: 'Integrated',
    },
  ];

  return (
    <div className="space-y-6 max-w-7xl pb-16">
      <PageHeader
        title="Settings"
        subtitle="Calling & IVR settings, rules, permissions, note statuses, tags, webhooks, and API configuration"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling/history' },
          { label: 'IVR Settings' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncLogs}
              disabled={isSyncingLogs}
              className="h-9 gap-1.5 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingLogs ? 'animate-spin' : ''}`} />
              {isSyncingLogs ? 'Syncing...' : 'Sync Call Logs'}
            </Button>
            <Button
              size="sm"
              onClick={checkHealth}
              disabled={isChecking}
              className="h-9 gap-1.5 text-xs font-semibold bg-primary text-primary-foreground"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              Test API Connection
            </Button>
          </div>
        }
      />

      {/* Exact 12-item Left Vertical SETTINGS Navigation + Right Detail Panel */}
      <IvrPortalSettingsTabs
        healthStatus={healthStatus}
        webhookUrl={webhookUrl}
        isRegisteringWebhook={isRegisteringWebhook}
        copiedWebhook={copiedWebhook}
        onRegisterWebhook={handleRegisterWebhook}
        onCopyWebhook={handleCopyWebhook}
        onCheckHealth={checkHealth}
        endpointsList={endpointsList}
      />

      {/* Outbound Webhooks, Voicebots & API Execution Logs */}
      <IvrWebhooksAndLogs />
    </div>
  );
}
