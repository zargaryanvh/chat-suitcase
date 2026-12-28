// The daily backup as a Windows scheduled task (runs even when this app is closed;
// if the laptop was off at the set time, it runs as soon as it is back on).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Profile, ScheduleStatus } from '../shared/types.js';
import { APP_ROOT } from './profile.js';
import { log } from './log.js';

export const TASK_NAME = 'Chat Suitcase daily backup';
/** The task's name before the app was renamed. Still shown; replaced when the switch is used. */
const OLD_TASK_NAME = 'Claude Chat Mover daily backup';

function ps(script: string): string {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

export function installSchedule(p: Profile, profileFile: string): ScheduleStatus {
  const vbs = path.join(APP_ROOT, 'scripts', 'backup-hidden.vbs');
  const cli = path.join(APP_ROOT, 'dist', 'server', 'backupCli.js');
  if (!fs.existsSync(cli)) throw new Error('Build the app first (npm run build).');
  const args = `"${vbs}" "${process.execPath}" "${cli}" "${profileFile}"`;
  ps([
    `$a = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ${q(args)} -WorkingDirectory ${q(APP_ROOT)}`,
    `$t = New-ScheduledTaskTrigger -Daily -At ${q(p.backupTime)}`,
    `$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew`,
    `Register-ScheduledTask -TaskName ${q(TASK_NAME)} -Action $a -Trigger $t -Settings $s -Description 'Backs up Claude Code chats and conversations. Made by chat-suitcase.' -Force | Out-Null`,
    `Unregister-ScheduledTask -TaskName ${q(OLD_TASK_NAME)} -Confirm:$false -ErrorAction SilentlyContinue`,
    'exit 0',
  ].join('; '));
  log(p, 'info', 'schedule', `Daily backup turned on at ${p.backupTime}, keeping the last ${p.keepDaily}.`);
  return scheduleStatus();
}

export function removeSchedule(p: Profile): ScheduleStatus {
  ps(`Unregister-ScheduledTask -TaskName ${q(TASK_NAME)},${q(OLD_TASK_NAME)} -Confirm:$false -ErrorAction SilentlyContinue; exit 0`);
  log(p, 'info', 'schedule', 'Daily backup turned off.');
  return scheduleStatus();
}

export function scheduleStatus(): ScheduleStatus {
  try {
    const out = ps([
      `$t = Get-ScheduledTask -TaskName ${q(TASK_NAME)} -ErrorAction SilentlyContinue; if (-not $t) { $t = Get-ScheduledTask -TaskName ${q(OLD_TASK_NAME)} -ErrorAction SilentlyContinue }`,
      `if (-not $t) { '{"installed":false}' ; exit }`,
      `$i = $t | Get-ScheduledTaskInfo`,
      `$at = $t.Triggers[0].StartBoundary`,
      `[pscustomobject]@{ installed = $true; time = $(if ($at) { ([datetime]$at).ToString('HH:mm') } else { $null }); lastRun = $(if ($i.LastRunTime.Year -gt 2000) { $i.LastRunTime.ToString('yyyy-MM-dd HH:mm') } else { $null }); lastResult = [string]$i.LastTaskResult; nextRun = $(if ($i.NextRunTime) { $i.NextRunTime.ToString('yyyy-MM-dd HH:mm') } else { $null }) } | ConvertTo-Json -Compress`,
    ].join('; ')).trim();
    const j = JSON.parse(out) as Partial<ScheduleStatus>;
    return { installed: Boolean(j.installed), time: j.time ?? null, lastRun: j.lastRun ?? null, lastResult: j.lastResult ?? null, nextRun: j.nextRun ?? null };
  } catch {
    return { installed: false, time: null, lastRun: null, lastResult: null, nextRun: null };
  }
}
