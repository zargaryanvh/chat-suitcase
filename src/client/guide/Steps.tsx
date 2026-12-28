// One component per guide step. Each says exactly what to click, shows a picture of where,
// and reports done when the app can see it is done (or when you tick it, where it cannot).
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, CircularProgress, FormControlLabel, LinearProgress, List, ListItem, ListItemText, Stack, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { api, fmtGb, useJob, usePoll } from '../api';
import type { BackupInfo, ChatInfo, CodeRepoStatus, MovePlan, MoveResult } from '../../shared/types';
import { ChatsCheckPicture, ConnectorsPicture, LogoutPicture, PhoneSwitchPicture, SignInPicture, StopAgentPicture, TrayQuitPicture } from './Pictures';
import { useAppData } from '../shared';
import { ChatPickList, MirrorExtras, setAsideTotal, usePicks } from './ChatPicker';

export interface StepProps {
  fromId: string;
  toId: string;
  fromEmail: string;
  toEmail: string;
  done: boolean;
  markDone: (extra?: unknown) => void;
  saved: unknown;
}

function JobLine({ job, error }: { job: { running: boolean; progress: string; ok: boolean | null; error: string | null } | null; error: string | null }) {
  if (error) return <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>;
  if (!job) return null;
  if (job.running) return <Box sx={{ mt: 1.5 }}><Typography variant="body2" sx={{ mb: 0.75 }}>{job.progress}...</Typography><LinearProgress /></Box>;
  if (job.ok === false) return <Alert severity="error" sx={{ mt: 1.5 }}>{job.error}</Alert>;
  return null;
}

export function BackupStep({ done, markDone, toEmail }: StepProps) {
  const code = usePoll<CodeRepoStatus[]>(done ? null : '/api/code');
  const backups = usePoll<BackupInfo[]>(done ? null : '/api/backups');
  const { job, start, error } = useJob((j) => { if (j.ok) markDone(j.result); });
  const unsaved = (code.data ?? []).filter((r) => r.changedFiles || r.untrackedFiles || r.unpushedCommits);
  const recent = (backups.data ?? []).find((b) => b.kind === 'safety' && b.conversationFiles > 0 && b.hasCode && Date.now() - b.createdAt < 3 * 3600_000);
  return (
    <Box>
      <Typography>
        This saves everything first: the whole chat list of every account, all conversations, and any code you have not committed or pushed yet.
        It goes to your backup folder and takes a few minutes. You can undo everything later from it.
      </Typography>
      {!done && recent && !job?.running && (
        <Alert severity="success" sx={{ mt: 1.5 }} action={<Button color="inherit" variant="outlined" onClick={() => markDone(recent)} sx={{ whiteSpace: 'nowrap' }}>Use it</Button>}>
          A full safety backup was made {Math.max(1, Math.round((Date.now() - recent.createdAt) / 60000))} minutes ago ({recent.chats} chats, {recent.conversationFiles} conversation files, your unsaved code). You can use it instead of waiting for a new one.
        </Alert>
      )}
      {!done && (
        <Box sx={{ mt: 1.5 }}>
          {code.data === null ? <Typography variant="body2" color="text.secondary"><CircularProgress size={14} sx={{ mr: 1 }} />Checking your code folders...</Typography>
            : unsaved.length === 0 ? <Alert severity="success">All code folders are committed and pushed.</Alert>
              : (
                <Alert severity="info">
                  {unsaved.length} code folder{unsaved.length > 1 ? 's have' : ' has'} unsaved work. The backup keeps a copy of it, but the safest is to commit and push it before you switch:
                  <List dense disablePadding sx={{ mt: 0.5 }}>
                    {unsaved.slice(0, 8).map((r) => (
                      <ListItem key={r.path} disableGutters sx={{ py: 0 }}>
                        <ListItemText primary={`${r.name} (${r.branch})`} secondary={[r.changedFiles && `${r.changedFiles} changed`, r.untrackedFiles && `${r.untrackedFiles} new files`, r.unpushedCommits && `${r.unpushedCommits} commits not pushed (all branches)`].filter(Boolean).join(', ')} />
                      </ListItem>
                    ))}
                  </List>
                  {unsaved.length > 8 && <Typography variant="body2">and {unsaved.length - 8} more (see Code safety).</Typography>}
                </Alert>
              )}
          <Button variant="contained" sx={{ mt: 2 }} disabled={job?.running} onClick={() => start('/api/backup', { kind: 'safety', withCode: true, note: `Before moving to ${toEmail}` })}>
            {job?.running ? 'Making the backup...' : 'Make safety backup'}
          </Button>
          <JobLine job={job} error={error} />
        </Box>
      )}
    </Box>
  );
}

export function SavedBackupNote({ saved }: { saved: unknown }) {
  const b = saved as BackupInfo | null;
  if (!b?.id) return null;
  return <Typography variant="body2" color="text.secondary">Saved {b.chats} chats and {b.conversationFiles} conversation files ({fmtGb(b.sizeBytes)}){b.hasCode ? ' plus your unsaved code' : ''} in {b.path}.</Typography>;
}

export function PhoneStep({ fromId, done, markDone }: StepProps) {
  const chats = usePoll<ChatInfo[]>(`/api/chats?account=${fromId}`);
  const [ticked, setTicked] = useState(false);
  const hinted = (chats.data ?? []).filter((c) => !c.archived && c.phoneHint);
  return (
    <Box>
      <Typography>
        Turn off <b>Remote Control</b> (the phone link) on every chat that has it on. While Claude is closed nothing can change anyway,
        but this way no phone message lands in a chat halfway through. You can turn it back on in the new account at the end.
      </Typography>
      <PhoneSwitchPicture />
      {hinted.length > 0 && (
        <Alert severity="info" sx={{ mb: 1 }}>
          These open chats show the globe icon, so check them first:
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{hinted.map((c) => <li key={c.sessionId}>{c.title}</li>)}</Box>
          The icon is only a hint: check any other chat you used from the phone too.
        </Alert>
      )}
      {!done && (
        <>
          <FormControlLabel control={<Checkbox checked={ticked} onChange={(e) => setTicked(e.target.checked)} />} label="I turned Remote Control off on all my chats" />
          <Box><Button variant="contained" disabled={!ticked} onClick={() => markDone()}>Next</Button></Box>
        </>
      )}
    </Box>
  );
}

export function StopStep({ done, markDone }: StepProps) {
  const { status } = useAppData();
  const working = status?.workingChats ?? [];
  const clear = working.length === 0 || status?.claudeRunning === false;
  useEffect(() => { if (clear && !done && status) markDone(); }, [clear, done, status, markDone]);
  return (
    <Box>
      <Typography>Let every running agent finish, or stop it. An answer that is still being written when Claude quits is lost; everything before it is kept.</Typography>
      <StopAgentPicture />
      {working.length > 0
        ? (
          <Alert severity="warning">
            Working right now ({working.length}). This list updates by itself:
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{working.map((w) => <li key={w.sessionId}>{w.title}</li>)}</Box>
          </Alert>
        )
        : <Alert severity="success">No agent is working.</Alert>}
    </Box>
  );
}

/** Leftover agent processes after the app quit: they end by themselves, or here. Never blocks a step. */
export function LeftoverAgents() {
  const { status } = useAppData();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const n = status?.leftoverAgents ?? 0;
  if (!status || status.claudeRunning || n === 0) return null;
  return (
    <Alert severity="info" sx={{ mt: 1 }} action={
      <Button color="inherit" variant="outlined" disabled={busy} sx={{ whiteSpace: 'nowrap' }}
        onClick={() => { setBusy(true); api('/api/agents/stop', { body: {} }).catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); }}>
        End them
      </Button>}>
      {n} background agent process{n > 1 ? 'es are' : ' is'} still running from before Claude quit. They usually end by themselves within a minute; they do not stop you going on.
      {err && <Box sx={{ color: 'error.main' }}>{err}</Box>}
    </Alert>
  );
}

export function QuitStep({ done, markDone }: StepProps) {
  const { status } = useAppData();
  const closed = status?.claudeRunning === false;
  useEffect(() => { if (closed && !done) markDone(); }, [closed, done, markDone]);
  return (
    <Box>
      <Typography>Quit Claude completely, from the tray icon next to the clock. This page stays open: it runs outside Claude.</Typography>
      <TrayQuitPicture />
      {closed ? <Alert severity="success">Claude is closed.</Alert>
        : <Alert severity="warning" icon={<CircularProgress size={18} />}>Waiting for the Claude app to close ({status?.claudeProcessCount ?? '?'} Claude windows and helpers still open)...</Alert>}
      <LeftoverAgents />
    </Box>
  );
}

export function SignInStep({ toId, fromEmail, toEmail, done, markDone }: StepProps) {
  const { status } = useAppData();
  const there = status?.currentAccountId === toId && status?.claudeRunning === false;
  useEffect(() => { if (there && !done) markDone(); }, [there, done, markDone]);
  const signedInNotQuit = status?.currentAccountId === toId && status?.claudeRunning;
  return (
    <Box>
      <Typography component="div">
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>Open Claude.</li>
          <li>Bottom left, click your name, then <b>Log out</b> (you are signed in as <b>{fromEmail}</b>).</li>
          <li>Sign in as <b>{toEmail}</b>.</li>
          <li>Open the <b>Code</b> tab and wait until the sidebar shows. It shows the <i>other</i> account's chats for now; that is expected. Do not open any chat.</li>
          <li>Quit Claude again from the tray (like the step before).</li>
        </ol>
      </Typography>
      <LogoutPicture email={fromEmail} />
      <SignInPicture email={toEmail} />
      <LeftoverAgents />
      {there ? <Alert severity="success">Signed in as {toEmail}, and Claude is closed.</Alert>
        : signedInNotQuit ? <Alert severity="info">Signed in as {toEmail}. Now quit Claude from the tray.</Alert>
          : <Alert severity="warning" icon={<CircularProgress size={18} />}>Waiting for Claude to show {toEmail} as signed in, then to be closed...</Alert>}
    </Box>
  );
}

export function CopyStep({ fromId, toId, fromEmail, toEmail, done, markDone, saved }: StepProps) {
  const { status } = useAppData();
  const plan = usePoll<MovePlan>(done ? null : `/api/move/plan?from=${fromId}&to=${toId}`, 5000);
  const { job, start, error } = useJob((j) => { if (j.ok) markDone(j.result); });
  const [replace, setReplace] = useState(true);
  const picks = usePicks(plan.data);
  const result = saved as MoveResult | null;
  const aside = setAsideTotal(picks, replace);
  if (done && result) return <MoveResultText result={result} toName={toEmail} />;
  return (
    <Box>
      <Typography>
        Tick the chats that go to <b>{toEmail}</b>, untick the ones you do not need there. Names are shown exactly as in Claude, icon included.
        Nothing is deleted anywhere, and a copy of both chat lists is saved right before, so it can be undone from Backups.
      </Typography>
      {plan.error && <Alert severity="error" sx={{ mt: 1.5 }}>{plan.error}</Alert>}
      {plan.data && (
        <>
          <Stack direction="row" spacing={1} sx={{ my: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
            <Chip color="primary" label={`${plan.data.counts.copy} new to this account`} />
            <Chip color="primary" variant="outlined" label={`${plan.data.counts.update} newer than its copy here`} />
            <Chip label={`${plan.data.counts.same} already the same`} />
            {plan.data.counts['target-newer'] > 0 && <Chip label={`${plan.data.counts['target-newer']} newer here, kept`} />}
            {plan.data.counts['deleted-in-target'] > 0 && <Chip label={`${plan.data.counts['deleted-in-target']} deleted here, not brought back`} />}
          </Stack>
          <ChatPickList plan={plan.data} picks={picks} replace={replace} toName={toEmail} />
          <Box sx={{ mt: 1.5, p: 1.5, border: 1, borderColor: replace && aside > 0 ? 'warning.main' : 'divider', borderRadius: 2 }}>
            <FormControlLabel control={<Checkbox checked={replace} onChange={(e) => setReplace(e.target.checked)} />}
              label={<span><b>{toEmail} keeps only the chats I ticked.</b> {aside > 0
                ? `${aside} chat${aside > 1 ? 's' : ''} will be set aside from ${toEmail}.`
                : `Nothing to set aside from ${toEmail}.`}</span>} />
            <Typography variant="body2" color="text.secondary" sx={{ ml: 4 }}>
              Afterwards {toEmail} shows exactly the chats you ticked: new ones copied, changed ones updated (the newer one wins).
              Its other chats (the ones you unticked, and the ones only {toEmail} has) are set aside.
              Set aside means moved into your backup folder (removed\), not deleted: Restore chat list on the copy saved right before puts them back.
              Their conversations stay on the laptop. Untick this to only add and update, and leave everything else in {toEmail} as it is.
            </Typography>
            {replace && <Box sx={{ ml: 4 }}><MirrorExtras plan={plan.data} picks={picks} toName={toEmail} /></Box>}
          </Box>
          <Box sx={{ mt: 1.5 }}>
            {serverTooOld(plan.data) && <Alert severity="error" sx={{ mb: 1.5 }}>{TOO_OLD_TEXT}</Alert>}
            <Button variant="contained" color={replace && aside > 0 ? 'warning' : 'primary'} disabled={job?.running || status?.claudeRunning !== false || serverTooOld(plan.data)}
              onClick={() => start('/api/move', { from: fromId, to: toId, replace, skip: picks.skip, aside: picks.asideIds })}>
              {status?.claudeRunning ? 'Quit Claude first' : aside > 0 ? `Copy ${picks.copyCount} chats and set aside ${aside}` : `Copy ${picks.copyCount} chats`}
            </Button>
          </Box>
        </>
      )}
      <JobLine job={job} error={error} />
    </Box>
  );
}

/**
 * The running server predates these screens (it was not restarted after an update). It would ignore the
 * ticks and copy everything, so the button stays off until the app is reopened.
 */
export function serverTooOld(plan: MovePlan): boolean {
  return plan.extras === undefined || plan.recentInTarget === undefined || plan.canPick !== true;
}

export const TOO_OLD_TEXT = 'This copy of the app is older than its screens (it was updated while running). Close it and open it again, then come back here.';

/** What a move did, in plain words. Shared by the guide and the Chats page. */
export function MoveResultText({ result, toName }: { result: MoveResult; toName: string }) {
  return (
    <Alert severity={result.problems.length ? 'warning' : 'success'} sx={{ mt: 1.5 }}>
      Copied {result.written} chats and checked {result.verified}. {toName} now has {result.openInTarget} open and {result.archivedInTarget} archived chats.
      {result.removed > 0 && ` ${result.removed} chats were set aside from ${toName} into ${result.removedTo} (not deleted).`}
      {(result.skipped ?? 0) > 0 && ` ${result.skipped} chats you unticked were not copied.`}
      {result.keptRecent > 0 && ` ${result.keptRecent} chats used in ${toName} since its last move were kept.`}
      {(result.keptChosen ?? 0) > 0 && ` ${result.keptChosen} of ${toName}'s own chats were kept, as you chose.`}
      {' '}To undo: Backups, Restore chat list on the newest safety copy ("before copy from ...").
      {result.problems.length > 0 && <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{result.problems.map((p) => <li key={p}>{p}</li>)}</Box>}
    </Alert>
  );
}

export function CheckStep({ done, markDone, saved }: StepProps) {
  const r = saved as MoveResult | null;
  const [ticked, setTicked] = useState(false);
  return (
    <Box>
      <Typography>Open Claude. Your chats are in the sidebar as before, the archived ones under Archived. Open one and scroll up: the whole conversation is there.</Typography>
      <ChatsCheckPicture open={r?.openInTarget ?? 0} archived={r?.archivedInTarget ?? 0} />
      {!done && (
        <>
          <FormControlLabel control={<Checkbox checked={ticked} onChange={(e) => setTicked(e.target.checked)} />} label="I see my chats" />
          <Box><Button variant="contained" disabled={!ticked} onClick={() => markDone()}>Next</Button></Box>
          <Alert severity="info" sx={{ mt: 1.5 }}>
            Something missing? Quit Claude and open <b>Backups</b> here: <b>Restore chat list</b> on the safety backup from step 1 puts everything back as it was.
          </Alert>
        </>
      )}
    </Box>
  );
}

export function FinishStep({ done, markDone }: StepProps) {
  const [ticked, setTicked] = useState(false);
  return (
    <Box>
      <Typography component="div">
        Two things belong to an account, so they need doing once here:
        <ol style={{ marginTop: 4, paddingLeft: 20 }}>
          <li><b>Connectors:</b> Claude, Settings, Connectors: connect the ones you use.</li>
          <li><b>Remote Control:</b> turn it back on in the chats you want on your phone.</li>
        </ol>
      </Typography>
      <ConnectorsPicture />
      {done ? <Alert icon={<CheckCircleIcon />} severity="success">All done. To come back later, open this guide again and pick the other direction.</Alert>
        : (
          <>
            <FormControlLabel control={<Checkbox checked={ticked} onChange={(e) => setTicked(e.target.checked)} />} label="Connectors added and phone turned on where I want it" />
            <Box><Button variant="contained" disabled={!ticked} onClick={() => markDone()}>Finish</Button></Box>
          </>
        )}
    </Box>
  );
}

export async function saveEmail(accountId: string, email: string): Promise<void> {
  await api('/api/account/email', { body: { accountId, email } });
}
