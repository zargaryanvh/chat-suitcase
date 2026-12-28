// Run log: one JSON line per event, a file per month, kept about 90 days.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LogEntry, Profile } from '../shared/types.js';

function logDir(p: Profile | null): string {
  if (p) {
    const d = path.join(p.backupDir, 'logs');
    try { fs.mkdirSync(d, { recursive: true }); return d; } catch { /* backup drive missing */ }
  }
  const d = path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'chat-suitcase', 'logs');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function log(p: Profile | null, level: LogEntry['level'], action: string, message: string): void {
  const entry: LogEntry = { at: Date.now(), level, action, message };
  const month = new Date().toISOString().slice(0, 7);
  try { fs.appendFileSync(path.join(logDir(p), `${month}.jsonl`), JSON.stringify(entry) + '\n'); } catch { /* never let logging break a run */ }
  const line = `[${new Date(entry.at).toLocaleString()}] ${level.toUpperCase()} ${action}: ${message}`;
  if (level === 'error') console.error(line); else console.log(line);
}

export function readLogs(p: Profile | null, limit = 500): LogEntry[] {
  const d = logDir(p);
  const files = fs.readdirSync(d).filter((f) => f.endsWith('.jsonl')).sort().reverse();
  const out: LogEntry[] = [];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(d, f), 'utf8').split('\n').filter(Boolean).reverse();
    for (const l of lines) {
      try { out.push(JSON.parse(l) as LogEntry); } catch { /* skip a torn line */ }
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Drop month files older than three months. */
export function pruneLogs(p: Profile | null): void {
  const d = logDir(p);
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 3);
  const keepFrom = cutoff.toISOString().slice(0, 7);
  for (const f of fs.readdirSync(d)) {
    if (f.endsWith('.jsonl') && f.slice(0, 7) < keepFrom) fs.rmSync(path.join(d, f), { force: true });
  }
}
