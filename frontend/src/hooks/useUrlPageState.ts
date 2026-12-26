"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { PaginationMeta } from '@/types/api';

/**
 * Hydration-safe URL pagination sync (`?page=N&limit=M`) + table scroll persistence.
 * Ensures navigating between pages, updating rows, or returning from detail/edit routes
 * keeps the user on their exact page and scroll position instead of jumping back to Page 1.
 */
export function useUrlPageState(
  defaultLimit = 10,
  limitParamName: 'limit' | 'pageSize' = 'limit'
) {
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: defaultLimit,
    total: 0,
    totalPages: 1,
  });
  const [urlReady, setUrlReady] = useState(false);
  const lastSyncedSearchRef = useRef<string>('');

  // Read initial page & limit from URL after client mount (avoids SSR Suspense requirement)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const p = Math.max(1, Number(params.get('page') || 1) || 1);
    const l = Math.max(1, Number(params.get(limitParamName) || defaultLimit) || defaultLimit);
    lastSyncedSearchRef.current = params.toString();
    setPagination((prev) =>
      prev.page === p && prev.limit === l ? prev : { ...prev, page: p, limit: l }
    );
    setUrlReady(true);

    const handlePopState = () => {
      const next = new URLSearchParams(window.location.search);
      const np = Math.max(1, Number(next.get('page') || 1) || 1);
      const nl = Math.max(1, Number(next.get(limitParamName) || defaultLimit) || defaultLimit);
      lastSyncedSearchRef.current = next.toString();
      setPagination((prev) =>
        prev.page === np && prev.limit === nl ? prev : { ...prev, page: np, limit: nl }
      );
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [defaultLimit, limitParamName]);

  // Sync page & limit changes silently to the URL without triggering Next.js route reloads
  useEffect(() => {
    if (!urlReady || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (pagination.page > 1) {
      params.set('page', String(pagination.page));
    } else {
      params.delete('page');
    }
    if (pagination.limit !== defaultLimit) {
      params.set(limitParamName, String(pagination.limit));
    } else {
      params.delete(limitParamName);
    }
    const nextStr = params.toString();
    if (nextStr !== lastSyncedSearchRef.current) {
      lastSyncedSearchRef.current = nextStr;
      const nextUrl = nextStr ? `${window.location.pathname}?${nextStr}` : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [urlReady, pagination.page, pagination.limit, defaultLimit, limitParamName]);

  const applyServerPagination = useCallback(
    (next: Partial<PaginationMeta>, opts?: { preservePage?: boolean }) => {
      setPagination((prev) => {
        const merged = { ...prev, ...next };
        const safeTotalPages = Math.max(1, Number(merged.totalPages || 1));
        if (opts?.preservePage) {
          return {
            ...merged,
            page: Math.max(1, Math.min(prev.page, safeTotalPages)),
          };
        }
        return {
          ...merged,
          page: Math.max(1, Math.min(Number(merged.page || 1), safeTotalPages)),
        };
      });
    },
    []
  );

  return {
    pagination,
    setPagination,
    urlReady,
    applyServerPagination,
  };
}

/**
 * Simple scroll persistence hook for custom (non-DataTable) scrollable table containers.
 */
export function usePersistedTableScroll(
  storageNamespace: string,
  page: number,
  isReadyToRestore: boolean
) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingRestoreRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`crm_scroll:${storageNamespace}:p${page}`);
      if (saved !== null) {
        const val = Number(saved);
        if (Number.isFinite(val) && val > 0) {
          pendingRestoreRef.current = val;
        }
      }
    } catch {
      // ignore storage errors
    }
    // Only on initial mount for current page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      try {
        sessionStorage.setItem(`crm_scroll:${storageNamespace}:p${page}`, String(el.scrollTop));
      } catch {
        // ignore
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [storageNamespace, page]);

  useEffect(() => {
    if (isReadyToRestore && pendingRestoreRef.current !== null && scrollContainerRef.current) {
      const target = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = target;
        }
      });
    }
  }, [isReadyToRestore]);

  return scrollContainerRef;
}
