import { useEffect, useRef } from 'react';

const CHANNEL_NAME = 'assya_erp_realtime_v1';
const STORAGE_PING_KEY = 'assya_erp_rt_ping_v1';

/**
 * Broadcasts a lightweight signal across open tabs in the same browser
 * whenever any mutation (create/update/delete/upload or public booking/self-reg) succeeds.
 */
export function emitRealtimeMutation(topic = 'all'): void {
  if (typeof window === 'undefined') return;
  const payload = { topic, ts: Date.now() };
  try {
    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      bc.postMessage(payload);
      bc.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
  try {
    window.localStorage.setItem(STORAGE_PING_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Visibility-aware, overlap-safe background polling hook with instant wakeup
 * on tab focus, visibility restore, and cross-tab BroadcastChannel mutations.
 */
export function useRealtimePoll(
  callback: () => void | Promise<void>,
  intervalMs: number,
  enabled = true,
  options?: { runOnMount?: boolean },
): void {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  const inFlightRef = useRef(false);
  const lastRunAtRef = useRef(0);
  const runOnMount = options?.runOnMount ?? false;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let cancelled = false;

    const trigger = (minGapMs = 1200) => {
      if (cancelled || inFlightRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastRunAtRef.current < minGapMs) return;

      inFlightRef.current = true;
      lastRunAtRef.current = now;
      Promise.resolve(cbRef.current())
        .catch(() => {
          // Non-fatal background sync error
        })
        .finally(() => {
          inFlightRef.current = false;
        });
    };

    if (runOnMount) {
      trigger(0);
    }

    const timer = window.setInterval(() => {
      trigger(Math.min(1500, Math.floor(intervalMs / 2)));
    }, intervalMs);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        trigger(1200);
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_PING_KEY && ev.newValue) {
        trigger(300);
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel(CHANNEL_NAME);
        bc.onmessage = () => {
          trigger(300);
        };
      }
    } catch {
      bc = null;
    }

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('storage', onStorage);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('storage', onStorage);
      if (bc) {
        bc.close();
      }
    };
  }, [enabled, intervalMs, runOnMount]);
}
