// Is the Claude app open, which agents are left running, and which chats have an agent working.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Profile } from '../shared/types.js';

export interface ClaudeProcs { app: number; agents: number[]; at: number }

// "exit 0" matters: with no claude process at all, Get-Process ends in an error and PowerShell exits 1,
// which read as "could not check" and froze the last count exactly when Claude had closed.
const PS_QUERY = "Get-Process claude -ErrorAction SilentlyContinue | ForEach-Object { '{0}|{1}' -f $_.Id, $_.Path }; exit 0";

/** claude.exe from a claude-code folder is a Claude Code agent; any other claude.exe is the desktop app. */
function parse(out: string): ClaudeProcs {
  let app = 0;
  const agents: number[] = [];
  for (const line of out.split(/\r?\n/).filter(Boolean)) {
    const [id, p = ''] = line.split('|');
    if (/[\\/]claude-code[\\/]/i.test(p)) agents.push(Number(id));
    else app++;
  }
  return { app, agents, at: Date.now() };
}

let cached: ClaudeProcs | null = null;
let inflight: Promise<ClaudeProcs> | null = null;

/** Recent snapshot (at most ~1.5 s old), refreshed without blocking the server. */
export function claudeProcs(): Promise<ClaudeProcs> {
  if (process.env.CCM_FAKE_CLAUDE_CLOSED === '1') return Promise.resolve({ app: 0, agents: [], at: Date.now() });
  if (cached && Date.now() - cached.at < 1500) return Promise.resolve(cached);
  if (!inflight) {
    inflight = new Promise<ClaudeProcs>((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_QUERY], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }, (err, stdout) => {
        // A real failure (PowerShell missing, timeout) keeps the last answer for at most 10 s, never forever.
        cached = err && cached && Date.now() - cached.at < 10_000 ? cached : parse(stdout ?? '');
        inflight = null;
        resolve(cached);
      });
    });
  }
  return inflight;
}

/** Number of desktop-app processes, read now. Used right before anything writes. */
export function claudeProcessCount(fresh = false): number {
  if (process.env.CCM_FAKE_CLAUDE_CLOSED === '1') return 0;
  if (!fresh && cached && Date.now() - cached.at < 1500) return cached.app;
  try {
    cached = parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_QUERY], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }));
  } catch {
    // Could not check at all: say "running", so nothing is written on a guess.
    return 1;
  }
  return cached.app;
}

/** End leftover agent processes. Only when the desktop app is closed. */
export function stopLeftoverAgents(): number {
  const now = parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_QUERY], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }));
  if (now.app > 0) throw new Error('Quit Claude first; agents are only ended once the app itself is closed.');
  let n = 0;
  for (const pid of now.agents) { try { process.kill(pid); n++; } catch { /* already gone */ } }
  cached = null;
  return n;
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

interface AgentFile { pid?: number; hostSessionId?: string; status?: string; name?: string }

/** Chats whose agent process is alive and not idle, from Claude Code's own per-process files. */
export function workingChats(p: Profile): { sessionId: string; title: string }[] {
  const dir = path.join(p.claudeHomeDir, 'sessions');
  const out: { sessionId: string; title: string }[] = [];
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch { return out; }
  for (const f of names) {
    try {
      const a = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as AgentFile;
      if (!a.pid || !a.hostSessionId || !alive(a.pid)) continue;
      if (a.status && a.status !== 'idle') out.push({ sessionId: a.hostSessionId, title: cleanTitle(a.name ?? a.hostSessionId) });
    } catch { /* a file mid-write; the next poll reads it */ }
  }
  return out;
}

const ICON_PREFIX = /^(?:\u{1F310}|\u{1F4BB}|\u{1F4F1})\s*/u;

export function cleanTitle(t: string): string {
  return t.replace(ICON_PREFIX, '').trim();
}

export function hasPhoneIcon(t: string): boolean {
  return /^\u{1F310}/u.test(t);
}
