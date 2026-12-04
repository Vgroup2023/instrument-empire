'use client';

import { useEffect, useSyncExternalStore } from 'react';

export interface ShellContext {
  organizations: { id: string; name: string }[];
  active: { organizationId: string; organizationName: string | null; teamId: string | null };
  teams: { id: string; name: string }[];
}
export interface Shell {
  urgent: number;
  waiting: number;
  team: number;
  chat: number;
  context: ShellContext | null;
}

// One request fills every part of the top bar (the bells and the organization switcher). It starts after the page has
// painted, so it never competes with the page itself, and it is shared, so the bar makes one request, not one per part.
let data: Shell | null = null;
let inflight: Promise<void> | null = null;
let lastAt = 0;
const listeners = new Set<() => void>();
const MIN_GAP_MS = 20_000;

export function loadShell(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && data && Date.now() - lastAt < MIN_GAP_MS) return Promise.resolve();
  inflight = fetch('/api/dashboard/shell', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((s: Shell | null) => {
      if (s) {
        data = s;
        lastAt = Date.now();
        listeners.forEach((l) => l());
      }
    })
    .catch(() => {})
    .finally(() => { inflight = null; });
  return inflight;
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

/** The top bar's data. Null until it has arrived. */
export function useShell(): Shell | null {
  const value = useSyncExternalStore(subscribe, () => data, () => null);
  useEffect(() => {
    // Let the page paint first; an idle moment, or a short wait where the browser has no idle callback.
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => { void loadShell(); }, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(() => { void loadShell(); }, 400);
    return () => clearTimeout(t);
  }, []);
  return value;
}
