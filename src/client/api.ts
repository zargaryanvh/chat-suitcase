import { useCallback, useEffect, useRef, useState } from 'react';
import type { JobState } from '../shared/types';

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? 'POST' : 'GET'),
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

/** Fetch now and every intervalMs; returns data, error and a reload function. */
export function usePoll<T>(path: string | null, intervalMs = 0): { data: T | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const load = useCallback(() => {
    if (!path) return;
    api<T>(path).then((d) => { if (alive.current) { setData(d); setError(null); } }).catch((e: Error) => { if (alive.current) setError(e.message); });
  }, [path]);
  useEffect(() => {
    alive.current = true;
    load();
    if (!intervalMs) return () => { alive.current = false; };
    const id = setInterval(load, intervalMs);
    return () => { alive.current = false; clearInterval(id); };
  }, [load, intervalMs]);
  return { data, error, reload: load };
}

/** Start a server job and follow it until it finishes. */
export function useJob(onDone?: (j: JobState) => void): { job: JobState | null; start: (path: string, body?: unknown) => Promise<void>; error: string | null } {
  const [job, setJob] = useState<JobState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  const start = useCallback(async (path: string, body?: unknown) => {
    setError(null);
    try {
      const j = await api<JobState>(path, { body: body ?? {} });
      setJob(j);
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(async () => {
        const cur = await api<JobState | null>('/api/job').catch(() => null);
        if (!cur || cur.id !== j.id) return;
        setJob(cur);
        if (!cur.running) {
          if (timer.current) clearInterval(timer.current);
          doneRef.current?.(cur);
        }
      }, 800);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  return { job, start, error };
}

export function fmtDate(ms: number | null | undefined): string {
  if (!ms) return '-';
  return new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtGb(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}
