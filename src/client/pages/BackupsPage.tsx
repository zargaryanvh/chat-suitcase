// Backups: the daily schedule, back up now, and every backup with restore and open-folder.
import { useState } from 'react';
import { Alert, Box, Button, Chip, IconButton, LinearProgress, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { api, fmtDate, fmtGb, useJob, usePoll } from '../api';
import { Card, ConfirmDialog, Info, PageHeader, useAppData } from '../shared';
import type { BackupInfo, ScheduleStatus } from '../../shared/types';

type Pending = { kind: 'chats' | 'conversations' | 'delete'; b: BackupInfo } | null;

export function BackupsPage() {
  const { listing, status } = useAppData();
  const backups = usePoll<BackupInfo[]>('/api/backups', 10000);
  const schedule = usePoll<ScheduleStatus>('/api/schedule');
  const { job, start, error } = useJob(() => backups.reload());
  const [pending, setPending] = useState<Pending>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = listing?.profile;

  const toggleSchedule = async (on: boolean) => {
    setBusy(true); setMsg(null);
    try { await api('/api/schedule', { body: { on } }); schedule.reload(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!pending) return;
    const { kind, b } = pending;
    setPending(null);
    if (kind === 'delete') { await api('/api/backup/delete', { body: { id: b.id } }).catch((e: Error) => setMsg(e.message)); backups.reload(); return; }
    start(kind === 'chats' ? '/api/restore/chats' : '/api/restore/conversations', { id: b.id });
  };

  return (
    <Box>
      <PageHeader title="Backups" subtitle={`Everything is saved in ${p?.backupDir ?? '-'}. Daily backups keep the last ${p?.keepDaily ?? 3}; safety backups (made before a move or restore) stay until you delete them.`}
        action={<Button variant="contained" sx={{ whiteSpace: 'nowrap', flexShrink: 0 }} disabled={job?.running} onClick={() => start('/api/backup', { kind: 'daily', note: 'Backup made by hand' })}>Back up now</Button>} />

      <Card sx={{ mb: 2 }}>
        <Stack direction="row" alignItems="center" spacing={2}>
          <Box sx={{ flex: 1 }}>
            <Typography sx={{ fontWeight: 700 }}>Daily backup at {p?.backupTime ?? '03:00'}
              <Info text="A Windows scheduled task. It runs even when this app is closed. If the laptop is off at that time, it runs as soon as it is back on." /></Typography>
            <Typography variant="body2" color="text.secondary">
              {!schedule.data ? 'Checking...' : schedule.data.installed
                ? `On. Next run ${schedule.data.nextRun ?? '-'}. Last run ${schedule.data.lastRun ?? 'not yet'}${schedule.data.lastResult && schedule.data.lastRun ? (schedule.data.lastResult === '0' ? ', finished fine' : `, ended with code ${schedule.data.lastResult} (see Logs)`) : ''}.`
                : 'Off. Turn it on so a backup is made every day.'}
            </Typography>
          </Box>
          <Typography variant="body2" color="text.secondary">Free on backup drive: {status?.backupDirFreeGb ?? '-'} GB</Typography>
          <Switch checked={Boolean(schedule.data?.installed)} disabled={busy || schedule.data === null} onChange={(e) => toggleSchedule(e.target.checked)} />
        </Stack>
      </Card>

      {msg && <Alert severity="error" sx={{ mb: 2 }}>{msg}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {job?.running && <Card sx={{ mb: 2 }}><Typography variant="body2" sx={{ mb: 1 }}>{job.kind}: {job.progress}...</Typography><LinearProgress /></Card>}
      {job && !job.running && job.ok && <Alert severity="success" sx={{ mb: 2 }}>{job.kind} finished.</Alert>}
      {job && !job.running && job.ok === false && <Alert severity="error" sx={{ mb: 2 }}>{job.kind} stopped: {job.error}</Alert>}

      <Card sx={{ p: 0, overflowX: 'auto' }}>
        <Table size="small" sx={{ minWidth: 980 }}>
          <TableHead>
            <TableRow><TableCell>When</TableCell><TableCell>Kind</TableCell><TableCell>What is in it</TableCell><TableCell>Size</TableCell><TableCell>Note</TableCell><TableCell align="right">Actions</TableCell></TableRow>
          </TableHead>
          <TableBody>
            {(backups.data ?? []).map((b) => (
              <TableRow key={b.path} hover>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(b.createdAt)}</TableCell>
                <TableCell><Chip size="small" color={b.kind === 'safety' ? 'primary' : 'default'} label={b.kind === 'safety' ? 'Safety' : 'Daily'} /></TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{b.chats} chats{b.conversationFiles ? `, ${b.conversationFiles} conversation files` : ' (chat list only)'}{b.hasCode ? ', unsaved code' : ''}{b.skippedFiles ? `, ${b.skippedFiles} busy files skipped` : ''}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtGb(b.sizeBytes)}</TableCell>
                <TableCell sx={{ maxWidth: 220, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={b.note}>{b.note}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  <Button size="small" onClick={() => setPending({ kind: 'chats', b })} disabled={job?.running}>Restore chat list</Button>
                  {b.conversationFiles > 0 && <Button size="small" onClick={() => setPending({ kind: 'conversations', b })} disabled={job?.running}>Restore conversations</Button>}
                  <Tooltip title="Open folder"><IconButton size="small" onClick={() => api('/api/open-folder', { body: { path: b.path } })}><FolderOpenOutlinedIcon fontSize="small" /></IconButton></Tooltip>
                  <Tooltip title="Delete this backup"><IconButton size="small" onClick={() => setPending({ kind: 'delete', b })}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
                </TableCell>
              </TableRow>
            ))}
            {backups.data?.length === 0 && <TableRow><TableCell colSpan={6}><Typography color="text.secondary" sx={{ py: 2 }}>No backups yet. Press Back up now.</Typography></TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>

      <ConfirmDialog
        open={pending !== null}
        danger={pending?.kind === 'delete'}
        title={pending?.kind === 'delete' ? 'Delete backup' : pending?.kind === 'chats' ? 'Restore chat list' : 'Restore conversations'}
        confirmText={pending?.kind === 'delete' ? 'Delete' : 'Restore'}
        onCancel={() => setPending(null)}
        onConfirm={confirm}
        body={
          pending?.kind === 'delete' ? <Typography>The backup from {fmtDate(pending.b.createdAt)} is removed from the disk for good. Your chats are not touched.</Typography>
            : pending?.kind === 'chats' ? <Typography>Quit Claude first. The chat list goes back to how it was on {fmtDate(pending.b.createdAt)}: archived and open as then. Chats made since then stay. Today's list is saved first, so this can be undone.</Typography>
              : <Typography>Quit Claude first. Conversation files that are missing or shorter now than on {pending ? fmtDate(pending.b.createdAt) : ''} are brought back. Nothing is shortened or removed.</Typography>
        }
      />
    </Box>
  );
}
