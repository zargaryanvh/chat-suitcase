// Shapes shared by the local server and the browser UI.

export interface Profile {
  /** Short name shown in the UI, e.g. "Sam's laptop". */
  name: string;
  /** Claude desktop data folder, e.g. %LOCALAPPDATA%\Claude-Data\claude_xxxx. Holds claude-code-sessions. */
  claudeDataDir: string;
  /** Claude Code's own folder, normally %USERPROFILE%\.claude. Holds projects\ (the conversations). */
  claudeHomeDir: string;
  /** Where backups go. Never the system drive when it is nearly full. */
  backupDir: string;
  /** Daily backup time, 24h "HH:MM", laptop local time. */
  backupTime: string;
  /** How many daily backups to keep. Safety backups are never removed automatically. */
  keepDaily: number;
  /** Email per account id, remembered once the guide asks "which email is signed in now?". */
  accounts: Record<string, { email: string }>;
}

export interface ProfileListing {
  active: string | null;
  files: string[];
  profile: Profile | null;
  detected: Profile;
  profilesDir: string;
}

export interface OrgFolder {
  orgId: string;
  chats: number;
  newestChatAt: number | null;
  newestFileAt: number | null;
}

export interface AccountInfo {
  accountId: string;
  email: string | null;
  emailSource: 'profile' | 'detected' | null;
  isCurrent: boolean;
  /** The organisation folder the app is using for this account. */
  orgId: string | null;
  orgs: OrgFolder[];
  chats: number;
  open: number;
  archived: number;
  newestChatAt: number | null;
}

export interface ChatInfo {
  sessionId: string;
  title: string;
  project: string;
  cwd: string;
  archived: boolean;
  parentId: string | null;
  lastActivityAt: number;
  /** A Claude Code process for this chat is alive and not idle right now. */
  working: boolean;
  /** Title starts with the globe icon some setups use for "phone on". A hint only. */
  phoneHint: boolean;
}

export interface LiveStatus {
  /** The Claude desktop app itself is open. */
  claudeRunning: boolean;
  claudeProcessCount: number;
  /** Claude Code agent processes still running (they can linger a little after the app quits). */
  leftoverAgents: number;
  currentAccountId: string | null;
  workingChats: { sessionId: string; title: string }[];
  dataDirOk: boolean;
  backupDirOk: boolean;
  backupDirFreeGb: number | null;
  /** This copy of the app was started from inside a Claude chat, so it stops when Claude quits. */
  startedInsideClaude: boolean;
}

export type MoveAction = 'copy' | 'update' | 'same' | 'target-newer' | 'deleted-in-target';

export interface MovePlanItem {
  sessionId: string;
  title: string;
  project: string;
  archived: boolean;
  action: MoveAction;
}

export interface MovePlan {
  fromAccountId: string;
  fromOrgId: string;
  toAccountId: string;
  toOrgId: string;
  items: MovePlanItem[];
  counts: Record<MoveAction, number>;
  willWrite: number;
  /** Chats only the target has that a mirror sets aside (into the backup folder, not deleted). Recent ones not counted. */
  extraInTarget: number;
  /** Chats only the target has that were used there since its last move: new work, kept by a mirror unless asked. */
  recentInTarget: number;
  /** The target's last move in or out (ms), or null when this tool never moved it. */
  syncedAt: number | null;
  /** Every chat only the target has, recent ones first, then newest first. */
  extras: MovePlanExtra[];
  /** The server takes the owner's ticks (skip, aside). Missing on an older server, which would ignore them. */
  canPick?: boolean;
}

export interface MovePlanExtra {
  sessionId: string;
  title: string;
  project: string;
  archived: boolean;
  lastActivityAt: number;
  /** Used in the target after its last move. */
  recent: boolean;
}

export interface MoveResult {
  written: number;
  verified: number;
  archivedInTarget: number;
  openInTarget: number;
  problems: string[];
  safetySnapshot: string;
  /** Chats set aside from the target because it was made to match the source exactly (mirror). */
  removed: number;
  removedTo: string | null;
  /** Chats only the target had that were kept because they were used there since its last move. */
  keptRecent: number;
  /** Source chats the owner unticked: not copied (and, in a mirror, set aside from the target if it had them). */
  skipped?: number;
  /** Chats only the target had that the owner chose to keep (unticked in the set-aside list). */
  keptChosen?: number;
}

export interface BackupInfo {
  id: string;
  kind: 'daily' | 'safety';
  createdAt: number;
  complete: boolean;
  sizeBytes: number;
  chats: number;
  conversationFiles: number;
  skippedFiles: number;
  note: string;
  path: string;
  hasCode: boolean;
}

export interface CodeRepoStatus {
  path: string;
  name: string;
  branch: string;
  changedFiles: number;
  untrackedFiles: number;
  unpushedCommits: number;
  isWorktree: boolean;
  error: string | null;
}

export interface JobState {
  id: string;
  kind: string;
  running: boolean;
  startedAt: number;
  finishedAt: number | null;
  progress: string;
  ok: boolean | null;
  error: string | null;
  result: unknown;
}

export interface LogEntry {
  at: number;
  level: 'info' | 'warn' | 'error';
  action: string;
  message: string;
}

export interface ScheduleStatus {
  installed: boolean;
  time: string | null;
  lastRun: string | null;
  lastResult: string | null;
  nextRun: string | null;
}
