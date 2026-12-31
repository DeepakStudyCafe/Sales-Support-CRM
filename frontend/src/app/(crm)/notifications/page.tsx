"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDate } from '@/lib/utils';
import {
  Bell,
  CheckCheck,
  Check,
  Calendar,
  CalendarCheck,
  AlertCircle,
  PhoneCall,
  Headphones,
  UserCheck,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import api from '@/services/api';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { getNotificationTargetUrl, useNotifications } from '@/contexts/NotificationContext';

export default function NotificationsPage() {
  const router = useRouter();
  const {
    markAsRead: syncMarkAsRead,
    markAllAsRead: syncMarkAllAsRead,
    removeNotification: syncRemoveNotification,
  } = useNotifications();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const fetchNotifications = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/notifications', { params: { limit: 50 } });
      if (res.data.success && res.data.data) {
        setNotifications(res.data.data);
        if (res.data.meta?.unreadCount !== undefined) {
          setUnreadCount(res.data.meta.unreadCount);
        }
      }
    } catch {
      toast.error('Failed to load notifications');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const handleMarkAsRead = async (notif: any, navigate = false) => {
    const targetUrl = navigate ? getNotificationTargetUrl(notif) : null;
    if (!notif.is_read) {
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      await syncMarkAsRead(notif.id);
    }
    if (targetUrl) {
      router.push(targetUrl);
    }
  };

  const handleDeleteNotification = async (notif: any) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    if (!notif.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    await syncRemoveNotification(notif.id);
    toast.success('Notification deleted');
  };

  const handleMarkAllRead = async () => {
    setIsMarkingAll(true);
    try {
      await syncMarkAllAsRead();
      toast.success('All notifications marked as read');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      toast.error('Failed to mark all as read');
    } finally {
      setIsMarkingAll(false);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'task_assigned':
        return <CalendarCheck className="h-5 w-5 text-indigo-600" />;
      case 'followup_due':
      case 'followup_reminder':
        return <Calendar className="h-5 w-5 text-blue-500" />;
      case 'ticket_assigned':
      case 'ticket_created':
        return <Headphones className="h-5 w-5 text-indigo-500" />;
      case 'ticket_sla_breached':
        return <AlertCircle className="h-5 w-5 text-red-500" />;
      case 'lead_assigned':
        return <UserCheck className="h-5 w-5 text-emerald-500" />;
      case 'call_missed':
        return <PhoneCall className="h-5 w-5 text-amber-500" />;
      default:
        return <Bell className="h-5 w-5 text-primary" />;
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title="Notification Center"
        subtitle="Alerts, assignments, and SLA warnings"
        breadcrumbs={[{ label: 'Notifications' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleMarkAllRead}
              disabled={isMarkingAll || unreadCount === 0}
              className="gap-1.5"
            >
              <CheckCheck className="h-4 w-4" /> Mark All as Read
            </Button>
          </div>
        }
      />

      <div className="flex items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">All Notifications</span>
          {unreadCount > 0 && (
            <span className="bg-primary text-primary-foreground text-xs px-2 py-0.5 rounded-full font-medium">
              {unreadCount} unread
            </span>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={fetchNotifications} className="h-8 text-xs gap-1">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-muted-foreground">
          <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2" />
          Loading notifications...
        </div>
      ) : notifications.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Bell className="h-10 w-10 mx-auto mb-3 opacity-30" />
            <p className="font-semibold text-foreground">You&apos;re All Caught Up!</p>
            <p className="text-sm">No notifications to display right now.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {notifications.map((notif) => (
            <div
              key={notif.id}
              onClick={() => void handleMarkAsRead(notif, true)}
              className={`rounded-lg border p-4 cursor-pointer transition-all flex items-start justify-between gap-4 ${
                !notif.is_read
                  ? 'bg-primary/5 border-primary/30 shadow-sm'
                  : 'bg-card hover:bg-muted/30 border-border'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-full bg-muted mt-0.5 shrink-0">
                  {getIcon(notif.type)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className={`text-sm ${!notif.is_read ? 'font-bold text-foreground' : 'font-medium text-foreground/80'}`}>
                      {notif.title}
                    </h4>
                    {!notif.is_read && (
                      <span className="h-2 w-2 rounded-full bg-primary" />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                    {notif.body}
                  </p>
                  <span className="text-[11px] text-muted-foreground/70 mt-1 block">
                    {formatDate(notif.created_at)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {!notif.is_read && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-indigo-600"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleMarkAsRead(notif, false);
                    }}
                    title="Mark as read"
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteNotification(notif);
                  }}
                  title="Delete notification"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

