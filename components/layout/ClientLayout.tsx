'use client'

import React from 'react';
import { LeftNav } from './LeftNav';
import { FirstVisitGuide } from '@/components/ui/FirstVisitGuide';
import { ensureUserIdentity, getUserId } from '@/lib/user-id';
import { useSessionStore } from '@/store/session-store';
import { CACHE_KEYS, staleWhileRevalidate, readCache, writeCache, removeCache } from '@/lib/cache/local-cache';
import { logPageLoadTiming } from '@/lib/performance-logger';
import type { Recommendation, ReviewItem, WeakPoint } from '@/engine/learning/recommendation-engine';

/**
 * Bootstrap data shape returned by /api/bootstrap.
 * Cached for 5 minutes to avoid re-fetching on every mount.
 */
interface BootstrapResponse {
  userId: string | null;
  pendingReviewCount: number;
  dueReviewCount: number;
  weakPoints: WeakPoint[];
  dueReviews: ReviewItem[];
  pendingNode: { nodeId: string; label: string } | null;
  lastSession: { id: string; theme: string; module: string } | null;
  hasActiveGoal: boolean;
  totalCompletedSessions: number;
  cefrLevel: string | null;
  recommendation: (Recommendation & {
    alternatives?: Recommendation[];
    summary?: string;
  }) | null;
}

const BOOTSTRAP_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/** NetworkInformation API (non-standard, available in Chromium browsers). */
interface NetworkInformation extends EventTarget {
  effectiveType?: string;
}

export function ClientLayout({ children }: { children: React.ReactNode }) {
  const mainRef = React.useRef<HTMLDivElement>(null);
  const bootstrapStarted = React.useRef(false);

  // --- 1. Identity-scoped bootstrap (local first, server refresh second) ---
  // This effect claims the bootstrap guard before the legacy block below.
  // Keeping the old block in place makes this change easy to roll back while
  // ensuring it is skipped once the new flow starts.
  React.useEffect(() => {
    if (bootstrapStarted.current) return;
    bootstrapStarted.current = true;

    const store = useSessionStore.getState();
    let cancelled = false;
    const applyBootstrap = (data: BootstrapResponse) => {
      if (cancelled) return;
      store.setBootstrap({
        userId: data.userId ?? null,
        pendingReviewCount: data.pendingReviewCount ?? 0,
        dueReviewCount: data.dueReviewCount ?? 0,
        weakPoints: data.weakPoints ?? [],
        dueReviews: data.dueReviews ?? [],
        pendingNode: data.pendingNode ?? null,
        lastSessionId: data.lastSession?.id ?? null,
        lastSessionTheme: data.lastSession?.theme ?? null,
        hasActiveGoal: data.hasActiveGoal ?? false,
        totalCompletedSessions: data.totalCompletedSessions ?? 0,
        cefrLevel: data.cefrLevel ?? null,
        recommendation: data.recommendation ?? null,
        loaded: true,
        loading: false,
        error: null,
      });
      if (data.lastSession?.id) store.setLastSessionId(data.lastSession.id);
    };

    const startBootstrap = async () => {
      const userId = getUserId() ?? await ensureUserIdentity();
      if (cancelled) return;
      const cacheOptions = { ttl: BOOTSTRAP_CACHE_TTL, userId };
      const cached = staleWhileRevalidate<BootstrapResponse>(
        CACHE_KEYS.BOOTSTRAP,
        async () => {
          const res = await fetch('/api/bootstrap', { credentials: 'same-origin' });
          if (!res.ok) throw new Error(`Bootstrap failed: ${res.status}`);
          return res.json() as Promise<BootstrapResponse>;
        },
        applyBootstrap,
        cacheOptions,
      );
      if (cached) applyBootstrap(cached);
      else store.setBootstrap({ loading: true });
    };

    void startBootstrap();
    return () => { cancelled = true; };
  }, []);

  // --- 3. Legacy bootstrap fallback (skipped by the guarded flow above) ---
  /*
  React.useEffect(() => {
    if (bootstrapStarted.current) return;
    bootstrapStarted.current = true;

    const store = useSessionStore.getState();

    // Show cached data immediately if available
    const cached = staleWhileRevalidate<BootstrapResponse>(
      CACHE_KEYS.BOOTSTRAP,
      async () => {
        const res = await fetch('/api/bootstrap', { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`Bootstrap failed: ${res.status}`);
        return res.json() as Promise<BootstrapResponse>;
      },
      (fresh) => {
        // Update store with fresh bootstrap data
        store.setBootstrap({
          userId: fresh.userId ?? null,
          pendingReviewCount: fresh.pendingReviewCount ?? 0,
          pendingNode: fresh.pendingNode ?? null,
          lastSessionId: fresh.lastSession?.id ?? null,
          lastSessionTheme: fresh.lastSession?.theme ?? null,
          hasActiveGoal: fresh.hasActiveGoal ?? false,
          totalCompletedSessions: fresh.totalCompletedSessions ?? 0,
          cefrLevel: fresh.cefrLevel ?? null,
          loaded: true,
          loading: false,
          error: null,
        });

        // Sync last session ID
        if (fresh.lastSession?.id) {
          store.setLastSessionId(fresh.lastSession.id);
        }
      },
      { ttl: BOOTSTRAP_CACHE_TTL },
    );

    if (cached) {
      // Hydrate store from cache immediately
      store.setBootstrap({
        userId: cached.userId ?? null,
        pendingReviewCount: cached.pendingReviewCount ?? 0,
        pendingNode: cached.pendingNode ?? null,
        lastSessionId: cached.lastSession?.id ?? null,
        lastSessionTheme: cached.lastSession?.theme ?? null,
        hasActiveGoal: cached.hasActiveGoal ?? false,
        totalCompletedSessions: cached.totalCompletedSessions ?? 0,
        cefrLevel: cached.cefrLevel ?? null,
        loaded: true,
        loading: false,
        error: null,
      });
    } else {
      // Mark as loading — nothing cached yet
      store.setBootstrap({ loading: true });
    }
  }, []);

  */

  // --- 2. Network status monitoring ---
  React.useEffect(() => {
    const store = useSessionStore.getState;

    // Network Information API (non-standard, only in Chromium)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const getConnection = () => (navigator as any).connection
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      || (navigator as any).mozConnection
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      || (navigator as any).webkitConnection as NetworkInformation | undefined;

    const updateStatus = () => {
      if (typeof navigator === 'undefined') return;
      const online = navigator.onLine;

      const conn = getConnection();
      if (online && conn?.effectiveType) {
        const slowTypes: string[] = ['slow-2g', '2g', '3g'];
        store().setNetworkStatus(slowTypes.includes(conn.effectiveType) ? 'slow' : 'online');
      } else {
        store().setNetworkStatus(online ? 'online' : 'offline');
      }
    };

    updateStatus();
    window.addEventListener('online', updateStatus);
    window.addEventListener('offline', updateStatus);

    const conn = getConnection();
    if (conn) {
      conn.addEventListener('change', updateStatus);
    }

    return () => {
      window.removeEventListener('online', updateStatus);
      window.removeEventListener('offline', updateStatus);
      if (conn) {
        conn.removeEventListener('change', updateStatus);
      }
    };
  }, []);

  // --- 4. Offline sync: flush queued review results when online ---
  const networkStatus = useSessionStore(s => s.networkStatus);
  React.useEffect(() => {
    if (networkStatus !== 'online') return;

    let cancelled = false;
    const flushSyncQueue = async () => {
      const userId = getUserId();
      const queue = readCache<Array<{ id: string; userId?: string | null; operationId?: string; update: Record<string, unknown> }>>(
        'sync_queue',
        { userId },
      );
      if (!queue || queue.length === 0) return;

      const { supabase } = await import('@/lib/db/supabase-client');
      const remaining: typeof queue = [];

      for (const item of queue) {
        if (cancelled) {
          remaining.push(item);
          continue;
        }
        try {
          const { error } = await supabase
            .from('error_records')
            .update(item.update)
            .eq('id', item.id)
            .eq('user_id', item.userId || userId);
          if (error) {
            // Keep in queue for next retry
            remaining.push(item);
          }
          // On success, don't re-add (dedup)
        } catch {
          remaining.push(item);
        }
      }

      // Write back remaining items
      if (remaining.length > 0) {
        writeCache('sync_queue', remaining, { userId });
      } else {
        removeCache('sync_queue');
      }
    };

    flushSyncQueue();
    return () => { cancelled = true; };
  }, [networkStatus]);

  // --- 5. Performance logging ---
  React.useEffect(() => {
    logPageLoadTiming();
  }, []);

  return (
    <div ref={mainRef} className="relative w-full h-dvh bg-app-bg text-text-primary font-sans selection:bg-brand-accent/30 overflow-hidden">

      {/* HTML Ambient Flowing Media Background */}
      <div className="absolute inset-0 z-0 pointer-events-none">
        <div className="absolute top-[-20%] left-[-10%] w-[70%] h-[70%] bg-brand-accent/10 rounded-full blur-[120px] mix-blend-screen animate-ambient-flow" style={{ animationDuration: '20s' }}></div>
        <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] bg-brand-hint/10 rounded-full blur-[100px] mix-blend-screen animate-ambient-flow" style={{ animationDuration: '25s', animationDelay: '-5s' }}></div>

        {/* Subtle noise texture overlay - hidden on mobile for GPU optimization */}
        <div className="absolute inset-0 opacity-[0.03] mix-blend-overlay hidden md:block" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=%220 0 200 200%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22noiseFilter%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.65%22 numOctaves=%223%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23noiseFilter)%22/%3E%3C/svg%3E")' }}></div>
      </div>

      <LeftNav />

      <FirstVisitGuide />

      <div className="absolute inset-0 z-10 overflow-hidden" style={{ transform: 'translate3d(0, 0, 0)' }}>
        {children}
      </div>
    </div>
  );
}
