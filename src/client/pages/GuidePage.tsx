// Move guide hub: pick the direction, name the accounts, then one step at a time.
import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import { Alert, Box, Button, Chip, Collapse, MenuItem, Stack, TextField, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { Card, ConfirmDialog, PageHeader, accountLabel, useAppData } from '../shared';
import { BackupStep, CheckStep, CopyStep, FinishStep, PhoneStep, QuitStep, SavedBackupNote, SignInStep, StopStep, saveEmail, type StepProps } from '../guide/Steps';

interface GuideState {
  from: string;
  to: string;
  newEmail: string;
  knownIds: string[];
  done: Record<string, unknown>;
}

const KEY = 'ccm-guide-v1';
const EMPTY: GuideState = { from: '', to: '', newEmail: '', knownIds: [], done: {} };

const STEPS: { key: string; title: string; C: ComponentType<StepProps> }[] = [
  { key: 'backup', title: 'Make a safety backup', C: BackupStep },
  { key: 'phone', title: 'Turn off the phone (Remote Control) on your chats', C: PhoneStep },
  { key: 'stop', title: 'Let running agents finish', C: StopStep },
  { key: 'quit', title: 'Quit Claude completely', C: QuitStep },
  { key: 'signin', title: 'Sign in to the other account, then quit again', C: SignInStep },
  { key: 'copy', title: 'Copy your chats', C: CopyStep },
  { key: 'check', title: 'Open Claude and check', C: CheckStep },
  { key: 'finish', title: 'Connectors and phone in the new account', C: FinishStep },
];

function load(): GuideState {
  try { return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GuideState>) }; } catch { return EMPTY; }
}

function EmailField({ accountId, label, onSaved }: { accountId: string; label: string; onSaved: () => void }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }}>
      <Typography sx={{ minWidth: 230 }}>{label}</Typography>
      <TextField placeholder="name@example.com" value={v} error={Boolean(err)} title={err ?? ''} onChange={(e) => { setV(e.target.value); setErr(null); }} sx={{ width: 300 }} />
      <Button variant="outlined" onClick={() => saveEmail(accountId, v).then(onSaved).catch((e: Error) => setErr(e.message))}>Save</Button>
      {err && <Typography color="error" variant="body2">{err}</Typography>}
    </Stack>
  );
}

export function GuidePage() {
  const { accounts, status, reload } = useAppData();
  const [g, setG] = useState<GuideState>(load);
  const [open, setOpen] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(g)); }, [g]);

  const current = accounts.find((a) => a.isCurrent);
  const started = Object.keys(g.done).length > 0;
  const from = accounts.find((a) => a.accountId === g.from);
  const to = accounts.find((a) => a.accountId === g.to);

  // Defaults: from = signed in now, to = the other account used most recently.
  useEffect(() => {
    if (started || !accounts.length) return;
    setG((s) => {
      const f = s.from && accounts.some((a) => a.accountId === s.from) ? s.from : current?.accountId ?? accounts[0].accountId;
      const t = s.to && (s.to === 'new' || accounts.some((a) => a.accountId === s.to)) && s.to !== f ? s.to : accounts.find((a) => a.accountId !== f)?.accountId ?? 'new';
      return f === s.from && t === s.to ? s : { ...s, from: f, to: t };
    });
  }, [accounts, current, started]);

  // A brand-new account appears once it has been signed in: adopt it and save its email.
  useEffect(() => {
    if (g.to !== 'new' || !status?.currentAccountId || !g.knownIds.length) return;
    if (!g.knownIds.includes(status.currentAccountId)) {
      const id = status.currentAccountId;
      if (g.newEmail) saveEmail(id, g.newEmail).then(reload).catch(() => {});
      setG((s) => ({ ...s, to: id }));
    }
  }, [g.to, g.knownIds, g.newEmail, status, reload]);

  const fromEmail = from?.email ?? '';
  const toEmail = g.to === 'new' ? g.newEmail : to?.email ?? '';
  const missingEmails = accounts.filter((a) => !a.email && (a.accountId === g.from || a.accountId === g.to || a.isCurrent));
  const ready = Boolean(g.from && g.to && fromEmail && toEmail && missingEmails.length === 0);
  const activeIndex = STEPS.findIndex((s) => !(s.key in g.done));

  const markDone = useCallback((key: string, extra?: unknown) => {
    setG((s) => (key in s.done ? s : { ...s, done: { ...s.done, [key]: extra ?? true }, knownIds: s.knownIds.length ? s.knownIds : accounts.map((a) => a.accountId) }));
  }, [accounts]);
  const markers = useMemo(() => Object.fromEntries(STEPS.map((s) => [s.key, (extra?: unknown) => markDone(s.key, extra)])), [markDone]);

  return (
    <Box>
      <PageHeader
        title="Move guide"
        subtitle="Follow the steps in order. Each one shows where to click; the page checks it and moves on by itself. Your code is never touched, and nothing is deleted."
        action={started ? <Button variant="outlined" onClick={() => setConfirmReset(true)} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Start over</Button> : undefined}
      />

      <Card sx={{ mb: 2 }}>
        <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Which way?</Typography>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }}>
          <TextField select label="Copy chats from" value={g.from} disabled={started} onChange={(e) => setG((s) => ({ ...s, from: e.target.value }))} sx={{ minWidth: 320 }}>
            {accounts.map((a) => <MenuItem key={a.accountId} value={a.accountId}>{accountLabel(a)} - {a.chats} chats{a.isCurrent ? ' (signed in now)' : ''}</MenuItem>)}
          </TextField>
          <ArrowForwardIcon color="action" />
          <TextField select label="To" value={g.to} disabled={started} onChange={(e) => setG((s) => ({ ...s, to: e.target.value }))} sx={{ minWidth: 320 }}>
            {accounts.filter((a) => a.accountId !== g.from).map((a) => <MenuItem key={a.accountId} value={a.accountId}>{accountLabel(a)} - {a.chats} chats</MenuItem>)}
            <MenuItem value="new">An account not used on this laptop yet</MenuItem>
          </TextField>
        </Stack>
        {g.to === 'new' && !started && (
          <TextField label="Email of that account" placeholder="name@example.com" value={g.newEmail} onChange={(e) => setG((s) => ({ ...s, newEmail: e.target.value.trim() }))} sx={{ mt: 1.5, width: 320 }} />
        )}
        {missingEmails.length > 0 && (
          <Alert severity="info" sx={{ mt: 2 }}>
            Tell the app which email each account is, once. It is saved in your profile.
            {missingEmails.map((a) => (
              <EmailField key={a.accountId} accountId={a.accountId} onSaved={reload}
                label={a.isCurrent ? 'Email signed in to Claude now' : `Account ${a.accountId.slice(0, 8)} (${a.chats} chats)`} />
            ))}
          </Alert>
        )}
        {ready && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
            {from?.chats ?? 0} chats ({from?.open ?? 0} open, {from?.archived ?? 0} archived) will be copied from <b>{fromEmail}</b> to <b>{toEmail}</b>. {fromEmail} keeps its own copy.
          </Typography>
        )}
      </Card>

      {ready && STEPS.map((s, i) => {
        const isDone = s.key in g.done;
        const isActive = i === activeIndex;
        const expanded = isActive || open === s.key;
        const props: StepProps = { fromId: g.from, toId: g.to, fromEmail, toEmail, done: isDone, markDone: markers[s.key], saved: g.done[s.key] };
        return (
          <Card key={s.key} sx={{ mb: 1.5, borderColor: isActive ? 'primary.main' : undefined, opacity: !isDone && !isActive ? 0.6 : 1 }}>
            <Stack direction="row" alignItems="center" spacing={1.5} sx={{ cursor: isDone ? 'pointer' : 'default' }} onClick={() => isDone && setOpen(open === s.key ? null : s.key)}>
              {isDone ? <CheckCircleIcon color="success" />
                : <Box sx={{ width: 24, height: 24, borderRadius: '50%', bgcolor: isActive ? 'primary.main' : 'action.disabledBackground', color: isActive ? '#fff' : 'text.secondary', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700 }}>{i + 1}</Box>}
              <Typography sx={{ fontWeight: 700, flex: 1 }}>{s.title}</Typography>
              {isDone && <Chip size="small" color="success" variant="outlined" label="Done" />}
              {isActive && <Chip size="small" color="primary" label="Now" />}
            </Stack>
            {isDone && s.key === 'backup' && <Box sx={{ ml: 4.5, mt: 0.5 }}><SavedBackupNote saved={g.done.backup} /></Box>}
            <Collapse in={expanded} unmountOnExit>
              <Box sx={{ mt: 1.5, ml: { md: 4.5 } }}><s.C {...props} /></Box>
            </Collapse>
          </Card>
        );
      })}

      <ConfirmDialog
        open={confirmReset}
        title="Start the guide over"
        body={<Typography>The ticks on this page are cleared so you can pick a direction again. Your chats, backups and settings are not touched.</Typography>}
        confirmText="Start over"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => { setG({ ...EMPTY }); setOpen(null); setConfirmReset(false); }}
      />
    </Box>
  );
}
