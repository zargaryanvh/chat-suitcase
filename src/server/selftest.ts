// Self-test on throwaway copies. Never touches the real Claude folders:
// copies two real accounts' chat folders into .test-sandbox, then moves there and back,
// checks every promise (counts, archived state, phone links cleared, source untouched,
// deleted chats respected, backups pruned, restores working).
//   npm run selftest
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import * as tar from 'tar';
import { backupCode } from './codeSafety.js';
import { refuse } from './guard.js';
import fs from 'node:fs';
import path from 'node:path';
import type { Profile } from '../shared/types.js';
import { APP_ROOT, detectProfile, sessionsRoot } from './profile.js';
import { applyMove, planMove } from './move.js';
import { listAccounts, readJson, chatFiles, type ChatRecord } from './store.js';
import { listBackups, makeBackup, restoreChats, restoreConversations } from './backup.js';

const SANDBOX = path.join(APP_ROOT, '.test-sandbox');
let failures = 0;
function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failures++;
}

function hashDir(dir: string): string {
  const h = crypto.createHash('sha1');
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) h.update(f).update(fs.readFileSync(p));
  }
  return h.digest('hex');
}

const real = detectProfile();
if (!real.claudeDataDir) { console.error('No Claude data folder found on this laptop.'); process.exit(2); }

fs.rmSync(SANDBOX, { recursive: true, force: true });
const data = path.join(SANDBOX, 'Claude-Data');
const home = path.join(SANDBOX, 'claude-home');
fs.mkdirSync(path.join(home, 'projects', 'C--demo'), { recursive: true });
fs.cpSync(sessionsRoot(real), path.join(data, 'claude-code-sessions'), { recursive: true });
fs.copyFileSync(path.join(real.claudeDataDir, 'config.json'), path.join(data, 'config.json'));
for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(home, 'projects', 'C--demo', `t${i}.jsonl`), `{"line":${i}}\n`.repeat(200));

const profile: Profile = { name: 'selftest', claudeDataDir: data, claudeHomeDir: home, backupDir: path.join(SANDBOX, 'backups'), backupTime: '03:00', keepDaily: 3, accounts: {} };
const profileFile = path.join(SANDBOX, 'profile.json');
fs.writeFileSync(profileFile, JSON.stringify(profile));
process.env.CCM_PROFILE = profileFile;
process.env.CCM_FAKE_CLAUDE_CLOSED = '1';

const accounts = listAccounts(profile).filter((a) => a.orgId);
console.log(`Sandbox has ${accounts.length} accounts: ${accounts.map((a) => `${a.accountId.slice(0, 8)} (${a.chats} chats)`).join(', ')}`);
if (accounts.length < 2) {
  // Only one account on this laptop: make an empty second one, like a first sign-in would.
  const fake = '00000000-0000-4000-8000-000000000001';
  fs.mkdirSync(path.join(data, 'claude-code-sessions', fake, '00000000-0000-4000-8000-000000000002'), { recursive: true });
  accounts.push(...listAccounts(profile).filter((a) => a.accountId === fake));
}
const A = accounts.find((a) => a.isCurrent) ?? accounts[0];
const B = accounts.find((a) => a.accountId !== A.accountId)!;
const dirA = path.join(data, 'claude-code-sessions', A.accountId, A.orgId!);
const dirB = path.join(data, 'claude-code-sessions', B.accountId, B.orgId!);
const aIds = new Set(chatFiles(dirA));
const bBefore = new Set(chatFiles(dirB));
const aArchived = chatFiles(dirA).filter((f) => readJson<ChatRecord>(path.join(dirA, f)).isArchived === true);
const aHash = hashDir(dirA);

// 1. Move A -> B
const plan1 = planMove(profile, A.accountId, B.accountId);
const expectNew = [...aIds].filter((f) => !bBefore.has(f)).length;
check(plan1.counts.copy === expectNew, `preview: ${plan1.counts.copy} chats to copy (expected ${expectNew})`);
const r1 = await applyMove(profile, A.accountId, B.accountId, () => {});
check(r1.written === plan1.willWrite && r1.verified === r1.written, `copied ${r1.written}, read back ${r1.verified}`);
check(r1.problems.length === 0, 'no problems reported');
check(hashDir(dirA) === aHash, 'source account folder is byte-for-byte unchanged');
const bAfter = chatFiles(dirB);
check([...aIds].every((f) => bAfter.includes(f)), 'every chat of the source is now in the target');
const idxB = readJson<{ archived: string[] }>(path.join(dirB, 'archived-sessions.idx'));
check(aArchived.every((f) => idxB.archived.includes(f.replace(/\.json$/, ''))), `all ${aArchived.length} archived chats are in the target's archived list`);
const openInB = bAfter.filter((f) => aIds.has(f)).filter((f) => readJson<ChatRecord>(path.join(dirB, f)).isArchived !== true).length;
check(openInB === aIds.size - aArchived.length, `open chats stay open (${openInB})`);
const written1 = new Set(plan1.items.filter((i) => i.action === 'copy' || i.action === 'update').map((i) => `${i.sessionId}.json`));
const phoneLeft = bAfter.filter((f) => written1.has(f)).filter((f) => {
  const r = readJson<ChatRecord>(path.join(dirB, f));
  return Array.isArray(r.bridgeSessionIds) && r.bridgeSessionIds.length > 0;
}).length;
check(phoneLeft === 0, 'old phone links cleared on the copies');
const parentsOk = bAfter.filter((f) => aIds.has(f)).every((f) => {
  const a = readJson<ChatRecord>(path.join(dirA, f));
  const b = readJson<ChatRecord>(path.join(dirB, f));
  return JSON.stringify(a.spawnedFrom ?? null) === JSON.stringify(b.spawnedFrom ?? null) && a.cliSessionId === b.cliSessionId;
});
check(parentsOk, 'parent links and conversation ids identical');
const again = planMove(profile, A.accountId, B.accountId);
check(again.willWrite === 0, 'running the same move twice writes nothing the second time');

// 2. Work in B, delete one chat in A's view, then move back B -> A
const sample = [...aIds][0];
const rec = readJson<ChatRecord>(path.join(dirB, sample));
fs.writeFileSync(path.join(dirB, sample), JSON.stringify({ ...rec, lastActivityAt: Number(rec.lastActivityAt ?? 0) + 60_000, isArchived: !rec.isArchived }));
{ // Claude keeps the archived list in step with the chat; do the same here.
  const idx = readJson<{ archived: string[] }>(path.join(dirB, 'archived-sessions.idx'));
  const id = sample.replace(/.json$/, '');
  const list = idx.archived.filter((x) => x !== id);
  if (!rec.isArchived) list.push(id);
  fs.writeFileSync(path.join(dirB, 'archived-sessions.idx'), JSON.stringify({ ...idx, archived: list }));
}
const bOnly = bAfter.filter((f) => !aIds.has(f));
if (bOnly.length) fs.writeFileSync(path.join(dirA, `deleted_${bOnly[0].replace(/^local_/, '').replace(/\.json$/, '')}`), String(Date.now()));
const plan2 = planMove(profile, B.accountId, A.accountId);
check(plan2.items.find((i) => `${i.sessionId}.json` === sample)?.action === 'update', 'a chat continued in the other account comes back as "update"');
if (bOnly.length) check(plan2.items.find((i) => `${i.sessionId}.json` === bOnly[0])?.action === 'deleted-in-target', 'a chat deleted in the target is not brought back');
await applyMove(profile, B.accountId, A.accountId, () => {});
const back = readJson<ChatRecord>(path.join(dirA, sample));
check(Boolean(back.isArchived) === !rec.isArchived, 'the archive change made in the other account came back');
const idxA = readJson<{ archived: string[] }>(path.join(dirA, 'archived-sessions.idx'));
check(idxA.archived.includes(sample.replace(/\.json$/, '')) === !rec.isArchived, "the archived list matches the chat's state");

// 2b. "Keep only these chats": A -> B with replace leaves B with exactly A's chats; the rest are set aside, not deleted
const planR = planMove(profile, A.accountId, B.accountId);
const extraBefore = planR.extraInTarget;
const bCountBefore = chatFiles(dirB).length;
const rr0 = await applyMove(profile, A.accountId, B.accountId, () => {}, { replace: true });
const bNames = new Set(chatFiles(dirB));
const aNames = chatFiles(dirA);
check(bNames.size === aNames.length && aNames.every((f) => bNames.has(f)), `keep-only: target now has exactly the source's ${aNames.length} chats`);
check(rr0.removed === extraBefore && rr0.removed === bCountBefore - [...bNames].filter((f) => aNames.includes(f)).length, `keep-only: ${rr0.removed} other chats set aside`);
check(rr0.removed === 0 ? rr0.removedTo === null : Boolean(rr0.removedTo) && fs.readdirSync(rr0.removedTo!).length === rr0.removed, 'keep-only: every set-aside chat is in the backup folder');
const idxR = readJson<{ archived: string[] }>(path.join(dirB, 'archived-sessions.idx'));
check(idxR.archived.every((id) => bNames.has(`${id}.json`)), "keep-only: the archived list names only chats that are there");
const undo = await restoreChats(profile, rr0.safetySnapshot, () => {});
check(chatFiles(dirB).length === bCountBefore && undo.restored > 0, 'keep-only: Restore chat list on the snapshot brings them all back');

// 2c. Mirror round trip ("latest status"): the set shrinks and grows between moves, and every move
//     leaves the target with exactly the source's chats (minus ones deleted in the target), newer wins.
const names = (dir: string) => new Set(chatFiles(dir));
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));
const expectedAfter = (from: string, to: string) => {
  const pl = planMove(profile, from, to);
  const skip = new Set(pl.items.filter((i) => i.action === 'deleted-in-target').map((i) => `${i.sessionId}.json`));
  const kept = pl.extras.filter((x) => x.recent).map((x) => `${x.sessionId}.json`);
  return new Set([...[...names(from === A.accountId ? dirA : dirB)].filter((f) => !skip.has(f)), ...kept]);
};
const template = readJson<ChatRecord>(path.join(dirA, sample));
function newChat(dir: string, n: number): string {
  const id = `local_${crypto.randomUUID()}`;
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...template, sessionId: id, title: `selftest new chat ${n}`, isArchived: n % 2 === 0, lastActivityAt: Date.now() + n }));
  if (n % 2 === 0) { // Claude keeps the archived list in step with the chat; do the same here.
    const idx = readJson<{ archived: string[] }>(path.join(dir, 'archived-sessions.idx'));
    fs.writeFileSync(path.join(dir, 'archived-sessions.idx'), JSON.stringify({ ...idx, archived: [...idx.archived, id] }));
  }
  return `${id}.json`;
}
function archivedListOk(dir: string): boolean {
  const idx = new Set(readJson<{ archived: string[] }>(path.join(dir, 'archived-sessions.idx')).archived);
  return chatFiles(dir).every((f) => (readJson<ChatRecord>(path.join(dir, f)).isArchived === true) === idx.has(f.replace(/\.json$/, '')))
    && [...idx].every((id) => fs.existsSync(path.join(dir, `${id}.json`)));
}

const want1 = expectedAfter(A.accountId, B.accountId);
const m1 = await applyMove(profile, A.accountId, B.accountId, () => {}, { replace: true });
check(m1.problems.length === 0 && sameSet(names(dirB), want1), `mirror A->B: target has exactly the source's ${want1.size} chats (${m1.removed} set aside)`);
check(archivedListOk(dirB), "mirror A->B: the archived list matches every chat's state");

// Two days in B: three chats deleted there (file gone, tombstone left, like Claude does), two new ones, one continued.
const dropped = [...names(dirB)].filter((f) => f !== sample).slice(0, 3);
for (const f of dropped) { fs.rmSync(path.join(dirB, f)); fs.writeFileSync(path.join(dirB, `deleted_${f.replace(/^local_/, '').replace(/\.json$/, '')}`), String(Date.now())); }
const grown = [newChat(dirB, 1), newChat(dirB, 2)];
const cont = readJson<ChatRecord>(path.join(dirB, sample));
const contAt = Number(cont.lastActivityAt ?? 0) + 3_600_000;
fs.writeFileSync(path.join(dirB, sample), JSON.stringify({ ...cont, lastActivityAt: contAt, title: 'continued in B' }));
const bHash = hashDir(dirB);
// Meanwhile a chat was started in A after its last move (like this very session was): new work, so it is kept.
const fresh = newChat(dirA, 9);
const planBack = planMove(profile, B.accountId, A.accountId);
check(planBack.recentInTarget === 1 && planBack.extras.find((x) => `${x.sessionId}.json` === fresh)?.recent === true, 'mirror B->A preview: the chat started in A since its last move is marked to keep');
check(planBack.extraInTarget === dropped.length && dropped.every((f) => planBack.extras.some((x) => `${x.sessionId}.json` === f)), `mirror B->A preview: the ${dropped.length} chats deleted in B are listed to set aside`);
const want2 = expectedAfter(B.accountId, A.accountId);
const m2 = await applyMove(profile, B.accountId, A.accountId, () => {}, { replace: true });
check(m2.problems.length === 0 && sameSet(names(dirA), want2), `mirror B->A (set shrank by ${dropped.length}, grew by ${grown.length}): A has exactly B's ${want2.size} chats`);
check(grown.every((f) => fs.existsSync(path.join(dirA, f))), 'mirror B->A: chats new in B are copied');
check(Number(readJson<ChatRecord>(path.join(dirA, sample)).lastActivityAt) === contAt, 'mirror B->A: the chat continued in B comes back newer');
check(fs.existsSync(path.join(dirA, fresh)) && m2.keptRecent === 1, 'mirror B->A: the chat started in A since its last move is kept');
check(m2.removed === dropped.length && dropped.every((f) => fs.existsSync(path.join(m2.removedTo!, f))), 'mirror B->A: the dropped chats are in removed\\, not deleted');
check(archivedListOk(dirA), "mirror B->A: the archived list matches every chat's state");
check(hashDir(dirB) === bHash, 'mirror B->A: the source B is byte-for-byte unchanged');

// Back again later, after the set grew in A. B was just a source, so nothing in it counts as new work.
const grownA = [newChat(dirA, 3), newChat(dirA, 4), newChat(dirA, 5), newChat(dirA, 6)];
const want3 = expectedAfter(A.accountId, B.accountId);
const m3 = await applyMove(profile, A.accountId, B.accountId, () => {}, { replace: true });
check(m3.problems.length === 0 && sameSet(names(dirB), want3) && m3.removed === 0 && m3.written === grownA.length + 1, `mirror A->B again: ${m3.written} new chats copied, nothing set aside, sets equal`);
check(planMove(profile, A.accountId, B.accountId).willWrite === 0 && planMove(profile, A.accountId, B.accountId).extraInTarget === 0, 'mirror is stable: a second run would change nothing');
const undo2 = await restoreChats(profile, m2.safetySnapshot, () => {});
check(undo2.restored > 0 && dropped.every((f) => fs.existsSync(path.join(dirA, f))), 'mirror undo: Restore chat list on the snapshot before B->A brings the dropped chats back');

// 2d. Picking chat by chat (the owner's ticks). Mirror A -> B with some chats unticked: B ends with exactly
//     the ticked chats plus the B-only chats the owner kept; everything that leaves B is set aside, not deleted.
const idOf = (f: string) => f.replace(/\.json$/, '');
const iconChat = `local_${crypto.randomUUID()}`;
fs.writeFileSync(path.join(dirA, `${iconChat}.json`), JSON.stringify({ ...template, sessionId: iconChat, title: '\u{1F4BB} selftest icon chat', isArchived: false, lastActivityAt: Date.now() }));
const newInA = [newChat(dirA, 11), newChat(dirA, 12)];
const onlyInB = [newChat(dirB, 13), newChat(dirB, 14)];
const planP = planMove(profile, A.accountId, B.accountId);
check(planP.items.find((i) => i.sessionId === iconChat)?.title === '\u{1F4BB} selftest icon chat', 'pick: names are shown exactly as in Claude, icon included');
check(planP.canPick === true, 'pick: the preview says this server takes ticks');
const inBoth = planP.items.find((i) => (i.action === 'same' || i.action === 'update') && fs.existsSync(path.join(dirB, `${i.sessionId}.json`)))!;
const skipP = [idOf(newInA[0]), inBoth.sessionId];
const asideP = [idOf(onlyInB[0])];
const aHashP = hashDir(dirA);
// An earlier undo (Restore chat list) can leave B's archived list behind its files; this move must not add to that.
const outOfStep = (dir: string) => {
  const idx = new Set(readJson<{ archived: string[] }>(path.join(dir, 'archived-sessions.idx')).archived);
  const bad = chatFiles(dir).filter((f) => (readJson<ChatRecord>(path.join(dir, f)).isArchived === true) !== idx.has(idOf(f))).map(idOf);
  return new Set([...bad, ...[...idx].filter((id) => !fs.existsSync(path.join(dir, `${id}.json`)))]);
};
const stepBefore = outOfStep(dirB);
const deletedP = new Set(planP.items.filter((i) => i.action === 'deleted-in-target').map((i) => i.sessionId));
const wantP = new Set([...names(dirA)].filter((f) => !skipP.includes(idOf(f)) && !deletedP.has(idOf(f))));
for (const x of planP.extras) if (!asideP.includes(x.sessionId)) wantP.add(`${x.sessionId}.json`);
const mp = await applyMove(profile, A.accountId, B.accountId, () => {}, { replace: true, skip: skipP, aside: asideP });
check(mp.problems.length === 0 && sameSet(names(dirB), wantP), `pick: B has exactly the ${wantP.size} chats ticked or kept`);
check(!fs.existsSync(path.join(dirB, newInA[0])) && fs.existsSync(path.join(dirB, newInA[1])), 'pick: an unticked new chat is not copied, a ticked one is');
check(!fs.existsSync(path.join(dirB, `${inBoth.sessionId}.json`)) && fs.existsSync(path.join(mp.removedTo!, `${inBoth.sessionId}.json`)), 'pick: an unticked chat B had is set aside, not deleted');
check(!fs.existsSync(path.join(dirB, onlyInB[0])) && fs.existsSync(path.join(dirB, onlyInB[1])), 'pick: of the B-only chats, only the ticked one is set aside');
check(mp.skipped === 2 && (mp.keptChosen ?? 0) + mp.keptRecent === planP.extras.length - asideP.length, `pick: result counts ${mp.skipped} unticked, ${(mp.keptChosen ?? 0) + mp.keptRecent} kept`);
check([...outOfStep(dirB)].every((id) => stepBefore.has(id)), "pick: the move leaves no chat out of step with the archived list");
check(hashDir(dirA) === aHashP, 'pick: the source A is byte-for-byte unchanged');
// Without "keeps only the chats I ticked", an unticked chat is left exactly as it is in the target.
const upd = [...names(dirA)].find((f) => fs.existsSync(path.join(dirB, f)) && f !== sample)!;
const updRec = readJson<ChatRecord>(path.join(dirA, upd));
fs.writeFileSync(path.join(dirA, upd), JSON.stringify({ ...updRec, lastActivityAt: Number(updRec.lastActivityAt ?? 0) + 7_200_000 }));
const bFileBefore = fs.readFileSync(path.join(dirB, upd));
const ma = await applyMove(profile, A.accountId, B.accountId, () => {}, { skip: [idOf(upd)] });
check(ma.removed === 0 && fs.readFileSync(path.join(dirB, upd)).equals(bFileBefore), 'pick, add only: an unticked chat is left exactly as it is in the target');

// 3. Backups while a conversation keeps growing (like a live chat), with a long path too
const longDir = path.join(home, 'projects', 'C--a-very-long-project-folder-name-that-goes-on-and-on', 'subagents-with-a-long-name-as-well');
fs.mkdirSync(longDir, { recursive: true });
fs.writeFileSync(path.join(longDir, 'agent-0123456789abcdef0123456789abcdef.jsonl'), '{"a":1}\n');
for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(home, 'projects', 'C--demo', `pad${i}.jsonl`), `{"pad":${i}}\n`.repeat(50));
const live = path.join(home, 'projects', 'C--demo', 'live.jsonl');
fs.writeFileSync(live, '{"start":true}\n');
const grower = setInterval(() => fs.appendFileSync(live, `{"t":${Date.now()},"x":"${'y'.repeat(2000)}"}\n`), 1);
let growOk = true;
try { await makeBackup(profile, 'daily', 'while growing', true); } catch (e) { growOk = false; console.log('   ', (e as Error).message); }
clearInterval(grower);
check(growOk, 'a backup succeeds while a conversation is growing');

// 4. Backups: keep last 3, restore chats, restore a shortened conversation
for (let i = 0; i < 4; i++) { await makeBackup(profile, 'daily', `test ${i}`, true); await new Promise((r) => setTimeout(r, 1100)); }
check(listBackups(profile).filter((b) => b.kind === 'daily').length === 3, 'daily backups: only the last 3 kept');
const newest = listBackups(profile).find((b) => b.kind === 'daily')!;
fs.rmSync(path.join(dirA, sample));
const rr = await restoreChats(profile, newest.id, () => {});
check(fs.existsSync(path.join(dirA, sample)) && rr.restored > 0, `restore brings a removed chat back (${rr.restored} records restored)`);
const conv = path.join(home, 'projects', 'C--demo', 't0.jsonl');
fs.writeFileSync(conv, '{"line":0}\n');
const rc = await restoreConversations(profile, newest.id, () => {});
check(fs.statSync(conv).size > 100 && rc.restored === 1, 'restore brings back a shortened conversation and leaves the rest');

// 5. Code backup: a separate checkout inside a project (a Claude worktree under .claude\worktrees, full of
//    packages) is never packed whole into the project's new files; its own unsaved work is saved as its own folder.
{
  const g = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', ...args], { encoding: 'utf8', windowsHide: true });
  const repo = path.join(SANDBOX, 'code-repo');
  fs.mkdirSync(repo, { recursive: true });
  g(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\n');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'first');
  const wt = path.join(repo, '.claude', 'worktrees', 'wt-test');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'wt-test');
  const pkgs = path.join(wt, 'node_modules', 'pkg');
  fs.mkdirSync(pkgs, { recursive: true });
  for (let i = 0; i < 400; i++) fs.writeFileSync(path.join(pkgs, `f${i}.js`), 'x'.repeat(100));
  fs.writeFileSync(path.join(repo, 'notes.txt'), 'new in the project\n');
  fs.writeFileSync(path.join(wt, 'wt-new.txt'), 'new in the worktree\n');
  const codeOut = path.join(SANDBOX, 'code-backup');
  fs.mkdirSync(codeOut, { recursive: true });
  const started = Date.now();
  const cb = await backupCode(profile, codeOut, () => {}, { folders: [repo] });
  const listTar = async (file: string) => { const names: string[] = []; await tar.t({ file, onReadEntry: (e) => { names.push(e.path); } }); return names; };
  const dirs = fs.readdirSync(path.join(codeOut, 'code'));
  const repoDir = dirs.find((d) => d.startsWith('code-repo-'));
  const wtDir = dirs.find((d) => d.startsWith('wt-test-'));
  const repoTar = repoDir ? await listTar(path.join(codeOut, 'code', repoDir, 'untracked.tar.gz')) : [];
  check(repoTar.includes('notes.txt') && !repoTar.some((n) => n.startsWith('.claude')), `code backup: the project's new files are saved, its worktree folder is not packed into them (${Date.now() - started} ms)`);
  const wtTar = wtDir ? await listTar(path.join(codeOut, 'code', wtDir, 'untracked.tar.gz')) : [];
  check(cb.warnings.length === 0 && wtTar.includes('wt-new.txt') && !wtTar.some((n) => n.includes('node_modules')), "code backup: the worktree's own new file is saved as its own folder, without its packages");
}

// 6. A third account, never used on this laptop. Signing in leaves two empty folders: its own organisation's and,
//    newer, one named after the previous account's. The chats must land in its own.
{
  const C = '00000000-0000-4000-8000-00000000000c';
  const own = '00000000-0000-4000-8000-0000000000c1';
  const cRoot = path.join(data, 'claude-code-sessions', C);
  const cfgFile = path.join(data, 'config.json');
  const cfg = readJson<Record<string, unknown>>(cfgFile);
  const says = (org: string | undefined) => fs.writeFileSync(cfgFile, JSON.stringify({ lastKnownAccountUuid: C, lastActiveOrgUuid: org }));
  const refused = () => { try { planMove(profile, A.accountId, C); return false; } catch (e) { return /not finished setting up/.test((e as Error).message); } };
  const empty = (org: string, at: number) => { const d = path.join(cRoot, org); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'scheduled-tasks.json'); fs.writeFileSync(f, '{}'); fs.utimesSync(f, at, at); };
  const t = Date.now() / 1000;
  empty(A.orgId!, t);
  says(own);
  check(refused(), "third account: only the previous account's folder is there, so the move stops and says so");
  empty(own, t - 600);
  says(undefined);
  check(refused(), 'third account: two empty folders and Claude does not say which, so the move stops');
  says(own);
  check(planMove(profile, A.accountId, C).toOrgId === own, 'third account: its own folder is picked, not the newer leftover one');
  const mc = await applyMove(profile, A.accountId, C, () => {}, { replace: true });
  check(mc.problems.length === 0 && mc.removed === 0 && sameSet(names(path.join(cRoot, own)), names(dirA)) && chatFiles(path.join(cRoot, A.orgId!)).length === 0, `third account: all ${mc.written} chats land in its own folder`);
  const onC = newChat(path.join(cRoot, own), 21);
  const toB = await applyMove(profile, C, B.accountId, () => {}, { replace: true });
  check(toB.problems.length === 0 && fs.existsSync(path.join(dirB, onC)), 'third account: a chat started there goes on to the next account');
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
}

// 7. Only this app's own screens may talk to the local server.
{
  const host = '127.0.0.1:5191';
  const json = { 'content-type': 'application/json' };
  check(refuse('GET', { host }, 5191) === null && refuse('POST', { host, origin: `http://${host}`, ...json }, 5191) === null, 'local server: the app itself is let in');
  check(refuse('POST', { host, origin: 'https://example.com', ...json }, 5191) !== null, 'local server: another web site is refused');
  check(refuse('GET', { host: 'example.com:5191' }, 5191) !== null, 'local server: another name pointing at this laptop is refused');
  check(refuse('POST', { host, 'content-type': 'text/plain' }, 5191) !== null, 'local server: a request that is not JSON is refused');
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed.');
if (!failures) fs.rmSync(SANDBOX, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
