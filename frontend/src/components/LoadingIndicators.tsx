import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../services/api';

/**
 * Subscribe to active HTTP requests on ApiClient using React's concurrent-safe store hook.
 */
export function useApiPendingCount(): number {
  return useSyncExternalStore(api.subscribePending, api.getPendingCount, () => 0);
}

/**
 * Lightweight fixed top progress bar driven by active API calls.
 * Delays appearance by 100ms to prevent flicker on sub-100ms local/cached requests.
 */
export const TopProgressBar: React.FC = () => {
  const pendingCount = useApiPendingCount();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (pendingCount > 0) {
      const t = window.setTimeout(() => setVisible(true), 100);
      return () => window.clearTimeout(t);
    }
    const hideTimer = window.setTimeout(() => setVisible(false), 180);
    return () => window.clearTimeout(hideTimer);
  }, [pendingCount]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="h-full w-full bg-gradient-to-r from-teal-500 via-emerald-400 to-teal-700 animate-pulse" />
    </div>
  );
};

/**
 * Topbar live status pill that spins its sync icon whenever API requests are in flight.
 */
export const LiveSyncBadge: React.FC<{ liveConnected: boolean }> = ({ liveConnected }) => {
  const pendingCount = useApiPendingCount();
  const syncing = liveConnected && pendingCount > 0;

  return (
    <span
      className="hidden items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-flex"
      style={
        liveConnected
          ? { backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success-fg)' }
          : { backgroundColor: 'var(--status-warning-bg)', color: 'var(--status-warning-fg)' }
      }
      title={syncing ? 'Menyinkronkan data dengan server...' : liveConnected ? 'Koneksi API Live & Real-Time aktif' : 'Mode Pratinjau Offline'}
    >
      {syncing ? (
        <RefreshCw className="h-3 w-3 shrink-0 animate-spin" />
      ) : (
        <Sparkles className="h-3 w-3 shrink-0" />
      )}
      <span className="xl:hidden">{syncing ? 'Sync...' : liveConnected ? 'Live' : 'Pratinjau'}</span>
      <span className="hidden xl:inline">{syncing ? 'Menyinkronkan...' : liveConnected ? 'API Live • Real-Time' : 'Mode Pratinjau'}</span>
    </span>
  );
};

/**
 * Centered spinner + subtle skeleton card for full-screen Suspense / session boot states.
 */
export const PageLoadingSpinner: React.FC<{ label?: string; compact?: boolean }> = ({
  label = 'Memuat...',
  compact = false,
}) => (
  <div
    className={compact ? 'flex items-center justify-center p-6' : 'flex min-h-screen items-center justify-center p-6'}
    style={compact ? undefined : { backgroundColor: 'var(--bg-canvas)' }}
  >
    <div className="w-full max-w-xs space-y-3 rounded-2xl border bg-white p-5 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
      <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-700">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700" />
        <span>{label}</span>
      </div>
      <div className="space-y-2 animate-pulse">
        <div className="h-2.5 w-3/4 rounded-full bg-slate-200" />
        <div className="h-2.5 w-1/2 rounded-full bg-slate-100" />
      </div>
    </div>
  </div>
);

/**
 * Lightweight Tailwind skeleton placeholder for lazy-loaded ERP modules inside Suspense.
 */
export const ModuleSkeleton: React.FC<{ label?: string }> = ({ label = 'Memuat modul...' }) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between gap-3 rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
      <div className="flex items-center gap-2.5">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700" />
        <span className="text-xs font-semibold text-slate-600">{label}</span>
      </div>
      <div className="h-7 w-28 rounded-xl bg-slate-100 animate-pulse" />
    </div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 animate-pulse">
      {[0, 1, 2, 3].map((k) => (
        <div key={k} className="rounded-2xl border bg-white p-4 space-y-2" style={{ borderColor: 'var(--border-default)' }}>
          <div className="h-3 w-20 rounded bg-slate-200" />
          <div className="h-6 w-14 rounded bg-slate-100" />
        </div>
      ))}
    </div>
    <div className="rounded-2xl border bg-white p-5 space-y-3 animate-pulse" style={{ borderColor: 'var(--border-default)' }}>
      <div className="h-4 w-44 rounded bg-slate-200" />
      <div className="h-10 w-full rounded-xl bg-slate-100" />
      <div className="h-10 w-full rounded-xl bg-slate-100" />
      <div className="h-10 w-5/6 rounded-xl bg-slate-100" />
    </div>
  </div>
);
