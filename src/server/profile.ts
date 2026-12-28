// Profiles: one JSON file per person/laptop in profiles\. Everything else is detected.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Profile, ProfileListing } from '../shared/types.js';

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/**
 * Profiles live in %USERPROFILE%/.chat-suitcase/profiles, shared by the desktop app, Start.cmd and the
 * scheduled backup. Not in the app's install folder (an update replaces it) and not in %LOCALAPPDATA%:
 * a copy started from inside the Claude app (a Store app) has its AppData redirected into the app's
 * private folder, so a normal copy never saw what it wrote. The user folder is never redirected.
 * CCM_PROFILES_DIR overrides it.
 */
export const PROFILES_DIR = process.env.CCM_PROFILES_DIR ? path.resolve(process.env.CCM_PROFILES_DIR) : path.join(os.homedir(), '.chat-suitcase', 'profiles');
/** Where profiles lived before: under the app's earlier name, and in the app folder. Copied over once, never changed. */
const OLD_PROFILES_DIRS = [path.join(os.homedir(), '.claude-chat-mover', 'profiles'), path.join(APP_ROOT, 'profiles')];
const LOCAL_STATE_DIR = PROFILES_DIR;
const ACTIVE_FILE = path.join(PROFILES_DIR, '.active.json');
const OLD_ACTIVE_FILE = path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'claude-chat-mover', 'active-profile.json');

function newestMtime(p: string): number {
  try { return fs.statSync(p).mtimeMs; } catch { return 0; }
}

/** Every folder that looks like a Claude desktop data folder (has claude-code-sessions). */
export function findClaudeDataDirs(): string[] {
  const out: string[] = [];
  const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const roaming = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  const storeRoot = path.join(local, 'Claude-Data');
  try {
    for (const name of fs.readdirSync(storeRoot)) {
      const p = path.join(storeRoot, name);
      if (fs.existsSync(path.join(p, 'claude-code-sessions'))) out.push(p);
    }
  } catch { /* not a Store install */ }
  for (const p of [path.join(roaming, 'Claude'), path.join(local, 'Claude')]) {
    if (fs.existsSync(path.join(p, 'claude-code-sessions'))) out.push(p);
  }
  return out.sort((a, b) => newestMtime(path.join(b, 'claude-code-sessions')) - newestMtime(path.join(a, 'claude-code-sessions')));
}

/** The non-system drive with the most free space, for backups. */
export function suggestBackupDir(): string {
  const systemDrive = (process.env.SystemDrive ?? 'C:').toUpperCase();
  let best: { root: string; free: number } | null = null;
  for (let c = 65; c <= 90; c++) {
    const root = `${String.fromCharCode(c)}:\\`;
    if (root.slice(0, 2).toUpperCase() === systemDrive) continue;
    const free = freeBytes(root);
    if (free !== null && free > 5 * 1024 ** 3 && (!best || free > best.free)) best = { root, free };
  }
  return best ? path.join(best.root, 'Claude-Backups') : path.join(os.homedir(), 'Claude-Backups');
}

export function freeBytes(p: string): number | null {
  try {
    const s = fs.statfsSync(p);
    return s.bavail * s.bsize;
  } catch { return null; }
}

export function detectProfile(): Profile {
  const data = findClaudeDataDirs()[0] ?? '';
  return {
    name: `${os.userInfo().username}'s laptop`,
    claudeDataDir: data,
    claudeHomeDir: process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'),
    backupDir: suggestBackupDir(),
    backupTime: '03:00',
    keepDaily: 3,
    accounts: {},
  };
}

let migrated = false;
/** First run with the shared folder: bring over the profiles (and the chosen one) from the app folder. */
function migrateOldProfiles(): void {
  if (migrated) return;
  migrated = true;
  if (process.env.CCM_PROFILES_DIR) return;
  try {
    const own = (d: string) => { try { return fs.readdirSync(d).filter((f) => f.endsWith('.json') && f !== 'example.json'); } catch { return []; } };
    if (own(PROFILES_DIR).length > 0) return;
    const from = OLD_PROFILES_DIRS.find((d) => own(d).length > 0);
    if (!from) return;
    const old = own(from);
    fs.mkdirSync(PROFILES_DIR, { recursive: true });
    for (const f of old) fs.copyFileSync(path.join(from, f), path.join(PROFILES_DIR, f));
    const oldActive = path.join(from, '.active.json');
    if (fs.existsSync(oldActive) && !fs.existsSync(ACTIVE_FILE)) fs.copyFileSync(oldActive, ACTIVE_FILE);
  } catch { /* nothing to bring over; the app asks for a profile as on a new laptop */ }
}

function readActiveName(): string | null {
  migrateOldProfiles();
  for (const f of [ACTIVE_FILE, OLD_ACTIVE_FILE]) {
    try {
      const name = (JSON.parse(fs.readFileSync(f, 'utf8')) as { profile?: string }).profile;
      if (name && fs.existsSync(path.join(PROFILES_DIR, name))) return name;
    } catch { /* try the next */ }
  }
  // Nothing chosen yet (or chosen where this process cannot see it): with a single profile, that is the one.
  const own = listProfileFiles();
  return own.length === 1 ? own[0] : null;
}

export function listProfileFiles(): string[] {
  migrateOldProfiles();
  try { return fs.readdirSync(PROFILES_DIR).filter((f) => f.endsWith('.json') && f !== 'example.json').sort(); }
  catch { return []; }
}

function validate(p: Partial<Profile>): Profile {
  const d = detectProfile();
  return {
    name: String(p.name ?? d.name),
    claudeDataDir: String(p.claudeDataDir ?? d.claudeDataDir),
    claudeHomeDir: String(p.claudeHomeDir ?? d.claudeHomeDir),
    backupDir: String(p.backupDir ?? d.backupDir),
    backupTime: /^\d{2}:\d{2}$/.test(String(p.backupTime)) ? String(p.backupTime) : '03:00',
    keepDaily: Math.max(1, Math.min(30, Number(p.keepDaily) || 3)),
    accounts: typeof p.accounts === 'object' && p.accounts ? p.accounts : {},
  };
}

/** The profile in use. CCM_PROFILE (a file path) wins, for tests and the scheduled backup. */
export function loadActiveProfile(): { file: string; profile: Profile } | null {
  const forced = process.env.CCM_PROFILE;
  const file = forced ? path.resolve(forced) : (() => {
    const name = readActiveName();
    return name ? path.join(PROFILES_DIR, name) : null;
  })();
  if (!file || !fs.existsSync(file)) return null;
  return { file, profile: validate(JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Profile>) };
}

export function listing(): ProfileListing {
  const active = loadActiveProfile();
  return {
    active: active ? path.basename(active.file) : null,
    files: listProfileFiles(),
    profile: active?.profile ?? null,
    detected: detectProfile(),
    profilesDir: PROFILES_DIR,
  };
}

export function fileNameFor(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-laptop';
  return `${slug}.json`;
}

export function saveProfile(fileName: string, p: Partial<Profile>): Profile {
  const safe = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safe.endsWith('.json') || safe === 'example.json') throw new Error('Pick another profile file name.');
  const profile = validate(p);
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  const file = path.join(PROFILES_DIR, safe);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(profile, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return profile;
}

export function setActive(fileName: string): void {
  const safe = path.basename(fileName);
  if (!fs.existsSync(path.join(PROFILES_DIR, safe))) throw new Error(`No profile called ${safe}.`);
  fs.mkdirSync(LOCAL_STATE_DIR, { recursive: true });
  fs.writeFileSync(ACTIVE_FILE, JSON.stringify({ profile: safe }) + '\n');
}

/** Remember the email for one account in the active profile. */
export function rememberEmail(accountId: string, email: string): Profile {
  const active = loadActiveProfile();
  if (!active) throw new Error('Create or choose a profile first.');
  const next = { ...active.profile, accounts: { ...active.profile.accounts, [accountId]: { email: email.trim() } } };
  return saveProfile(path.basename(active.file), next);
}

export function sessionsRoot(p: Profile): string {
  return path.join(p.claudeDataDir, 'claude-code-sessions');
}

export function projectsDir(p: Profile): string {
  return path.join(p.claudeHomeDir, 'projects');
}
