// Local server: JSON API for the UI plus the built UI itself. Listens on 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { JobState, LiveStatus, Profile } from '../shared/types.js';
import { APP_ROOT, fileNameFor, freeBytes, listing, loadActiveProfile, rememberEmail, saveProfile, setActive, sessionsRoot } from './profile.js';
import { listAccounts, orgDirFor, readChatsIn, toChatInfo, currentAccountId } from './store.js';
import { claudeProcs, stopLeftoverAgents, workingChats } from './processes.js';
import { planMove, applyMove } from './move.js';
import { backupRootReady, deleteBackup, listBackups, restoreChats, restoreConversations } from './backup.js';
import { backupInWorker } from './backupWorker.js';
import { backupCode, scanRepos } from './codeSafety.js';
import { readLogs, log } from './log.js';
import { refuse } from './guard.js';
import { installSchedule, removeSchedule, scheduleStatus } from './schedule.js';

const PORT = Number(process.env.CCM_PORT ?? 5191);
const CLIENT_DIR = path.join(APP_ROOT, 'dist', 'client');

let job: JobState | null = null;

function startJob(kind: string, run: (progress: (s: string) => void) => Promise<unknown>): JobState {
  if (job?.running) throw new Error(`Wait for "${job.kind}" to finish first.`);
  const j: JobState = { id: String(Date.now()), kind, running: true, startedAt: Date.now(), finishedAt: null, progress: 'Starting', ok: null, error: null, result: null };
  job = j;
  run((s) => { j.progress = s; })
    .then((r) => { j.result = r; j.ok = true; j.progress = 'Done'; })
    .catch((e: Error) => { j.ok = false; j.error = e.message; j.progress = 'Stopped'; log(loadActiveProfile()?.profile ?? null, 'error', kind, e.message); })
    .finally(() => { j.running = false; j.finishedAt = Date.now(); });
  return j;
}

function needProfile(): { file: string; profile: Profile } {
  const a = loadActiveProfile();
  if (!a) throw new Error('Create or choose a profile in Settings first.');
  return a;
}

async function liveStatus(p: Profile): Promise<LiveStatus> {
  const free = freeBytes(p.backupDir) ?? freeBytes(path.parse(p.backupDir).root);
  const procs = await claudeProcs();
  return {
    claudeRunning: procs.app > 0,
    claudeProcessCount: procs.app,
    leftoverAgents: procs.agents.length,
    currentAccountId: currentAccountId(p),
    workingChats: workingChats(p),
    dataDirOk: fs.existsSync(sessionsRoot(p)),
    backupDirOk: backupRootReady(p),
    backupDirFreeGb: free === null ? null : Math.round(free / 1024 ** 3),
    startedInsideClaude: Boolean(process.env.CLAUDECODE || process.env.CLAUDE_CODE_SESSION_ID),
  };
}

async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function send(res: http.ServerResponse, code: number, data: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff' };

function serveStatic(url: string, res: http.ServerResponse): void {
  const clean = decodeURIComponent(url.split('?')[0]);
  let file = path.normalize(path.join(CLIENT_DIR, clean));
  if (!file.startsWith(CLIENT_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(CLIENT_DIR, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(500); res.end('The screens are not built yet. Run: npm run build'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  const m = req.method ?? 'GET';
  const r = url.pathname;
  const no = refuse(m, req.headers, PORT);
  if (no) return send(res, 403, { error: no });
  if (!r.startsWith('/api/')) return serveStatic(url.pathname, res);

  if (m === 'GET' && r === '/api/profile') return send(res, 200, listing());
  if (m === 'POST' && r === '/api/profile') {
    const b = await body(req);
    const fileName = String(b.fileName || fileNameFor(String((b.profile as Profile | undefined)?.name ?? 'my laptop')));
    saveProfile(fileName, (b.profile ?? {}) as Partial<Profile>);
    if (b.activate !== false) setActive(fileName);
    return send(res, 200, listing());
  }
  if (m === 'POST' && r === '/api/profile/activate') { setActive(String((await body(req)).fileName)); return send(res, 200, listing()); }
  if (m === 'POST' && r === '/api/account/email') {
    const b = await body(req);
    const email = String(b.email ?? '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a full email address.');
    rememberEmail(String(b.accountId), email);
    return send(res, 200, { ok: true });
  }

  const { file: profileFile, profile: p } = needProfile();
  if (m === 'GET' && r === '/api/status') return send(res, 200, await liveStatus(p));
  if (m === 'POST' && r === '/api/agents/stop') {
    const n = stopLeftoverAgents();
    log(p, 'info', 'app', `Ended ${n} leftover agent processes after Claude was closed.`);
    return send(res, 200, { stopped: n });
  }
  if (m === 'GET' && r === '/api/accounts') return send(res, 200, listAccounts(p));
  if (m === 'GET' && r === '/api/chats') {
    const acct = listAccounts(p).find((a) => a.accountId === url.searchParams.get('account')) ?? listAccounts(p).find((a) => a.isCurrent);
    if (!acct?.orgId) return send(res, 200, []);
    const working = new Set(workingChats(p).map((w) => w.sessionId));
    return send(res, 200, readChatsIn(orgDirFor(p, acct.accountId, acct.orgId)).map((c) => toChatInfo(c, working)).sort((a, b) => b.lastActivityAt - a.lastActivityAt));
  }
  if (m === 'GET' && r === '/api/move/plan') return send(res, 200, planMove(p, String(url.searchParams.get('from')), String(url.searchParams.get('to'))));
  if (m === 'POST' && r === '/api/move') {
    const b = await body(req);
    // Mirror is the default: the target ends up with exactly the source's chats. replace:false only adds and updates.
    const replace = b.replace !== false;
    // The owner's ticks: skip = source chats unticked, aside = target-only chats ticked to set aside.
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
    return send(res, 200, startJob(replace ? 'Match chats' : 'Copy chats', (pr) => applyMove(p, String(b.from), String(b.to), pr, { replace, includeRecent: b.includeRecent === true, skip: ids(b.skip), aside: ids(b.aside) })));
  }
  if (m === 'GET' && r === '/api/code') return send(res, 200, await scanRepos(p));
  if (m === 'POST' && r === '/api/backup') {
    const b = await body(req);
    const kind = b.kind === 'daily' ? 'daily' : 'safety';
    return send(res, 200, startJob(kind === 'daily' ? 'Backup now' : 'Safety backup', async (pr) => {
      const info = await backupInWorker({ profile: p, kind, note: String(b.note ?? (kind === 'daily' ? 'Backup made by hand' : 'Before moving accounts')), full: true }, pr);
      if (b.withCode) await backupCode(p, info.path, pr);
      return listBackups(p).find((x) => x.id === info.id) ?? info;
    }));
  }
  if (m === 'GET' && r === '/api/backups') return send(res, 200, listBackups(p));
  if (m === 'POST' && r === '/api/backup/delete') { deleteBackup(p, String((await body(req)).id)); return send(res, 200, { ok: true }); }
  if (m === 'POST' && r === '/api/restore/chats') { const id = String((await body(req)).id); return send(res, 200, startJob('Restore chat list', (pr) => restoreChats(p, id, pr))); }
  if (m === 'POST' && r === '/api/restore/conversations') { const id = String((await body(req)).id); return send(res, 200, startJob('Restore conversations', (pr) => restoreConversations(p, id, pr))); }
  if (m === 'GET' && r === '/api/job') return send(res, 200, job);
  if (m === 'GET' && r === '/api/logs') return send(res, 200, readLogs(p));
  if (m === 'GET' && r === '/api/schedule') return send(res, 200, scheduleStatus());
  if (m === 'POST' && r === '/api/schedule') {
    const on = (await body(req)).on === true;
    return send(res, 200, on ? installSchedule(p, profileFile) : removeSchedule(p));
  }
  if (m === 'POST' && r === '/api/open-folder') {
    const target = path.normalize(String((await body(req)).path ?? ''));
    if (!target.toLowerCase().startsWith(path.normalize(p.backupDir).toLowerCase()) || !fs.existsSync(target)) throw new Error('Only backup folders can be opened from here.');
    execFile('explorer.exe', [target]);
    return send(res, 200, { ok: true });
  }
  send(res, 404, { error: 'Not found' });
}

// Never die silently: anything unexpected goes to the log and the window, and the app keeps running.
process.on('uncaughtException', (e) => log(loadActiveProfile()?.profile ?? null, 'error', 'app', `Unexpected error (app kept running): ${e.stack ?? e.message}`));
process.on('unhandledRejection', (e) => log(loadActiveProfile()?.profile ?? null, 'error', 'app', `Unexpected error (app kept running): ${String((e as Error)?.stack ?? e)}`));

const server = http.createServer((req, res) => {
  route(req, res).catch((e: Error) => { try { send(res, 400, { error: e.message }); } catch { /* client already gone */ } });
});
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Chat Suitcase is already running at http://127.0.0.1:${PORT} - use that one (this window can be closed).`);
    process.exit(0);
  }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  log(loadActiveProfile()?.profile ?? null, 'info', 'app', `Started (process ${process.pid}).`);
  console.log(`Chat Suitcase is running: http://127.0.0.1:${PORT}`);
  console.log('Keep this window open while you use it. Closing it stops the app and anything it is doing.');
});
