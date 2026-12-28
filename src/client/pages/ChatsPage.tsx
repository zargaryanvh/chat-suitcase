// Every chat of one account, grouped by project, child chats under the chat that started them.
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Box, Button, Chip, LinearProgress, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import SubdirectoryArrowRightIcon from '@mui/icons-material/SubdirectoryArrowRight';
import { usePoll, useJob, fmtDate } from '../api';
import { Card, ConfirmDialog, Info, Metric, PageHeader, accountLabel, useAppData } from '../shared';
import { MoveResultText, TOO_OLD_TEXT, serverTooOld } from '../guide/Steps';
import { ChatPickList, MirrorExtras, setAsideTotal, usePicks } from '../guide/ChatPicker';
import type { ChatInfo, MovePlan, MoveResult } from '../../shared/types';

type Filter = 'all' | 'open' | 'archived' | 'working';
const PASS: Record<Filter, (c: ChatInfo) => boolean> = { all: () => true, open: (c) => !c.archived, archived: (c) => c.archived, working: (c) => c.working };

export function ChatsPage() {
  const { accounts } = useAppData();
  const [acct, setAcct] = useState('');
  const chosen = acct || accounts.find((a) => a.isCurrent)?.accountId || accounts[0]?.accountId || '';
  const { data, reload } = usePoll<ChatInfo[]>(chosen ? `/api/chats?account=${chosen}` : null, 5000);
  const [filter, setFilter] = useState<Filter>('all');
  const chats = useMemo(() => data ?? [], [data]);

  const tree = useMemo(() => {
    const vis = chats.filter(PASS[filter]);
    const ids = new Set(vis.map((c) => c.sessionId));
    const kids = new Map<string, ChatInfo[]>();
    for (const c of vis) if (c.parentId && ids.has(c.parentId)) kids.set(c.parentId, [...(kids.get(c.parentId) ?? []), c]);
    const roots = vis.filter((c) => !(c.parentId && ids.has(c.parentId)));
    const groups = new Map<string, ChatInfo[]>();
    for (const r of roots) groups.set(r.project, [...(groups.get(r.project) ?? []), r]);
    const count = (p: string) => vis.filter((c) => c.project === p).length;
    return { kids, groups: [...groups.entries()].sort((a, b) => count(b[0]) - count(a[0])), count };
  }, [chats, filter]);

  const rows: ReactNode[] = [];
  const walk = (c: ChatInfo, depth: number) => {
    rows.push(
      <Stack key={c.sessionId} direction="row" alignItems="center" spacing={1} sx={{ py: 0.9, pl: depth * 2.5, borderBottom: 1, borderColor: 'divider' }}>
        {depth > 0 && <SubdirectoryArrowRightIcon sx={{ fontSize: 16, color: 'text.disabled' }} />}
        <Tooltip title={c.title}><Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 14, color: c.archived ? 'text.secondary' : 'text.primary' }}>{c.title}</Typography></Tooltip>
        <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{fmtDate(c.lastActivityAt)}</Typography>
        {c.working && <Chip size="small" color="warning" label="Working" />}
        {c.archived && <Chip size="small" label="Archived" />}
      </Stack>,
    );
    for (const k of tree.kids.get(c.sessionId) ?? []) walk(k, depth + 1);
  };

  const current = accounts.find((a) => a.accountId === chosen);
  return (
    <Box>
      <PageHeader title="Chats" subtitle="Every Code-tab chat this tool can see for an account. Use it to check nothing is missing before and after a move." />
      <TextField select label="Account" value={chosen} onChange={(e) => setAcct(e.target.value)} sx={{ minWidth: 360, mb: 2 }}>
        {accounts.map((a) => <MenuItem key={a.accountId} value={a.accountId}>{accountLabel(a)}{a.isCurrent ? ' (signed in now)' : ''}</MenuItem>)}
      </TextField>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1.5, mb: 2 }}>
        <Metric label="All chats" value={chats.length} />
        <Metric label="Open" value={chats.filter((c) => !c.archived).length} />
        <Metric label="Archived" value={chats.filter((c) => c.archived).length} />
        <Metric label="Working now" value={chats.filter((c) => c.working).length} color="warning.main" />
      </Box>
      {chosen && <MatchCard targetId={chosen} onDone={reload} />}
      <Card>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v: Filter | null) => v && setFilter(v)}>
            <ToggleButton value="all">All</ToggleButton>
            <ToggleButton value="open">Open</ToggleButton>
            <ToggleButton value="archived">Archived</ToggleButton>
            <ToggleButton value="working">Working now</ToggleButton>
          </ToggleButtonGroup>
          <Info text="Names are shown exactly as in Claude, with the icon in front. The globe icon is the one some setups use for Remote Control (the phone link); the app does not save the real switch in a file, so treat it as a hint." />
          <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>{current ? `${current.chats} chats in ${accountLabel(current)}` : ''}</Typography>
        </Stack>
        {tree.groups.map(([project, roots]) => {
          const before = rows.length;
          roots.forEach((r) => walk(r, 0));
          const part = rows.splice(before);
          return (
            <Box key={project} sx={{ mt: 2 }}>
              <Stack direction="row" alignItems="center" spacing={1}><FolderOutlinedIcon fontSize="small" color="action" /><Typography sx={{ fontWeight: 700 }}>{project}</Typography><Typography color="text.secondary">{tree.count(project)}</Typography></Stack>
              {part}
            </Box>
          );
        })}
        {chats.length > 0 && tree.groups.length === 0 && <Typography color="text.secondary" sx={{ mt: 2 }}>No chats match.</Typography>}
      </Card>
    </Box>
  );
}

/**
 * "Make this account match another": the same mirror as the guide's copy step, on its own, for when the
 * guide was done without it (or to tidy up later). Needs only Claude closed; a chats-only snapshot is
 * taken first (seconds, not a full backup) and Restore chat list on it is the undo.
 */
function MatchCard({ targetId, onDone }: { targetId: string; onDone: () => void }) {
  const { accounts, status } = useAppData();
  const others = accounts.filter((a) => a.accountId !== targetId && a.orgId);
  const target = accounts.find((a) => a.accountId === targetId);
  const [pick, setPick] = useState('');
  const sourceId = others.some((a) => a.accountId === pick) ? pick : others[0]?.accountId ?? '';
  const source = accounts.find((a) => a.accountId === sourceId);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<MoveResult | null>(null);
  const [choose, setChoose] = useState(false);
  const plan = usePoll<MovePlan>(sourceId && target?.orgId ? `/api/move/plan?from=${sourceId}&to=${targetId}` : null, 5000);
  const { job, start, error } = useJob((j) => { if (j.ok) { setResult(j.result as MoveResult); onDone(); plan.reload(); } });
  // Until the preview for this pair arrives, the last one (another pair) is not used: its ticks would not fit.
  const d = plan.data && plan.data.fromAccountId === sourceId && plan.data.toAccountId === targetId ? plan.data : null;
  const picks = usePicks(d, `${sourceId}>${targetId}`);
  if (!target?.orgId || !source) return null;
  const toName = accountLabel(target);
  const fromName = accountLabel(source);
  const aside = setAsideTotal(picks, true);
  const kept = picks.keptRecent;
  const nothing = d && aside === 0 && picks.copyCount === 0;
  const closed = status?.claudeRunning === false;
  return (
    <Card sx={{ mb: 2 }}>
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Typography sx={{ fontWeight: 700 }}>Make this account match another</Typography>
        <TextField select size="small" label="Match" value={sourceId} onChange={(e) => { setPick(e.target.value); setResult(null); }} sx={{ minWidth: 300 }}>
          {others.map((a) => <MenuItem key={a.accountId} value={a.accountId}>{accountLabel(a)} ({a.chats} chats)</MenuItem>)}
        </TextField>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {toName} ends up with exactly the chats {fromName} has (or only the ones you tick): missing ones copied, changed ones updated (the newer one wins),
        and the rest set aside. This only changes the chat list on this laptop. Other devices, claude.ai and the conversations
        themselves are not touched. Set aside means moved into your backup folder (removed\), not deleted, and a copy of the chat list is saved
        first: Restore chat list on it (Backups page) undoes this.
      </Typography>
      {plan.error && <Alert severity="error" sx={{ mt: 1.5 }}>{plan.error}</Alert>}
      {d && (
        <>
          <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
            <Chip color={aside ? 'warning' : 'default'} label={`${aside} set aside from ${toName}`} />
            {kept > 0 && <Chip color="success" variant="outlined" label={`${kept} kept (used since the last move)`} />}
            <Chip color="primary" variant="outlined" label={`${picks.copyCount} copied or updated`} />
            {picks.tickedCount < picks.tickableCount && <Chip color="primary" label={`${picks.tickableCount - picks.tickedCount} unticked`} />}
            <Chip label={`${picks.sameCount} already the same or newer here`} />
            {d.counts['deleted-in-target'] > 0 && <Chip label={`${d.counts['deleted-in-target']} deleted here, stay deleted`} />}
          </Stack>
          <Button size="small" variant="text" onClick={() => setChoose(!choose)} sx={{ px: 0, minWidth: 0, mt: 1 }}>
            {choose ? 'Hide the chats' : `Choose which chats of ${fromName} to keep (${picks.tickedCount} of ${picks.tickableCount} ticked)`}
          </Button>
          {choose && <Box sx={{ mt: 0.5 }}><ChatPickList plan={d} picks={picks} replace toName={toName} /></Box>}
          <MirrorExtras plan={d} picks={picks} toName={toName} />
          {result && !job?.running && <MoveResultText result={result} toName={toName} />}
          {serverTooOld(d) && <Alert severity="error" sx={{ mt: 1.5 }}>{TOO_OLD_TEXT}</Alert>}
          <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mt: 1.5 }}>
            <Button variant="contained" color="warning" disabled={!closed || job?.running || Boolean(nothing) || serverTooOld(d)} onClick={() => setConfirm(true)}>
              {nothing ? 'Already the same' : `Make ${toName} match`}
            </Button>
            {!closed && !nothing && <Typography variant="body2" color="text.secondary">Quit Claude first (tray icon next to the clock, Quit). This app keeps running.</Typography>}
          </Stack>
        </>
      )}
      {job?.running && <Box sx={{ mt: 1.5 }}><Typography variant="body2" sx={{ mb: 0.75 }}>{job.progress}...</Typography><LinearProgress /></Box>}
      {job?.ok === false && <Alert severity="error" sx={{ mt: 1.5 }}>{job.error}</Alert>}
      {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
      <ConfirmDialog open={confirm} title={`Make ${toName} match?`} confirmText="Make it match" danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => { setConfirm(false); setResult(null); void start('/api/move', { from: sourceId, to: targetId, replace: true, skip: picks.skip, aside: picks.asideIds }); }}
        body={d ? (
          <Typography variant="body2">
            {aside} chats leave {toName}'s list on this laptop (moved to your backup folder, not deleted){picks.copyCount ? ` and ${picks.copyCount} are copied or updated` : ''}.
            Afterwards it has the {picks.tickedCount} chats you ticked from {fromName}{kept + picks.keptOwn ? `, plus ${kept + picks.keptOwn} of its own you kept` : ''}. Other devices and the conversations are not touched.
            Restore chat list on the copy saved first undoes it.
          </Typography>
        ) : ''} />
    </Card>
  );
}
