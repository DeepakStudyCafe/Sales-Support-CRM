"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Notification } from '@/types/notification';
import { notificationService } from '@/services/notification.service';
import { useSocket } from './SocketContext';
import { useAuth } from './AuthContext';
import { toast } from 'sonner';

function normalizeNotification(raw: any): Notification {
  let parsedData = raw?.data;
  if (typeof parsedData === 'string') {
    try {
      parsedData = JSON.parse(parsedData);
    } catch {
      parsedData = undefined;
    }
  }
  return {
    ...raw,
    isRead: raw?.isRead ?? Boolean(raw?.is_read),
    createdAt: raw?.createdAt || raw?.created_at,
    data: parsedData,
  };
}

export function getNotificationTargetUrl(notif: any): string | null {
  let data = notif?.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      data = null;
    }
  }
  const type = String(notif?.type || '').toLowerCase();
  const rawUrl = typeof data?.url === 'string' ? data.url : '';
  if (
    type.includes('task') ||
    data?.entityType === 'crm_task' ||
    rawUrl.startsWith('/task-tracker')
  ) {
    return rawUrl || '/task-tracker';
  }
  if (
    type.includes('followup') ||
    data?.entityType === 'followup' ||
    data?.entityType === 'lead' ||
    rawUrl.startsWith('/leads') ||
    rawUrl.startsWith('/contact-360') ||
    rawUrl.startsWith('/follow-ups')
  ) {
    return '/follow-ups';
  }
  if (rawUrl) return rawUrl;
  if (data?.entityType === 'ticket' && data?.entityId) {
    return `/tickets/${data.entityId}`;
  }
  return null;
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: number;
  isLoading: boolean;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  removeNotification: (id: string) => Promise<void>;
  refreshNotifications: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType>({
  notifications: [],
  unreadCount: 0,
  isLoading: false,
  markAsRead: async () => {},
  markAllAsRead: async () => {},
  removeNotification: async () => {},
  refreshNotifications: async () => {},
});

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, user } = useAuth();
  const { socket } = useSocket();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated || !user?.id) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    setIsLoading(true);
    try {
      const response = await notificationService.getNotifications({ page: 1, limit: 15 });
      if (response.data.success && response.data.data) {
        setNotifications(response.data.data.map(normalizeNotification));
      }
      const countRes = await notificationService.getUnreadCount();
      if (countRes.data.success && countRes.data.data) {
        setUnreadCount(countRes.data.data.count);
      }
    } catch {
      // Ignore initial notification load errors
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const removeNotification = useCallback(async (id: string) => {
    setNotifications((prev) => {
      const target = prev.find((n) => n.id === id);
      if (target && !target.isRead) {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
      return prev.filter((n) => n.id !== id);
    });
    try {
      await notificationService.deleteNotification(id);
    } catch {
      // Ignore
    }
  }, []);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications((prev) => {
        const target = prev.find((n) => n.id === id);
        if (target && !target.isRead) {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
        return prev.map((n) => (n.id === id ? { ...n, isRead: true } : n));
      });
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (!socket) return;

    const handleNewNotification = (rawNotif: any) => {
      const notif = normalizeNotification(rawNotif);
      const targetUrl = getNotificationTargetUrl(notif);
      setNotifications((prev) => [notif, ...prev]);
      setUnreadCount((prev) => prev + 1);
      toast.info(notif.title, {
        description: notif.body,
        action: targetUrl
          ? {
              label: 'View',
              onClick: () => {
                if (notif.id) void markAsRead(notif.id);
                router.push(targetUrl);
              },
            }
          : undefined,
      });
    };

    socket.on('notification:new', handleNewNotification);

    return () => {
      socket.off('notification:new', handleNewNotification);
    };
  }, [socket, router, markAsRead]);

  const markAllAsRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoading,
        markAsRead,
        markAllAsRead,
        removeNotification,
        refreshNotifications: fetchNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}

