'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { LiveSnapshot } from '@/lib/live-metrics';

type LiveContextValue = {
  live: LiveSnapshot | null;
  loading: boolean;
  error: string | null;
  lastUpdatedAt: Date | null;
  paused: boolean;
  setPaused: (paused: boolean) => void;
  refresh: () => Promise<void>;
  connected: boolean;
};

const LiveContext = createContext<LiveContextValue | null>(null);

const ACTIVE_POLL_MS = 1_500;
const IDLE_POLL_MS = 5_000;
const TICK_COOLDOWN_MS = 3_000;

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [paused, setPaused] = useState(false);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const tickingRef = useRef<Set<string>>(new Set());
  const lastTickAtRef = useRef<Map<string, number>>(new Map());
  const hasActiveWorkRef = useRef(false);
  const pausedRef = useRef(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const pumpDueCampaigns = useCallback((snapshot: LiveSnapshot) => {
    if (snapshot.qstashConfigured || !snapshot.dueCampaignIds?.length) return;
    const now = Date.now();
    for (const campaignId of snapshot.dueCampaignIds) {
      if (tickingRef.current.has(campaignId)) continue;
      const lastTick = lastTickAtRef.current.get(campaignId) ?? 0;
      if (now - lastTick < TICK_COOLDOWN_MS) continue;
      tickingRef.current.add(campaignId);
      lastTickAtRef.current.set(campaignId, now);
      fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/tick`, {
        method: 'POST',
        cache: 'no-store',
      })
        .catch(() => {})
        .finally(() => {
          tickingRef.current.delete(campaignId);
        });
    }
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fetchSnapshot = useCallback(async (isManual = false) => {
    if (inFlightRef.current && !isManual) return;
    inFlightRef.current = true;
    try {
      const res = await fetch('/api/live', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) {
          if (mountedRef.current) setError('Session expirée');
          return;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const snapshot = (await res.json()) as LiveSnapshot;
      if (!mountedRef.current) return;
      hasActiveWorkRef.current = snapshot.hasActiveWork;
      setLive(snapshot);
      setError(null);
      setLastUpdatedAt(new Date());
      setLoading(false);
      pumpDueCampaigns(snapshot);
    } catch {
      if (!mountedRef.current) return;
      setError('Reconnexion…');
      setLoading(false);
    } finally {
      inFlightRef.current = false;
    }
  }, [pumpDueCampaigns]);

  const scheduleNext = useCallback(() => {
    clearTimer();
    if (!mountedRef.current || pausedRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const delay = hasActiveWorkRef.current ? ACTIVE_POLL_MS : IDLE_POLL_MS;
    timerRef.current = window.setTimeout(async () => {
      await fetchSnapshot(false);
      scheduleNext();
    }, delay);
  }, [clearTimer, fetchSnapshot]);

  const refresh = useCallback(async () => {
    await fetchSnapshot(true);
    scheduleNext();
  }, [fetchSnapshot, scheduleNext]);

  useEffect(() => {
    mountedRef.current = true;
    if (!paused) {
      void fetchSnapshot(false).then(() => scheduleNext());
    } else {
      clearTimer();
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !pausedRef.current) {
        void fetchSnapshot(false).then(() => scheduleNext());
      } else {
        clearTimer();
      }
    };
    const onOnline = () => {
      if (!pausedRef.current) {
        void fetchSnapshot(false).then(() => scheduleNext());
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      mountedRef.current = false;
      clearTimer();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [paused, fetchSnapshot, scheduleNext, clearTimer]);

  const value = useMemo<LiveContextValue>(
    () => ({
      live,
      loading,
      error,
      lastUpdatedAt,
      paused,
      setPaused,
      refresh,
      connected: Boolean(live && !error && !paused),
    }),
    [live, loading, error, lastUpdatedAt, paused, refresh],
  );

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLiveOptional(): LiveContextValue | null {
  return useContext(LiveContext);
}

export function useLive(): LiveContextValue {
  const ctx = useContext(LiveContext);
  if (ctx) return ctx;
  return {
    live: null,
    loading: false,
    error: null,
    lastUpdatedAt: null,
    paused: false,
    setPaused: () => {},
    refresh: async () => {},
    connected: false,
  };
}

export function LiveNumber({
  value,
  className = '',
}: {
  value: number;
  className?: string;
}) {
  const prevRef = useRef<number>(value);
  const [pulse, setPulse] = useState<'none' | 'up' | 'down'>('none');

  useEffect(() => {
    if (prevRef.current === value) return;
    const dir = value > prevRef.current ? 'up' : 'down';
    prevRef.current = value;
    setPulse(dir);
    const t = window.setTimeout(() => setPulse('none'), 900);
    return () => window.clearTimeout(t);
  }, [value]);

  const pulseClass = pulse === 'up' ? ' live-num-up' : pulse === 'down' ? ' live-num-down' : '';
  return (
    <span className={`live-tabular${pulseClass}${className ? ` ${className}` : ''}`}>
      {value.toLocaleString('fr-FR')}
    </span>
  );
}
