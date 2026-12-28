// Backups: compressed copies of the chat list and the conversations, on the backup drive.
//   <backupDir>\daily\<stamp>\    automatic, the last N kept
//   <backupDir>\safety\<stamp>\   before a move or restore, never removed automatically
// Each holds chats.tar.gz, conversations.tar.gz (full backups only) and manifest.json.
import fs from 'node:fs';
import path from 'node:path';
import * as tar from 'tar';
import type { BackupInfo, Profile } from '../shared/types.js';
import { sessionsRoot } from './profile.js';
import { CHAT_FILE } from './store.js';
import { claudeProcessCount } from './processes.js';
import { log } from './log.js';
import { writeTarGz } from './tarWriter.js';

type Kind = 'daily' | 'safety';

interface Manifest {
  id: string;
  kind: Kind;
  createdAt: number;
  note: string;
  chats: number;
  conversationFiles: number;
  skippedFiles: number;
  sizeBytes: number;
  claudeDataDir: string;
  claudeHomeDir: string;
  hasConversations: boolean;
  hasCode: boolean;
}

const CHAT_EXTRAS = ['git-worktrees.json', 'config.json', 'ccd-session-presets.json'];

function stamp(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
}

function kindDir(p: Profile, kind: Kind): string {
  return path.join(p.backupDir, kind);
}

function walkCount(dir: string, test: (name: string) => boolean): number {
  let n = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) stack.push(path.join(d, e.name));
      else if (test(e.name)) n++;
    }
  }
  return n;
}

function dirSize(dir: string): number {
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const s = fs.statSync(path.join(dir, f));
    n += s.isDirectory() ? dirSize(path.join(dir, f)) : s.size;
  }
  return n;
}

/** Archive, then read it back and check every file is in it. */
async function archive(file: string, cwd: string, entries: string[], onProblem: (msg: string) => void, onFile?: (n: number, total: number) => void): Promise<number> {
  const r = await writeTarGz(file, cwd, entries, { skip: (rel) => rel.endsWith('.ccm-tmp'), onFile });
  r.problems.forEach(onProblem);
  const back = await countEntries(file);
  if (back !== r.files) throw new Error(`${path.basename(file)} holds ${back} files, expected ${r.files}.`);
  return r.files;
}

async function countEntries(file: string): Promise<number> {
  let n = 0;
  await tar.t({ file, onReadEntry: (e) => { if (e.type === 'File') n++; } });
  return n;
}

/** Make a backup. full = chats and conversations; otherwise the chat list only (fast, ~1 minute). */
export async function makeBackup(p: Profile, kind: Kind, note: string, full: boolean, onProgress: (s: string) => void = () => {}): Promise<BackupInfo> {
  const id = stamp();
  const root = kindDir(p, kind);
  fs.mkdirSync(root, { recursive: true });
  const work = path.join(root, `${id}.partial`);
  fs.mkdirSync(work, { recursive: true });
  const skipped: string[] = [];
  try {
    onProgress('Copying the chat list');
    const extras = CHAT_EXTRAS.filter((f) => fs.existsSync(path.join(p.claudeDataDir, f)));
    const chats = walkCount(sessionsRoot(p), (n) => CHAT_FILE.test(n));
    await archive(path.join(work, 'chats.tar.gz'), p.claudeDataDir, ['claude-code-sessions', ...extras], (m) => skipped.push(m));
    let conversationFiles = 0;
    if (full) {
      conversationFiles = await archive(path.join(work, 'conversations.tar.gz'), p.claudeHomeDir, ['projects'], (m) => skipped.push(m),
        (n, total) => onProgress(`Copying the conversations: file ${n} of ${total}`));
    }
    const manifest: Manifest = {
      id, kind, createdAt: Date.now(), note, chats, conversationFiles, skippedFiles: skipped.length,
      sizeBytes: 0, claudeDataDir: p.claudeDataDir, claudeHomeDir: p.claudeHomeDir, hasConversations: full, hasCode: false,
    };
    manifest.sizeBytes = dirSize(work);
    fs.writeFileSync(path.join(work, 'manifest.json'), JSON.stringify(manifest, null, 2));
    const final = path.join(root, id);
    fs.renameSync(work, final);
    log(p, skipped.length ? 'warn' : 'info', 'backup', `${kind} backup ${id} done: ${chats} chats, ${conversationFiles} conversation files, ${(manifest.sizeBytes / 1024 ** 3).toFixed(2)} GB.${skipped.length ? ` ${skipped.length} files changed while being read: ${skipped.slice(0, 5).join('; ')}` : ''}`);
    if (kind === 'daily') pruneDaily(p);
    return toInfo(final, manifest);
  } catch (e) {
    log(p, 'error', 'backup', `${kind} backup ${id} failed: ${(e as Error).message}`);
    fs.rmSync(work, { recursive: true, force: true });
    throw e;
  }
}

/** Quick copy of the whole chat list, taken automatically before every move or restore. */
export async function snapshotChatFolders(p: Profile, note: string): Promise<string> {
  const b = await makeBackup(p, 'safety', note, false);
  return b.id;
}

function toInfo(dir: string, m: Manifest): BackupInfo {
  return {
    id: m.id, kind: m.kind, createdAt: m.createdAt, complete: true, sizeBytes: m.sizeBytes, chats: m.chats,
    conversationFiles: m.conversationFiles, skippedFiles: m.skippedFiles, note: m.note, path: dir,
    hasCode: fs.existsSync(path.join(dir, 'code')),
  };
}

export function listBackups(p: Profile): BackupInfo[] {
  const out: BackupInfo[] = [];
  for (const kind of ['safety', 'daily'] as Kind[]) {
    const root = kindDir(p, kind);
    let names: string[] = [];
    try { names = fs.readdirSync(root); } catch { continue; }
    for (const n of names) {
      const dir = path.join(root, n);
      if (n.endsWith('.partial')) continue;
      try { out.push(toInfo(dir, JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Manifest)); }
      catch { /* not a backup folder */ }
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

/** Keep the newest keepDaily complete daily backups; drop leftovers of runs that never finished. */
export function pruneDaily(p: Profile): void {
  const root = kindDir(p, 'daily');
  const complete = listBackups(p).filter((b) => b.kind === 'daily');
  for (const b of complete.slice(p.keepDaily)) {
    fs.rmSync(b.path, { recursive: true, force: true });
    log(p, 'info', 'backup', `Removed old daily backup ${b.id} (keeping the last ${p.keepDaily}).`);
  }
  try {
    for (const n of fs.readdirSync(root)) {
      const d = path.join(root, n);
      if (n.endsWith('.partial') && Date.now() - fs.statSync(d).mtimeMs > 6 * 3600_000) fs.rmSync(d, { recursive: true, force: true });
    }
  } catch { /* nothing to tidy */ }
}

export function deleteBackup(p: Profile, id: string): void {
  const b = listBackups(p).find((x) => x.id === id);
  if (!b) throw new Error('No such backup.');
  fs.rmSync(b.path, { recursive: true, force: true });
  log(p, 'info', 'backup', `Deleted ${b.kind} backup ${b.id} by hand.`);
}

function findBackup(p: Profile, id: string): BackupInfo {
  const b = listBackups(p).find((x) => x.id === id);
  if (!b) throw new Error('No such backup.');
  return b;
}

/** Put the chat list back as it was in a backup. Chats made since then stay. */
export async function restoreChats(p: Profile, id: string, onProgress: (s: string) => void): Promise<{ restored: number; snapshot: string }> {
  if (claudeProcessCount(true) > 0) throw new Error('Quit Claude completely first (tray icon, Quit).');
  const b = findBackup(p, id);
  onProgress('Saving today\'s chat list first, so this can be undone');
  const snapshot = await snapshotChatFolders(p, `before restoring ${id}`);
  let restored = 0;
  onProgress('Restoring the chat list');
  await tar.x({
    file: path.join(b.path, 'chats.tar.gz'),
    cwd: p.claudeDataDir,
    filter: (entryPath: string) => {
      const ok = entryPath.replace(/\\/g, '/').startsWith('claude-code-sessions/');
      if (ok && CHAT_FILE.test(path.basename(entryPath))) restored++;
      return ok;
    },
  });
  log(p, 'info', 'restore', `Restored ${restored} chat records from ${b.kind} backup ${id}. Undo snapshot: ${snapshot}.`);
  return { restored, snapshot };
}

/** Bring back conversation files that are missing or shorter now than in the backup. Never shortens a file. */
export async function restoreConversations(p: Profile, id: string, onProgress: (s: string) => void): Promise<{ restored: number; kept: number }> {
  if (claudeProcessCount(true) > 0) throw new Error('Quit Claude completely first (tray icon, Quit).');
  const b = findBackup(p, id);
  const file = path.join(b.path, 'conversations.tar.gz');
  if (!fs.existsSync(file)) throw new Error('This backup has the chat list only, no conversations.');
  let restored = 0;
  let kept = 0;
  onProgress('Restoring missing or shortened conversations');
  await tar.x({
    file,
    cwd: p.claudeHomeDir,
    filter: (entryPath: string, entry) => {
      const size = (entry as { size?: number }).size ?? 0;
      const type = (entry as { type?: string }).type;
      if (type && type !== 'File') return true;
      const dest = path.join(p.claudeHomeDir, entryPath);
      let cur = -1;
      try { cur = fs.statSync(dest).size; } catch { cur = -1; }
      if (cur < size) { restored++; return true; }
      kept++;
      return false;
    },
  });
  log(p, 'info', 'restore', `Conversations from ${id}: ${restored} files brought back, ${kept} already complete.`);
  return { restored, kept };
}

export function backupRootReady(p: Profile): boolean {
  try { fs.mkdirSync(p.backupDir, { recursive: true }); return true; } catch { return false; }
}
