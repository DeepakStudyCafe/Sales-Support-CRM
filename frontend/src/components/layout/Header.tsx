"use client";

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Menu,
  Sun,
  Moon,
  LogOut,
  User as UserIcon,
  Shield,
  Clock,
  Sparkles,
  ChevronDown,
  Search,
  ArrowRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { menuItems } from './Sidebar';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface HeaderProps {
  onToggleSidebar: () => void;
}

export function Header({ onToggleSidebar }: HeaderProps) {
  const { user, logout, hasPermission } = useAuth();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const [istTime, setIstTime] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const searchableItems = useMemo(() => {
    if (!user) return [];
    const results: Array<{
      moduleTitle: string;
      title: string;
      href: string;
      icon: React.ElementType;
    }> = [];

    for (const item of menuItems) {
      if (item.children && item.children.length > 0) {
        for (const child of item.children) {
          const allowed =
            user.roleName === 'Super Admin' ||
            !child.module ||
            child.href === '/dashboard' ||
            hasPermission(child.module, child.submodule, child.action);
          if (allowed) {
            results.push({
              moduleTitle: item.title,
              title: child.title,
              href: child.href,
              icon: item.icon,
            });
          }
        }
      } else if (item.href) {
        const allowed =
          user.roleName === 'Super Admin' ||
          item.module === 'dashboard' ||
          item.module === 'notifications' ||
          hasPermission(item.module, item.submodule, item.action);
        if (allowed) {
          results.push({
            moduleTitle: 'General',
            title: item.title,
            href: item.href,
            icon: item.icon,
          });
        }
      }
    }
    return results;
  }, [user, hasPermission]);

  const filteredSearchItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return searchableItems.slice(0, 8);
    return searchableItems
      .filter(
        (entry) =>
          entry.title.toLowerCase().includes(q) ||
          entry.moduleTitle.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [searchableItems, searchQuery]);

  const initials = user
    ? `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || 'U'
    : 'U';

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full select-none items-center justify-between gap-3 border-b border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-slate-950/90 px-4 md:px-5 backdrop-blur-md shadow-2xs transition-colors duration-200">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleSidebar}
          className="md:hidden h-9 w-9 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 active:scale-95 transition-all duration-200 shrink-0"
          aria-label="Toggle menu"
        >
          <Menu className="h-5 w-5" />
        </Button>

        {/* Sidebar Module & Submodule Quick Search */}
        <div ref={searchRef} className="relative w-full max-w-sm">
          <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <Input
            ref={inputRef}
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filteredSearchItems.length > 0) {
                e.preventDefault();
                router.push(filteredSearchItems[0].href);
                setSearchOpen(false);
                setSearchQuery('');
              }
            }}
            placeholder="Search modules, pages... (Ctrl+K)"
            className="h-9 pl-9 pr-3 text-xs select-text rounded-xl bg-slate-100/80 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 focus-visible:ring-indigo-500"
          />

          {searchOpen && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-border bg-popover text-popover-foreground shadow-xl overflow-hidden">
              <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted/40 border-b border-border/60">
                {searchQuery.trim() ? `Matches (${filteredSearchItems.length})` : 'Quick Navigation'}
              </div>
              <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
                {filteredSearchItems.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                    No matching modules or pages found.
                  </div>
                ) : (
                  filteredSearchItems.map((entry) => {
                    const Icon = entry.icon;
                    return (
                      <button
                        key={`${entry.moduleTitle}-${entry.href}-${entry.title}`}
                        type="button"
                        onClick={() => {
                          router.push(entry.href);
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:bg-indigo-100 group-hover:text-indigo-600 dark:group-hover:bg-indigo-900/60 dark:group-hover:text-indigo-300">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">{entry.title}</div>
                            <div className="text-[10px] text-muted-foreground truncate">{entry.moduleTitle}</div>
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Quick Client 360 Explorer Pill (Right next to Search) */}
        <Link href="/contact-360" className="hidden sm:inline-flex shrink-0">
          <Button
            size="sm"
            variant="outline"
            className="h-9 px-3.5 rounded-xl text-xs font-semibold gap-1.5 border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 dark:hover:bg-indigo-600 dark:hover:text-white transition-all duration-200 shadow-2xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Client 360°</span>
          </Button>
        </Link>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {/* Live IST Clock Pill (Right-aligned) */}
        <div className="hidden lg:flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100/90 dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <Clock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span className="tabular-nums tracking-wide">{istTime || 'Loading...'}</span>
          <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">IST</span>
        </div>

        {/* Real-time Notifications Bell */}
        <NotificationBell />

        {/* Theme Toggle Button */}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="relative h-9 w-9 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 active:scale-95 transition-all duration-200"
          aria-label="Toggle theme"
          title="Switch Light / Dark Mode"
        >
          <Sun className="h-[18px] w-[18px] rotate-0 scale-100 transition-all duration-300 dark:-rotate-90 dark:scale-0 text-amber-500" />
          <Moon className="absolute h-[18px] w-[18px] rotate-90 scale-0 transition-all duration-300 dark:rotate-0 dark:scale-100 text-sky-400" />
        </Button>

        {/* Divider */}
        <div className="hidden sm:block h-6 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" />

        {/* User Profile Dropdown Pill */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="group relative h-9 rounded-full pl-1 pr-2.5 gap-2 hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent hover:border-slate-200 dark:hover:border-slate-800 transition-all duration-200"
            >
              <Avatar className="h-7 w-7 ring-2 ring-indigo-500/20 group-hover:ring-indigo-500/50 transition-all">
                <AvatarFallback className="bg-indigo-600 text-white font-bold text-[11px]">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="hidden md:flex flex-col items-start text-left">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-none">
                  {user?.firstName} {user?.lastName}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 leading-none mt-0.5">
                  {user?.roleName}
                </span>
              </div>
              <ChevronDown className="hidden md:block h-3.5 w-3.5 text-slate-400 group-hover:text-indigo-600 transition-colors" />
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
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                    <Shield className="h-3 w-3" />
                    {user?.roleName}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings/general" className="cursor-pointer py-2">
                <UserIcon className="mr-2 h-4 w-4 text-indigo-600" />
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
