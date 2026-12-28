// Command line entry for the scheduled daily backup:
//   node dist/server/backupCli.js --profile <file> [--kind daily|safety]
import { loadActiveProfile } from './profile.js';
import { makeBackup } from './backup.js';
import { log, pruneLogs } from './log.js';

const argv = process.argv.slice(2);
const at = (flag: string) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
const profileArg = at('--profile');
if (profileArg) process.env.CCM_PROFILE = profileArg;
const kind = at('--kind') === 'safety' ? 'safety' : 'daily';

const active = loadActiveProfile();
if (!active) {
  console.error('No profile. Pass --profile <file> or choose one in the app.');
  process.exit(2);
}
try {
  await makeBackup(active.profile, kind, kind === 'daily' ? 'Daily backup' : 'Safety backup (command line)', true, (s) => console.log(s));
  pruneLogs(active.profile);
  process.exit(0);
} catch (e) {
  log(active.profile, 'error', 'backup', `Command line backup failed: ${(e as Error).message}`);
  process.exit(1);
}
