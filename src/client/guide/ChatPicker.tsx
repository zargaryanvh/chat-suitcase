// Choosing chat by chat: which chats go to the other account, and (when it is made to match) which of its
// own chats are set aside. Names are shown exactly as in Claude, icon in front included, so the owner
// knows each chat at a glance.
import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Stack, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { fmtDate } from '../api';
import type { MoveAction, MovePlan, MovePlanExtra, MovePlanItem } from '../../shared/types';

/** A chat deleted in the target is never brought back, so it has no box. */
const tickable = (i: MovePlanItem) => i.action !== 'deleted-in-target';
const writes = (a: MoveAction) => a === 'copy' || a === 'update';
/** The target already has its own copy of the chat. */
const inTarget = (a: MoveAction) => a === 'update' || a === 'same' || a === 'target-newer';

export interface Picks {
  ticked: (id: string) => boolean;
  setTicked: (ids: string[], on: boolean) => void;
  aside: (x: MovePlanExtra) => boolean;
  setAside: (ids: string[], on: boolean) => void;
  /** Source chats unticked: sent as skip. */
  skip: string[];
  /** Chats only the target has, ticked to be set aside: sent as aside. */
  asideIds: string[];
  /** Chats that will be written (copied or updated). */
  copyCount: number;
  /** Unticked chats the target has a copy of: a mirror sets those aside too. */
  untickedHere: number;
  tickedCount: number;
  /** Ticked chats the target already has as they are (or newer): nothing to write. */
  sameCount: number;
  tickableCount: number;
  /** Chats only the target has that stay: used there since its last move, or unticked by the owner. */
  keptRecent: number;
  keptOwn: number;
}

/**
 * Everything starts ticked, except the target's chats used since its last move (new work there).
 * The ticks start over when the pair of accounts (resetKey) changes.
 */
export function usePicks(plan: MovePlan | null, resetKey = ''): Picks {
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const [asideMap, setAsideMap] = useState<Map<string, boolean>>(() => new Map());
  useEffect(() => { setOff(new Set()); setAsideMap(new Map()); }, [resetKey]);
  return useMemo(() => {
    const items = plan?.items ?? [];
    const extras = plan?.extras ?? [];
    const ticked = (id: string) => !off.has(id);
    const aside = (x: MovePlanExtra) => asideMap.get(x.sessionId) ?? !x.recent;
    const can = items.filter(tickable);
    const kept = extras.filter((x) => !aside(x));
    return {
      ticked,
      aside,
      setTicked: (ids, on) => setOff((prev) => { const n = new Set(prev); for (const id of ids) { if (on) n.delete(id); else n.add(id); } return n; }),
      setAside: (ids, on) => setAsideMap((prev) => { const n = new Map(prev); for (const id of ids) n.set(id, on); return n; }),
      skip: can.filter((i) => !ticked(i.sessionId)).map((i) => i.sessionId),
      asideIds: extras.filter(aside).map((x) => x.sessionId),
      copyCount: items.filter((i) => writes(i.action) && ticked(i.sessionId)).length,
      untickedHere: can.filter((i) => !ticked(i.sessionId) && inTarget(i.action)).length,
      tickedCount: can.filter((i) => ticked(i.sessionId)).length,
      sameCount: items.filter((i) => (i.action === 'same' || i.action === 'target-newer') && ticked(i.sessionId)).length,
      tickableCount: can.length,
      keptRecent: kept.filter((x) => x.recent).length,
      keptOwn: kept.filter((x) => !x.recent).length,
    };
  }, [plan, off, asideMap]);
}

/** How many chats leave the target with these ticks (only when it is made to match). */
export function setAsideTotal(picks: Picks, replace: boolean): number {
  return replace ? picks.asideIds.length + picks.untickedHere : 0;
}

type Show = 'all' | 'open' | 'archived' | 'changes';
const SHOW: Record<Show, (i: MovePlanItem) => boolean> = {
  all: () => true,
  open: (i) => !i.archived,
  archived: (i) => i.archived,
  changes: (i) => writes(i.action),
};

const TICKED_TEXT: Record<MoveAction, string> = {
  copy: 'Copied',
  update: 'Updated',
  same: 'Already the same',
  'target-newer': 'Kept (newer there)',
  'deleted-in-target': 'Skipped (deleted there)',
};

function whatHappens(i: MovePlanItem, on: boolean, replace: boolean): string {
  if (on || !tickable(i)) return TICKED_TEXT[i.action];
  if (!inTarget(i.action)) return 'Not copied';
  return replace ? 'Set aside there' : 'Left as it is there';
}

const nameCell = { maxWidth: 360, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;

/** Every chat of the account you copy from, each with a box: ticked goes, unticked does not. */
export function ChatPickList({ plan, picks, replace, toName }: { plan: MovePlan; picks: Picks; replace: boolean; toName: string }) {
  const [show, setShow] = useState<Show>('all');
  const rows = useMemo(
    () => plan.items.filter(SHOW[show]).sort((a, b) => Number(a.archived) - Number(b.archived) || a.project.localeCompare(b.project) || a.title.localeCompare(b.title)),
    [plan.items, show],
  );
  const shownIds = rows.filter(tickable).map((i) => i.sessionId);
  const shownOn = shownIds.filter((id) => picks.ticked(id)).length;
  const openIds = plan.items.filter((i) => tickable(i) && !i.archived).map((i) => i.sessionId);
  const archivedIds = plan.items.filter((i) => tickable(i) && i.archived).map((i) => i.sessionId);
  const onlyOpen = openIds.every((id) => picks.ticked(id)) && archivedIds.every((id) => !picks.ticked(id));
  return (
    <Box>
      {archivedIds.length > 0 && (
        <Alert severity="info" sx={{ mb: 1.5 }}
          action={<Button size="small" variant="outlined" color="inherit" disabled={onlyOpen} sx={{ whiteSpace: 'nowrap' }}
            onClick={() => { picks.setTicked(openIds, true); picks.setTicked(archivedIds, false); }}>Only open chats</Button>}>
          <b>{archivedIds.length} of these chats are archived.</b> Claude hides them and does not use them, so you can leave them out:
          {' '}{toName} then shows only your {openIds.length} open chats. Moving them costs nothing (a few seconds) and keeps them in its Archived list.
          Chats you leave out stay in this account and in your backups.
        </Alert>
      )}
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1, flexWrap: 'wrap', rowGap: 1 }}>
        <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v: Show | null) => v && setShow(v)}>
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="open">Open</ToggleButton>
          <ToggleButton value="archived">Archived</ToggleButton>
          <ToggleButton value="changes">Only changes</ToggleButton>
        </ToggleButtonGroup>
        <Button size="small" variant="outlined" disabled={shownOn === shownIds.length} onClick={() => picks.setTicked(shownIds, true)}>Tick all shown</Button>
        <Button size="small" variant="outlined" disabled={shownOn === 0} onClick={() => picks.setTicked(shownIds, false)}>Untick all shown</Button>
        <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>{picks.tickedCount} of {picks.tickableCount} ticked</Typography>
      </Stack>
      <Box sx={{ maxHeight: 380, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 2 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox size="small" disabled={!shownIds.length} checked={shownIds.length > 0 && shownOn === shownIds.length}
                  indeterminate={shownOn > 0 && shownOn < shownIds.length}
                  onChange={(e) => picks.setTicked(shownIds, e.target.checked)} inputProps={{ 'aria-label': 'Tick all shown' }} />
              </TableCell>
              <TableCell>Chat</TableCell><TableCell>Project</TableCell><TableCell>State</TableCell><TableCell title={`What happens in ${toName}`}>What happens</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((i) => {
              const on = picks.ticked(i.sessionId);
              const can = tickable(i);
              return (
                <TableRow key={i.sessionId} hover={can} onClick={can ? () => picks.setTicked([i.sessionId], !on) : undefined} sx={{ cursor: can ? 'pointer' : 'default', opacity: can && !on ? 0.6 : 1 }}>
                  <TableCell padding="checkbox">{can && <Checkbox size="small" checked={on} tabIndex={-1} inputProps={{ 'aria-label': i.title }} />}</TableCell>
                  <TableCell sx={nameCell} title={i.title}>{i.title}</TableCell>
                  <TableCell>{i.project}</TableCell>
                  <TableCell>{i.archived ? 'Archived' : 'Open'}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{whatHappens(i, on, replace)}</TableCell>
                </TableRow>
              );
            })}
            {rows.length === 0 && <TableRow><TableCell colSpan={5}><Typography variant="body2" color="text.secondary">No chats here.</Typography></TableCell></TableRow>}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}

/**
 * The chats only the target has, when it is made to match: ticked ones are set aside (into the backup
 * folder, not deleted). The ones used there since its last move (new work) start unticked.
 */
export function MirrorExtras({ plan, picks, toName }: { plan: MovePlan; picks: Picks; toName: string }) {
  const [open, setOpen] = useState(false);
  if (!plan.extras?.length) return null; // an older server sends no list
  const recentIds = plan.extras.filter((x) => x.recent).map((x) => x.sessionId);
  const allIds = plan.extras.map((x) => x.sessionId);
  const recentAside = plan.extras.filter((x) => x.recent && picks.aside(x)).length;
  const onCount = picks.asideIds.length;
  return (
    <Box sx={{ mt: 0.5 }}>
      {recentIds.length > 0 && (
        <Alert severity="info" sx={{ my: 1 }}>
          {recentIds.length} chat{recentIds.length > 1 ? 's were' : ' was'} started or used in {toName} after its last move ({fmtDate(plan.syncedAt)}),
          so {recentIds.length > 1 ? 'they are' : 'it is'} kept unless you tick {recentIds.length > 1 ? 'them' : 'it'}: that work is not in the other account yet.
          <FormControlLabel sx={{ display: 'flex', mt: 0.5 }}
            control={<Checkbox size="small" checked={recentAside === recentIds.length} indeterminate={recentAside > 0 && recentAside < recentIds.length} onChange={(e) => picks.setAside(recentIds, e.target.checked)} />}
            label={`Set ${recentIds.length > 1 ? 'those' : 'it'} aside too`} />
        </Alert>
      )}
      <Button size="small" variant="text" onClick={() => setOpen(!open)} sx={{ px: 0, minWidth: 0 }}>
        {open ? 'Hide the list' : `Show the ${plan.extras.length} chats only ${toName} has (${onCount} ticked to set aside)`}
      </Button>
      {open && (
        <>
          <Stack direction="row" spacing={1} sx={{ my: 0.5 }}>
            <Button size="small" variant="outlined" disabled={onCount === allIds.length} onClick={() => picks.setAside(allIds, true)}>Tick all</Button>
            <Button size="small" variant="outlined" disabled={onCount === 0} onClick={() => picks.setAside(allIds, false)}>Untick all</Button>
          </Stack>
          <Box sx={{ maxHeight: 260, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 2, mt: 0.5 }}>
            <Table size="small" stickyHeader>
              <TableHead><TableRow><TableCell padding="checkbox" /><TableCell>Chat</TableCell><TableCell>Project</TableCell><TableCell>State</TableCell><TableCell>Last used</TableCell><TableCell>What happens</TableCell></TableRow></TableHead>
              <TableBody>
                {plan.extras.map((x) => {
                  const on = picks.aside(x);
                  return (
                    <TableRow key={x.sessionId} hover onClick={() => picks.setAside([x.sessionId], !on)} sx={{ cursor: 'pointer' }}>
                      <TableCell padding="checkbox"><Checkbox size="small" checked={on} tabIndex={-1} inputProps={{ 'aria-label': x.title }} /></TableCell>
                      <TableCell sx={{ ...nameCell, maxWidth: 300 }} title={x.title}>{x.title}</TableCell>
                      <TableCell>{x.project}</TableCell>
                      <TableCell>{x.archived ? 'Archived' : 'Open'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(x.lastActivityAt)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{on ? 'Set aside' : x.recent ? 'Kept (used since the last move)' : 'Kept'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        </>
      )}
    </Box>
  );
}
