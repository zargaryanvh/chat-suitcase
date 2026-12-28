// Code safety: find every repository and worktree the chats use, report unsaved work,
// and keep a git backup of it (patch + untracked files + unpushed commits) inside a safety backup.
// git runs asynchronously, a few at a time, so the server keeps answering while it works.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CodeRepoStatus, Profile } from '../shared/types.js';
import { writeTarGz } from './tarWriter.js';
import { sessionsRoot } from './profile.js';
import { chatFiles, readJson, type ChatRecord } from './store.js';
import { log } from './log.js';

function git(dir: string, args: string[], maxBuffer = 64 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true, timeout: 120_000, maxBuffer }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}

async function inBatches<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

function listDirs(p: string): string[] {
  try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; }
}

/** Every folder a chat (any account) points at, plus the app's worktree list. */
function candidateFolders(p: Profile): string[] {
  const out = new Set<string>();
  const root = sessionsRoot(p);
  for (const acct of listDirs(root)) {
    for (const org of listDirs(path.join(root, acct))) {
      const dir = path.join(root, acct, org);
      for (const f of chatFiles(dir)) {
        try {
          const r = readJson<ChatRecord>(path.join(dir, f), 1);
          for (const c of [r.cwd, r.originCwd]) if (typeof c === 'string' && c) out.add(c);
        } catch { /* skip */ }
      }
    }
  }
  try {
    const w = readJson<{ worktrees?: Record<string, { path?: string }> }>(path.join(p.claudeDataDir, 'git-worktrees.json'), 1);
    for (const v of Object.values(w.worktrees ?? {})) if (v.path) out.add(v.path);
  } catch { /* none */ }
  return [...out].filter((f) => fs.existsSync(f));
}

async function statusOf(top: string): Promise<CodeRepoStatus> {
  const s: CodeRepoStatus = { path: top, name: path.basename(top), branch: '', changedFiles: 0, untrackedFiles: 0, unpushedCommits: 0, isWorktree: false, error: null };
  try {
    const [branch, gitDir, status, unpushed] = await Promise.all([
      git(top, ['rev-parse', '--abbrev-ref', 'HEAD']),
      git(top, ['rev-parse', '--git-dir']),
      git(top, ['status', '--porcelain']),
      git(top, ['rev-list', '--count', '--branches', '--not', '--remotes']),
    ]);
    s.branch = branch.trim();
    s.isWorktree = /[\\/]worktrees[\\/]/.test(gitDir.trim());
    const lines = status.split('\n').filter(Boolean);
    s.untrackedFiles = lines.filter((l) => l.startsWith('??')).length;
    s.changedFiles = lines.length - s.untrackedFiles;
    s.unpushedCommits = Number(unpushed.trim()) || 0;
  } catch (e) {
    s.error = (e as Error).message.split('\n')[0];
  }
  return s;
}

/** folders: check these instead of the chats' folders (the self-test uses it). */
export async function scanRepos(p: Profile, folders?: string[]): Promise<CodeRepoStatus[]> {
  const tops = await inBatches(folders ?? candidateFolders(p), 6, async (folder) => {
    try { return path.normalize((await git(folder, ['rev-parse', '--show-toplevel'])).trim()); } catch { return null; }
  });
  const unique = [...new Map(tops.filter((t): t is string => Boolean(t)).map((t) => [t.toLowerCase(), t])).values()];
  const repos = await inBatches(unique, 4, statusOf);
  const weight = (r: CodeRepoStatus) => r.changedFiles + r.untrackedFiles + r.unpushedCommits;
  return repos.sort((a, b) => weight(b) - weight(a) || a.path.localeCompare(b.path));
}

const MAX_UNTRACKED_BYTES = 1024 ** 3;

/** Save unsaved work of every repo into <backupFolder>\code\<repo>-<hash>\. */
const hasWork = (r: CodeRepoStatus) => !r.error && Boolean(r.changedFiles || r.untrackedFiles || r.unpushedCommits);

export async function backupCode(p: Profile, backupFolder: string, onProgress: (s: string) => void, opts: { folders?: string[] } = {}): Promise<{ saved: number; warnings: string[] }> {
  const all = await scanRepos(p, opts.folders);
  const known = new Set(all.map((r) => path.normalize(r.path).toLowerCase()));
  const repos = all.filter(hasWork);
  const warnings: string[] = [];
  const bundled = new Set<string>();
  let saved = 0;
  // repos can grow while this runs: a separate checkout found inside one is saved as its own folder.
  for (let i = 0; i < repos.length; i++) {
    const r = repos[i];
    onProgress(`Saving unsaved code ${i + 1} of ${repos.length}: ${r.name}`);
    const out = path.join(backupFolder, 'code', `${r.name}-${crypto.createHash('sha1').update(r.path.toLowerCase()).digest('hex').slice(0, 6)}`);
    fs.mkdirSync(out, { recursive: true });
    const head = await git(r.path, ['rev-parse', 'HEAD']).then((s) => s.trim()).catch(() => 'none');
    fs.writeFileSync(path.join(out, 'info.txt'), [
      `Folder:   ${r.path}`, `Branch:   ${r.branch}`, `Commit:   ${head}`,
      `Changed:  ${r.changedFiles}`, `Untracked: ${r.untrackedFiles}`, `Unpushed (all branches): ${r.unpushedCommits}`, '',
      'To put it back, in that folder:',
      '  git apply --index changes.patch          (edits to tracked files)',
      '  tar -xzf untracked.tar.gz                (new files)',
      '  git fetch unpushed.bundle "refs/heads/*:refs/remotes/backup/*"   (commits)', '',
    ].join('\r\n'));
    try {
      if (r.changedFiles) fs.writeFileSync(path.join(out, 'changes.patch'), await git(r.path, ['diff', 'HEAD', '--binary'], 1024 ** 3));
      if (r.untrackedFiles) {
        const entries = (await git(r.path, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean);
        // git lists a separate checkout inside this one (such as a Claude worktree under .claude\worktrees) as a
        // single folder entry. Packing it whole once took over 20 minutes (89,000 package files) and slipped past
        // the size check, which saw the folder as 0 bytes. Never pack it here: save it as its own folder instead.
        const isDir = (f: string) => { try { return f.endsWith('/') || fs.statSync(path.join(r.path, f)).isDirectory(); } catch { return false; } };
        const nested = entries.filter(isDir);
        const files = entries.filter((f) => !isDir(f));
        for (const n of nested) {
          const dir = path.normalize(path.join(r.path, n));
          if (known.has(dir.toLowerCase())) continue;
          known.add(dir.toLowerCase());
          const s = fs.existsSync(path.join(dir, '.git')) ? await statusOf(dir) : null;
          if (s && hasWork(s)) repos.push(s);
        }
        if (nested.length) fs.appendFileSync(path.join(out, 'info.txt'), `Not packed here (separate checkouts, saved as their own folders when they have unsaved work): ${nested.join(', ')}\r\n`);
        let bytes = 0;
        for (const f of files) { try { bytes += fs.statSync(path.join(r.path, f)).size; } catch { /* gone */ } }
        if (bytes > MAX_UNTRACKED_BYTES) warnings.push(`${r.name}: new files are ${(bytes / 1024 ** 3).toFixed(1)} GB, not copied. Commit them or add them to .gitignore.`);
        else if (files.length) {
          const res = await writeTarGz(path.join(out, 'untracked.tar.gz'), r.path, files);
          if (res.problems.length) warnings.push(`${r.name}: ${res.problems.length} new files changed while being saved.`);
        }
      }
      // Worktrees share their repo's branches: one bundle per repo is enough.
      const common = path.resolve(r.path, (await git(r.path, ['rev-parse', '--git-common-dir'])).trim()).toLowerCase();
      if (r.unpushedCommits && !bundled.has(common)) {
        await git(r.path, ['bundle', 'create', path.join(out, 'unpushed.bundle'), '--branches', '--not', '--remotes']);
        bundled.add(common);
      }
      saved++;
    } catch (e) {
      warnings.push(`${r.name}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  log(p, warnings.length ? 'warn' : 'info', 'code', `Saved unsaved code from ${saved} of ${repos.length} folders.${warnings.length ? ' ' + warnings.join(' ') : ''}`);
  return { saved, warnings };
}
