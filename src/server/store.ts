// Reads the Claude desktop app's Code-tab chat list: accounts, organisations, chat records.
// Layout (app 7.x): <claudeDataDir>\claude-code-sessions\<accountId>\<orgId>\local_<id>.json
import fs from 'node:fs';
import path from 'node:path';
import type { AccountInfo, ChatInfo, OrgFolder, Profile } from '../shared/types.js';
import { sessionsRoot } from './profile.js';
import { hasPhoneIcon } from './processes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CHAT_FILE = /^local_[0-9a-f-]{36}\.json$/i;

export interface ChatRecord {
  sessionId: string;
  title?: string;
  cwd?: string;
  originCwd?: string;
  isArchived?: boolean;
  spawnedFrom?: unknown;
  lastActivityAt?: number;
  createdAt?: number;
  bridgeSessionIds?: unknown;
  remoteControlUserEnabled?: unknown;
  [key: string]: unknown;
}

/** Read a JSON file, retrying briefly if the app is mid-write. */
export function readJson<T>(file: string, tries = 3): T {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch (e) { last = e; }
    const until = Date.now() + 150;
    while (Date.now() < until) { /* short wait, sync on purpose */ }
  }
  throw last;
}

function safeStatMs(p: string): number | null {
  try { return fs.statSync(p).mtimeMs; } catch { return null; }
}

function listDirs(p: string): string[] {
  try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); }
  catch { return []; }
}

export function chatFiles(orgDir: string): string[] {
  try { return fs.readdirSync(orgDir).filter((f) => CHAT_FILE.test(f)); } catch { return []; }
}

function orgFolder(orgDir: string, orgId: string): OrgFolder {
  const files = chatFiles(orgDir);
  let newestChat: number | null = null;
  for (const f of files) {
    const m = safeStatMs(path.join(orgDir, f));
    if (m !== null && (newestChat === null || m > newestChat)) newestChat = m;
  }
  let newestFile: number | null = null;
  try {
    for (const f of fs.readdirSync(orgDir)) {
      const m = safeStatMs(path.join(orgDir, f));
      if (m !== null && (newestFile === null || m > newestFile)) newestFile = m;
    }
  } catch { /* empty */ }
  return { orgId, chats: files.length, newestChatAt: newestChat, newestFileAt: newestFile ?? safeStatMs(orgDir) };
}

/** account id -> org id pairs the app wrote into its own config.json. */
function configOrgHints(p: Profile): Map<string, string> {
  const hints = new Map<string, string>();
  try {
    const text = fs.readFileSync(path.join(p.claudeDataDir, 'config.json'), 'utf8');
    const re = /"accountUuid"\s*:\s*"([0-9a-f-]{36})"\s*,\s*"orgUuid"\s*:\s*"([0-9a-f-]{36})"/gi;
    for (const m of text.matchAll(re)) hints.set(m[1], m[2]);
  } catch { /* no config */ }
  return hints;
}

/**
 * The organisation Claude itself says the signed-in account works in. Needed for an account with no chats yet:
 * signing in also leaves an empty folder named after the previous account's organisation, often the newest one.
 * Null when Claude does not say, or says two different things.
 */
export function activeOrg(p: Profile, accountId: string): string | null {
  try {
    const cfg = readJson<{ lastKnownAccountUuid?: string; lastActiveOrgUuid?: string }>(path.join(p.claudeDataDir, 'config.json'));
    if (cfg.lastKnownAccountUuid !== accountId) return null;
    const said = new Set<string>();
    if (typeof cfg.lastActiveOrgUuid === 'string' && UUID.test(cfg.lastActiveOrgUuid)) said.add(cfg.lastActiveOrgUuid);
    for (const v of Object.values(cfg) as unknown[]) {
      const o = v as { accountUuid?: unknown; orgUuid?: unknown } | null;
      if (o && typeof o === 'object' && o.accountUuid === accountId && typeof o.orgUuid === 'string' && UUID.test(o.orgUuid)) said.add(o.orgUuid);
    }
    return said.size === 1 ? [...said][0] : null;
  } catch { return null; }
}

export function currentAccountId(p: Profile): string | null {
  try {
    const cfg = readJson<{ lastKnownAccountUuid?: string }>(path.join(p.claudeDataDir, 'config.json'));
    return cfg.lastKnownAccountUuid && UUID.test(cfg.lastKnownAccountUuid) ? cfg.lastKnownAccountUuid : null;
  } catch { return null; }
}

/** Emails the app left in Cowork session folders (oauthAccount). Only some accounts have one. */
function detectedEmails(p: Profile): Map<string, string> {
  const out = new Map<string, string>();
  const root = path.join(p.claudeDataDir, 'local-agent-mode-sessions');
  for (const acct of listDirs(root)) {
    for (const org of listDirs(path.join(root, acct))) {
      for (const s of listDirs(path.join(root, acct, org))) {
        const f = path.join(root, acct, org, s, '.claude', '.claude.json');
        try {
          const j = readJson<{ oauthAccount?: { accountUuid?: string; emailAddress?: string } }>(f, 1);
          const a = j.oauthAccount;
          if (a?.accountUuid && a.emailAddress) out.set(a.accountUuid, a.emailAddress);
        } catch { /* none here */ }
      }
    }
  }
  return out;
}

/**
 * The org folder an account's chats live in: the config hint, else the one with the newest chat. With no chats yet,
 * only what Claude says is active (signed in now), or the single folder there is. Never a guess between empty folders:
 * chats copied into the wrong one would not show in Claude.
 */
export function pickOrg(orgs: OrgFolder[], hint: string | undefined, isCurrent = false, active: string | null = null): string | null {
  if (orgs.length === 0) return null;
  if (hint && orgs.some((o) => o.orgId === hint)) return hint;
  const withChats = orgs.filter((o) => o.chats > 0).sort((a, b) => (b.newestChatAt ?? 0) - (a.newestChatAt ?? 0));
  if (withChats.length) return withChats[0].orgId;
  if (isCurrent && active) return orgs.some((o) => o.orgId === active) ? active : null;
  return orgs.length === 1 ? orgs[0].orgId : null;
}

export function readChatsIn(orgDir: string): ChatRecord[] {
  const out: ChatRecord[] = [];
  for (const f of chatFiles(orgDir)) {
    try {
      const r = readJson<ChatRecord>(path.join(orgDir, f));
      if (typeof r.sessionId === 'string') out.push(r);
    } catch { /* unreadable record: reported by the move preview */ }
  }
  return out;
}

export function listAccounts(p: Profile): AccountInfo[] {
  const root = sessionsRoot(p);
  const current = currentAccountId(p);
  const hints = configOrgHints(p);
  const found = detectedEmails(p);
  const out: AccountInfo[] = [];
  for (const acct of listDirs(root).filter((d) => UUID.test(d))) {
    const orgs = listDirs(path.join(root, acct)).filter((d) => UUID.test(d)).map((o) => orgFolder(path.join(root, acct, o), o));
    const orgId = pickOrg(orgs, hints.get(acct), acct === current, activeOrg(p, acct));
    const chats = orgId ? readChatsIn(path.join(root, acct, orgId)) : [];
    const archived = chats.filter((c) => c.isArchived === true).length;
    const profileEmail = p.accounts[acct]?.email ?? null;
    const detected = found.get(acct) ?? null;
    out.push({
      accountId: acct,
      email: profileEmail || detected,
      emailSource: profileEmail ? 'profile' : detected ? 'detected' : null,
      isCurrent: acct === current,
      orgId,
      orgs,
      chats: chats.length,
      open: chats.length - archived,
      archived,
      newestChatAt: orgs.reduce<number | null>((m, o) => (o.newestChatAt && (!m || o.newestChatAt > m) ? o.newestChatAt : m), null),
    });
  }
  return out.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.newestChatAt ?? 0) - (a.newestChatAt ?? 0));
}

export function orgDirFor(p: Profile, accountId: string, orgId: string): string {
  if (!UUID.test(accountId) || !UUID.test(orgId)) throw new Error('Bad account or organisation id.');
  return path.join(sessionsRoot(p), accountId, orgId);
}

function parentOf(r: ChatRecord): string | null {
  const s = r.spawnedFrom as { sessionId?: string; parentSessionId?: string } | string | undefined;
  if (typeof s === 'string') return s;
  if (s && typeof s === 'object') return s.parentSessionId ?? s.sessionId ?? null;
  return null;
}

export function projectName(r: ChatRecord): string {
  const cwd = String(r.originCwd ?? r.cwd ?? '');
  const base = cwd.split(/[\\/]\.claude[\\/]worktrees[\\/]/i)[0];
  return path.basename(base) || base || 'unknown';
}

/** A chat's name exactly as Claude shows it, icon in front included: the owner tells chats apart by it. */
export function shownTitle(t: unknown): string {
  const s = typeof t === 'string' ? t.trim() : '';
  return s || 'Untitled chat';
}

export function toChatInfo(r: ChatRecord, working: Set<string>): ChatInfo {
  const title = shownTitle(r.title);
  return {
    sessionId: r.sessionId,
    title,
    project: projectName(r),
    cwd: String(r.cwd ?? ''),
    archived: r.isArchived === true,
    parentId: parentOf(r),
    lastActivityAt: Number(r.lastActivityAt ?? r.createdAt ?? 0),
    working: working.has(r.sessionId),
    phoneHint: hasPhoneIcon(title),
  };
}
