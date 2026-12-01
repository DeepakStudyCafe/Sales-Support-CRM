"use client";

import React, { useState, useEffect } from 'react';
import {
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  LogOut,
  User as UserIcon,
  Shield,
  Clock,
  Sparkles,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { NotificationBell } from '@/components/shared/NotificationBell';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from 'next-themes';
import Link from 'next/link';

interface HeaderProps {
  onToggleSidebar: () => void;
  isCollapsed?: boolean;
}

export function Header({ onToggleSidebar, isCollapsed = false }: HeaderProps) {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [istTime, setIstTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const formatted = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }).format(now);
      setIstTime(formatted);
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const initials = user
    ? `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || 'U'
    : 'U';

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-border/70 bg-white/80 dark:bg-slate-950/80 px-4 md:px-6 backdrop-blur-xl shadow-xs transition-all duration-300">
      {/* Top gradient accent hairline */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 opacity-90" />

      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleSidebar}
          className="h-9 w-9 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-indigo-500/10 hover:text-indigo-600 dark:hover:text-indigo-400 active:scale-95 transition-all duration-200"
          aria-label="Toggle menu"
          title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          <Menu className="h-5 w-5 md:hidden" />
          {isCollapsed ? (
            <PanelLeftOpen className="hidden md:block h-5 w-5" />
          ) : (
            <PanelLeftClose className="hidden md:block h-5 w-5" />
          )}
        </Button>

        {/* Live IST Clock Pill */}
        <div className="hidden lg:flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-gradient-to-r from-indigo-500/10 via-violet-500/10 to-sky-500/10 px-3.5 py-1.5 rounded-full border border-indigo-500/20 shadow-2xs">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
          <Clock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span className="tabular-nums tracking-wide">IST: {istTime || 'Loading...'}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {/* Quick Client 360 Explorer Pill */}
        <Link href="/contact-360" className="hidden sm:inline-flex">
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-3.5 rounded-full text-xs font-semibold gap-1.5 border-indigo-200/90 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-gradient-to-r hover:from-indigo-600 hover:to-violet-600 hover:text-white hover:border-transparent hover:shadow-md hover:shadow-indigo-500/25 transition-all duration-200"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Client 360°</span>
          </Button>
        </Link>

        {/* Real-time Notifications Bell */}
        <NotificationBell />

        {/* Theme Toggle Button */}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="relative h-9 w-9 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-indigo-500/10 hover:text-indigo-600 dark:hover:text-indigo-400 active:scale-95 transition-all duration-200"
          aria-label="Toggle theme"
          title="Switch Light / Dark Mode"
        >
          <Sun className="h-[18px] w-[18px] rotate-0 scale-100 transition-all duration-300 dark:-rotate-90 dark:scale-0 text-amber-500" />
          <Moon className="absolute h-[18px] w-[18px] rotate-90 scale-0 transition-all duration-300 dark:rotate-0 dark:scale-100 text-sky-400" />
        </Button>

        {/* Divider */}
        <div className="hidden sm:block h-6 w-px bg-border/80 mx-0.5" />

        {/* User Profile Dropdown Pill */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="group relative h-9 rounded-full pl-1 pr-2.5 gap-2 hover:bg-indigo-500/10 border border-transparent hover:border-indigo-500/20 transition-all duration-200"
            >
              <Avatar className="h-7 w-7 ring-2 ring-indigo-500/30 group-hover:ring-indigo-500/60 transition-all">
                <AvatarFallback className="bg-gradient-to-br from-indigo-500 to-violet-600 text-white font-bold text-[11px]">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="hidden md:flex flex-col items-start text-left">
                <span className="text-xs font-semibold text-foreground leading-none">
                  {user?.firstName} {user?.lastName}
                </span>
                <span className="text-[10px] text-muted-foreground leading-none mt-0.5">
                  {user?.roleName}
                </span>
              </div>
              <ChevronDown className="hidden md:block h-3.5 w-3.5 text-muted-foreground group-hover:text-indigo-500 transition-colors" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 shadow-xl rounded-xl border-border/80">
            <DropdownMenuLabel className="font-normal p-3">
              <div className="flex flex-col space-y-1.5">
                <p className="text-sm font-bold leading-none text-foreground">
                  {user?.firstName} {user?.lastName}
                </p>
                <p className="text-xs leading-none text-muted-foreground">{user?.email}</p>
                <div className="pt-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 px-2.5 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                    <Shield className="h-3 w-3" />
                    {user?.roleName}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings/general" className="cursor-pointer py-2">
                <UserIcon className="mr-2 h-4 w-4 text-indigo-500" />
                Profile Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive cursor-pointer py-2">
              <LogOut className="mr-2 h-4 w-4" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
