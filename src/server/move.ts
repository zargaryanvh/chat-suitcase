// Copy chats from one account's folder to another's. The source is never changed.
// Mirror ("make <to> match <from> exactly", the default in the screens): after copying, the target's
// chats that the source does not have are moved out of the app's folder into <backupDir>\removed\,
// never deleted, and the chats-only snapshot taken first is the one-click undo.
import fs from 'node:fs';
import path from 'node:path';
import type { MoveAction, MovePlan, MovePlanExtra, MovePlanItem, MoveResult, Profile } from '../shared/types.js';
import { listAccounts, orgDirFor, projectName, readJson, chatFiles, shownTitle, type ChatRecord } from './store.js';
import { claudeProcessCount } from './processes.js';
import { listBackups, snapshotChatFolders } from './backup.js';
import { log } from './log.js';

const ARCHIVE_INDEX = 'archived-sessions.idx';

interface ArchiveIndex { v: number; archived: string[]; [k: string]: unknown }

function readIndex(dir: string): ArchiveIndex {
  try {
    const j = readJson<ArchiveIndex>(path.join(dir, ARCHIVE_INDEX));
    return { ...j, v: j.v ?? 1, archived: Array.isArray(j.archived) ? j.archived : [] };
  } catch { return { v: 1, archived: [] }; }
}

function activity(r: ChatRecord, file: string): number {
  const n = Number(r.lastActivityAt ?? 0);
  if (n > 0) return n;
  try { return fs.statSync(file).mtimeMs; } catch { return 0; }
}

function tombstone(dir: string, sessionId: string): string {
  return path.join(dir, `deleted_${sessionId.replace(/^local_/, '')}`);
}

function resolveEnds(p: Profile, fromAccountId: string, toAccountId: string) {
  if (fromAccountId === toAccountId) throw new Error('Pick two different accounts.');
  const accounts = listAccounts(p);
  const from = accounts.find((a) => a.accountId === fromAccountId);
  const to = accounts.find((a) => a.accountId === toAccountId);
  if (!from?.orgId) throw new Error('The account to copy from has no chat folder.');
  if (to && !to.orgId && to.orgs.length) throw new Error('Claude has not finished setting up this account yet. Open Claude signed in to it, open the Code tab, wait until the sidebar shows, then quit Claude and come back here.');
  if (!to?.orgId) throw new Error('The account to copy to has no folder yet. Sign in to it once in Claude, then quit Claude.');
  return { fromOrg: from.orgId, toOrg: to.orgId };
}

/** The snapshot every copy takes first is named after the move, so it doubles as the move history. */
const MOVE_NOTE = /^before copy (?:from (\w{8}) )?to (\w{8})/;
const moveNote = (fromAccountId: string, toAccountId: string) => `before copy from ${fromAccountId.slice(0, 8)} to ${toAccountId.slice(0, 8)}`;

/**
 * When this account's chat list was last in step with another account: the newest move into it or out of it.
 * A chat used in it after that is new work that the other account does not have yet.
 */
export function lastSyncedAt(p: Profile, accountId: string): number | null {
  const short = accountId.slice(0, 8);
  let best: number | null = null;
  for (const b of listBackups(p)) {
    const m = MOVE_NOTE.exec(b.note);
    if (m && (m[1] === short || m[2] === short) && (best === null || b.createdAt > best)) best = b.createdAt;
  }
  return best;
}

export function planMove(p: Profile, fromAccountId: string, toAccountId: string): MovePlan {
  const { fromOrg, toOrg } = resolveEnds(p, fromAccountId, toAccountId);
  const src = orgDirFor(p, fromAccountId, fromOrg);
  const dst = orgDirFor(p, toAccountId, toOrg);
  const items: MovePlanItem[] = [];
  const unreadable: string[] = [];
  for (const f of chatFiles(src)) {
    let r: ChatRecord;
    try { r = readJson<ChatRecord>(path.join(src, f)); } catch { unreadable.push(f); continue; }
    const target = path.join(dst, f);
    let action: MoveAction;
    if (fs.existsSync(tombstone(dst, r.sessionId))) action = 'deleted-in-target';
    else if (!fs.existsSync(target)) action = 'copy';
    else {
      let t: ChatRecord | null = null;
      try { t = readJson<ChatRecord>(target); } catch { t = null; }
      const a = activity(r, path.join(src, f));
      const b = t ? activity(t, target) : 0;
      const sameArchive = t ? Boolean(t.isArchived) === Boolean(r.isArchived) : false;
      action = a > b ? 'update' : a === b && sameArchive ? 'same' : a === b ? 'update' : 'target-newer';
    }
    items.push({ sessionId: r.sessionId, title: shownTitle(r.title), project: projectName(r), archived: r.isArchived === true, action });
  }
  if (unreadable.length) throw new Error(`Some chat records could not be read: ${unreadable.join(', ')}. Quit Claude and try again.`);
  const counts: Record<MoveAction, number> = { copy: 0, update: 0, same: 0, 'target-newer': 0, 'deleted-in-target': 0 };
  for (const i of items) counts[i.action]++;
  items.sort((a, b) => a.action.localeCompare(b.action) || a.project.localeCompare(b.project) || a.title.localeCompare(b.title));
  const fromNames = new Set(chatFiles(src));
  const syncedAt = lastSyncedAt(p, toAccountId);
  const extras: MovePlanExtra[] = [];
  for (const f of chatFiles(dst).filter((n) => !fromNames.has(n))) {
    let r: ChatRecord | null = null;
    try { r = readJson<ChatRecord>(path.join(dst, f)); } catch { r = null; }
    extras.push({
      sessionId: f.replace(/\.json$/, ''),
      title: shownTitle(r?.title),
      project: r ? projectName(r) : '',
      archived: r?.isArchived === true,
      lastActivityAt: r ? activity(r, path.join(dst, f)) : 0,
      recent: false,
    });
  }
  for (const x of extras) x.recent = syncedAt !== null && x.lastActivityAt > syncedAt;
  extras.sort((a, b) => Number(b.recent) - Number(a.recent) || b.lastActivityAt - a.lastActivityAt);
  const recentInTarget = extras.filter((x) => x.recent).length;
  return {
    fromAccountId, fromOrgId: fromOrg, toAccountId, toOrgId: toOrg, items, counts, willWrite: counts.copy + counts.update,
    extraInTarget: extras.length - recentInTarget, recentInTarget, syncedAt, extras, canPick: true,
  };
}

/** Move the target's own chats (not in the source) out of the app's folder into the backup folder. Never deletes. */
function setAsideExtras(p: Profile, dst: string, extras: string[], toAccountId: string, toOrgId: string, onProgress: (s: string) => void): { moved: string[]; folder: string; problems: string[] } {
  const stampNow = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const folder = path.join(p.backupDir, 'removed', `${stampNow}`, toAccountId, toOrgId);
  const moved: string[] = [];
  const problems: string[] = [];
  if (!extras.length) return { moved, folder, problems };
  fs.mkdirSync(folder, { recursive: true });
  for (const [n, f] of extras.entries()) {
    if (n % 20 === 0) onProgress(`Setting aside the account's other chats: ${n + 1} of ${extras.length}`);
    const from = path.join(dst, f);
    const to = path.join(folder, f);
    try {
      fs.copyFileSync(from, to);
      if (fs.statSync(to).size !== fs.statSync(from).size) throw new Error('copy is not the same size');
      fs.rmSync(from);
      moved.push(f.replace(/\.json$/, ''));
    } catch (e) {
      problems.push(`${f}: ${(e as Error).message} (left in place)`);
    }
  }
  return { moved, folder, problems };
}

/** Fields that tie a chat to the old account's phone link. Cleared on the copy only. */
function forTarget(r: ChatRecord): ChatRecord {
  const out: ChatRecord = { ...r };
  if ('bridgeSessionIds' in out) out.bridgeSessionIds = [];
  if ('remoteControlUserEnabled' in out) out.remoteControlUserEnabled = false;
  if ('steeredByRemoteClient' in out) out.steeredByRemoteClient = false;
  return out;
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.ccm-tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export interface MoveOptions {
  /** Make the target match the source exactly (mirror). */
  replace?: boolean;
  /** Mirror without an aside list: also set aside the target's chats used since its last move. */
  includeRecent?: boolean;
  /**
   * Source chats the owner unticked: never written. With replace, the target's own copy of such a chat is
   * set aside too, so the target ends with exactly the ticked chats.
   */
  skip?: string[];
  /** With replace: exactly which of the target-only chats to set aside (the owner's ticks). Overrides includeRecent. */
  aside?: string[];
}

/**
 * replace: make the target match the source exactly (mirror). The target's chats used since its last move
 * (new work there) are kept unless includeRecent is set too, so a mirror never drops something not yet moved.
 */
export async function applyMove(p: Profile, fromAccountId: string, toAccountId: string, onProgress: (s: string) => void, opts: MoveOptions = {}): Promise<MoveResult> {
  if (claudeProcessCount(true) > 0) throw new Error('Claude is still running. Quit Claude completely (tray icon, Quit), then try again.');
  const plan = planMove(p, fromAccountId, toAccountId);
  const src = orgDirFor(p, fromAccountId, plan.fromOrgId);
  const dst = orgDirFor(p, toAccountId, plan.toOrgId);

  onProgress('Saving a copy of both chat folders first');
  const safetySnapshot = await snapshotChatFolders(p, moveNote(fromAccountId, toAccountId));
  log(p, 'info', 'move', `Snapshot before copy: ${safetySnapshot}`);

  const index = readIndex(dst);
  const archived = new Set(index.archived);
  const problems: string[] = [];
  let written = 0;
  let verified = 0;
  const skip = new Set(opts.skip ?? []);
  const toWrite = plan.items.filter((i) => (i.action === 'copy' || i.action === 'update') && !skip.has(i.sessionId));
  // Unticked chats that the target has a copy of: set aside by a mirror, left alone otherwise.
  const unticked = plan.items.filter((i) => skip.has(i.sessionId));
  const untickedHere = unticked.filter((i) => fs.existsSync(path.join(dst, `${i.sessionId}.json`)));
  for (const [n, item] of toWrite.entries()) {
    onProgress(`Copying chat ${n + 1} of ${toWrite.length}`);
    const name = `${item.sessionId}.json`;
    try {
      const r = readJson<ChatRecord>(path.join(src, name));
      const text = JSON.stringify(forTarget(r));
      writeAtomic(path.join(dst, name), text);
      written++;
      const back = readJson<ChatRecord>(path.join(dst, name), 1);
      if (back.sessionId === r.sessionId && Boolean(back.isArchived) === Boolean(r.isArchived)) verified++;
      else problems.push(`${item.title}: did not read back the same`);
      if (r.isArchived === true) archived.add(r.sessionId); else archived.delete(r.sessionId);
    } catch (e) {
      problems.push(`${item.title}: ${(e as Error).message}`);
    }
  }
  let removed = 0;
  let removedTo: string | null = null;
  let keptRecent = 0;
  let keptChosen = 0;
  if (opts.replace && problems.length === 0) {
    const chosen = opts.aside ? new Set(opts.aside) : null;
    const goes = (x: { sessionId: string; recent: boolean }) => (chosen ? chosen.has(x.sessionId) : opts.includeRecent || !x.recent);
    const stays = plan.extras.filter((x) => !goes(x));
    const names = [...plan.extras.filter(goes), ...untickedHere].map((x) => `${x.sessionId}.json`);
    const aside = setAsideExtras(p, dst, names, toAccountId, plan.toOrgId, onProgress);
    keptRecent = stays.filter((x) => x.recent).length;
    keptChosen = stays.length - keptRecent;
    for (const id of aside.moved) archived.delete(id);
    removed = aside.moved.length;
    removedTo = removed ? aside.folder : null;
    problems.push(...aside.problems);
    if (removed) log(p, 'info', 'move', `Set aside ${removed} chats from ${toAccountId.slice(0, 8)} (only there, or unticked), into ${aside.folder}. Restore chat list on snapshot ${safetySnapshot} brings them back.`);
  } else if (opts.replace) {
    problems.push('The other chats were not set aside, because some copies had problems.');
  }

  onProgress('Updating the archived list');
  writeAtomic(path.join(dst, ARCHIVE_INDEX), JSON.stringify({ ...index, archived: [...archived].sort() }));

  const after = chatFiles(dst).map((f) => { try { return readJson<ChatRecord>(path.join(dst, f), 1); } catch { return null; } });
  const archivedInTarget = after.filter((r) => r?.isArchived === true).length;
  const openInTarget = after.filter((r) => r && r.isArchived !== true).length;
  const result: MoveResult = { written, verified, archivedInTarget, openInTarget, problems, safetySnapshot, removed, removedTo, keptRecent, skipped: unticked.length, keptChosen };
  const choices = [
    unticked.length ? `${unticked.length} unticked chats not copied${opts.replace && untickedHere.length ? ` (${untickedHere.length} of them set aside from the target)` : ''}` : '',
    keptChosen ? `${keptChosen} of the target's own chats kept by choice` : '',
  ].filter(Boolean).join(', ');
  log(p, problems.length ? 'warn' : 'info', 'move', `Copied ${written} chats (${verified} checked) from ${fromAccountId.slice(0, 8)} to ${toAccountId.slice(0, 8)}. Target now ${openInTarget} open, ${archivedInTarget} archived.${choices ? ' ' + choices + '.' : ''}${problems.length ? ' Problems: ' + problems.join('; ') : ''}`);
  return result;
}
