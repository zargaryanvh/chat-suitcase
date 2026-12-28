// Draws the README pictures (docs\*.png) from made-up accounts and chats, so nothing real is ever shown.
//   npm run pictures
// Uses its own data folder, port and profile; the real Claude folders and the running app are not touched.
'use strict';
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs');
// A folder without a user name in it: the Backups page shows its path.
const DEMO = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'chat-suitcase-demo');
const PORT = 5197;
const BASE = `http://127.0.0.1:${PORT}`;
app.setPath('userData', path.join(require('node:os').tmpdir(), 'chat-suitcase-pictures'));

const WORK = { id: '11111111-1111-4111-8111-111111111111', org: '11111111-aaaa-4aaa-8aaa-111111111111', email: 'sam@work.example' };
const HOME = { id: '22222222-2222-4222-8222-222222222222', org: '22222222-bbbb-4bbb-8bbb-222222222222', email: 'sam@home.example' };
const CHATS = [
  ['Plan the summer trip app', 'trip-planner', 0], ['Fix the map zoom on phones', 'trip-planner', 0, 0], ['Add packing list', 'trip-planner', 0, 0],
  ['Recipe site: new search', 'recipe-site', 0], ['Speed up the photo pages', 'recipe-site', 0], ['Garden sensor dashboard', 'garden-sensors', 0],
  ['Read the soil sensor every hour', 'garden-sensors', 0, 5], ['Old login page', 'recipe-site', 1], ['Try dark colours', 'trip-planner', 1], ['First sensor test', 'garden-sensors', 1],
];
const DATA = path.join(DEMO, 'Claude-Data');
const now = Date.now();

function makeData() {
  fs.rmSync(DEMO, { recursive: true, force: true });
  const id = (i) => `local_${crypto.createHash('md5').update(`chat${i}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')}`;
  const write = (acct, i, [title, project, archived, parent], age) => {
    const dir = path.join(DATA, 'claude-code-sessions', acct.id, acct.org);
    fs.mkdirSync(dir, { recursive: true });
    const at = now - age * 3600_000;
    const rec = { sessionId: id(i), title, cwd: `C:\\Projects\\${project}`, isArchived: archived === 1, createdAt: at - 9e6, lastActivityAt: at };
    if (parent !== undefined) rec.spawnedFrom = { sessionId: id(parent) };
    fs.writeFileSync(path.join(dir, `${rec.sessionId}.json`), JSON.stringify(rec));
    return rec;
  };
  const index = (acct, recs) => fs.writeFileSync(path.join(DATA, 'claude-code-sessions', acct.id, acct.org, 'archived-sessions.idx'), JSON.stringify({ v: 1, archived: recs.filter((r) => r.isArchived).map((r) => r.sessionId) }));
  index(WORK, CHATS.map((c, i) => write(WORK, i, c, 2 + i * 7)));
  index(HOME, [...[3, 4, 7, 8].map((i) => write(HOME, i, CHATS[i], 60 + i * 7)), write(HOME, 90, ['Birthday quiz', 'quiz', 0], 400)]);
  const conv = path.join(DEMO, 'claude-home', 'projects', 'C--Projects');
  fs.mkdirSync(conv, { recursive: true });
  for (let i = 0; i < CHATS.length; i++) fs.writeFileSync(path.join(conv, `${i}.jsonl`), crypto.randomBytes(400_000).toString('hex') + '\n');
  signIn(HOME);
  fs.mkdirSync(path.join(DEMO, 'profiles'), { recursive: true });
  fs.writeFileSync(path.join(DEMO, 'profiles', 'sam.json'), JSON.stringify({
    name: "Sam's laptop", claudeDataDir: DATA, claudeHomeDir: path.join(DEMO, 'claude-home'), backupDir: path.join(DEMO, 'Claude-Backups'),
    backupTime: '03:00', keepDaily: 3, accounts: { [WORK.id]: { email: WORK.email }, [HOME.id]: { email: HOME.email } },
  }));
}
function signIn(acct) { fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ lastKnownAccountUuid: acct.id, lastActiveOrgUuid: acct.org })); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(p, body) {
  const r = await fetch(BASE + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`);
  return r.json();
}
async function backup(kind) {
  await call('/api/backup', { kind, note: kind === 'daily' ? 'Daily backup' : 'Before moving accounts' });
  for (let i = 0; i < 120; i++) { await wait(250); const j = await call('/api/job'); if (!j.running) { if (!j.ok) throw new Error(j.error); return; } }
  throw new Error('The demo backup did not finish.');
}

async function main() {
  makeData();
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', CCM_PORT: String(PORT), CCM_PROFILES_DIR: path.join(DEMO, 'profiles'), CCM_PROFILE: path.join(DEMO, 'profiles', 'sam.json'), CCM_FAKE_CLAUDE_CLOSED: '1' };
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_PID']) delete env[k];
  const server = spawn(process.execPath, [path.join(ROOT, 'dist', 'server', 'index.js')], { cwd: ROOT, env, windowsHide: true, stdio: 'ignore' });
  try {
    for (let i = 0; ; i++) { try { const l = await call('/api/profile'); if (l.active !== 'sam.json') throw new Error('Another copy answers on the demo port.'); break; } catch (e) { if (i > 60) throw e; await wait(250); } }
    await backup('daily'); await wait(1100); await backup('safety');
    fs.mkdirSync(OUT, { recursive: true });
    const win = new BrowserWindow({ width: 1300, height: 860, show: false, webPreferences: { offscreen: true, sandbox: true } });
    const js = (s) => win.webContents.executeJavaScript(s);
    const shot = async (name) => { await wait(1500); fs.writeFileSync(path.join(OUT, `${name}.png`), (await win.webContents.capturePage()).toPNG()); console.log(`docs/${name}.png`); };
    const page = async (label) => { await js(`[...document.querySelectorAll('nav [role=button]')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`); await wait(1200); };
    const guide = async (from, to, done) => {
      await js(`localStorage.setItem('ccm-guide-v1', ${JSON.stringify(JSON.stringify({ from: from.id, to: to.id, newEmail: '', knownIds: [WORK.id, HOME.id], done: Object.fromEntries(done.map((k) => [k, true])) }))})`);
      await win.loadURL(BASE); await wait(2500);
    };
    const scrollTo = (text) => js(`{ const e = [...document.querySelectorAll('main p')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 40); }`);
    await win.loadURL(BASE);
    signIn(WORK);
    await guide(WORK, HOME, []); await shot('1-choose-accounts');
    signIn(HOME);
    await guide(WORK, HOME, ['backup', 'phone', 'stop', 'quit', 'signin']); await scrollTo('Copy your chats'); await shot('2-pick-chats');
    await page('Chats'); await js('window.scrollTo(0, 0)'); await shot('3-chats');
    // The daily backup is this laptop's own scheduled task: show a made-up answer instead.
    const demoTask = { installed: true, time: '03:00', lastRun: 'today 03:00', lastResult: '0', nextRun: 'tomorrow 03:00' };
    await js(`{ const real = window.fetch; window.fetch = (u, o) => (u === '/api/schedule' ? Promise.resolve(new Response(${JSON.stringify(JSON.stringify(demoTask))})) : real(u, o)); void 0; }`);
    win.setContentSize(1430, 560);
    await page('Backups'); await js('window.scrollTo(0, 0)'); await shot('4-backups');
    win.destroy();
  } finally { server.kill(); await wait(500); fs.rmSync(DEMO, { recursive: true, force: true }); }
}

app.whenReady().then(main).then(() => 0, (e) => { console.error(e); return 1; }).then((code) => app.exit(code));
app.on('window-all-closed', () => {});
