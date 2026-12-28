// Settings: pick or create a profile (your laptop's paths, backup place and time, account emails).
import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { api } from '../api';
import { Card, Info, PageHeader, useAppData } from '../shared';
import type { Profile, ProfileListing } from '../../shared/types';

const FIELDS: { key: keyof Profile; label: string; help: string }[] = [
  { key: 'name', label: 'Profile name', help: 'Any name, e.g. "Anna laptop". The file in profiles\\ is named after it.' },
  { key: 'claudeDataDir', label: 'Claude app data folder', help: 'Where the Claude desktop app keeps its chat list. Found automatically; it contains a claude-code-sessions folder.' },
  { key: 'claudeHomeDir', label: 'Claude Code folder', help: 'Normally C:\\Users\\<you>\\.claude. Its projects folder holds the conversations.' },
  { key: 'backupDir', label: 'Backup folder', help: 'Pick a drive with room (about 4 GB per backup for a heavy user). Not the system drive if it is nearly full.' },
];

export function SettingsPage() {
  const { listing, reload } = useAppData();
  const [draft, setDraft] = useState<Profile | null>(null);
  const [fileName, setFileName] = useState('');
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const base = listing?.profile ?? listing?.detected ?? null;

  useEffect(() => { if (base && !draft) { setDraft(base); setFileName(listing?.active ?? ''); } }, [base, draft, listing]);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(listing?.profile ?? null), [draft, listing]);

  if (!listing || !draft) return <Typography color="text.secondary">Loading...</Typography>;
  const isNew = !listing.profile;

  const save = async () => {
    setErr(null);
    try {
      await api<ProfileListing>('/api/profile', { body: { fileName: isNew ? '' : fileName, profile: draft } });
      setSaved(true); setTimeout(() => setSaved(false), 2500);
      reload();
    } catch (e) { setErr((e as Error).message); }
  };
  const switchTo = async (f: string) => {
    await api('/api/profile/activate', { body: { fileName: f } });
    setDraft(null); reload();
  };

  return (
    <Box>
      <PageHeader title="Settings" subtitle={`Each person has a profile file in ${listing.profilesDir}. It holds this laptop's folders, where backups go, and which email each account is.`} />
      {isNew && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {listing.files.length ? 'Choose your profile below, or create a new one.' : 'Welcome. The fields below were filled in from this laptop. Check them and press Create my profile.'}
        </Alert>
      )}
      {listing.files.length > 0 && (
        <Card sx={{ mb: 2 }}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <TextField select label="Profile in use" value={listing.active ?? ''} onChange={(e) => switchTo(e.target.value)} sx={{ minWidth: 300 }}>
              {listing.files.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
            </TextField>
            <Button variant="outlined" onClick={() => { setDraft({ ...listing.detected }); setFileName(''); }}>New profile from this laptop</Button>
          </Stack>
        </Card>
      )}
      <Card>
        <Stack spacing={2} sx={{ maxWidth: 720 }}>
          {FIELDS.map((f) => (
            <Stack key={f.key} direction="row" alignItems="center" spacing={1}>
              <TextField fullWidth label={f.label} value={String(draft[f.key] ?? '')} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
              <Info text={f.help} />
            </Stack>
          ))}
          <Stack direction="row" spacing={2}>
            <TextField label="Daily backup time" type="time" value={draft.backupTime} onChange={(e) => setDraft({ ...draft, backupTime: e.target.value })} sx={{ width: 200 }} />
            <TextField label="Daily backups to keep" type="number" value={draft.keepDaily} inputProps={{ min: 1, max: 30 }} onChange={(e) => setDraft({ ...draft, keepDaily: Number(e.target.value) })} sx={{ width: 200 }} />
          </Stack>
          {Object.keys(draft.accounts).length > 0 && (
            <Box>
              <Typography sx={{ fontWeight: 700, mb: 1 }}>Account emails</Typography>
              <Stack spacing={1.5}>
                {Object.entries(draft.accounts).map(([id, v]) => (
                  <TextField key={id} label={`Account ${id.slice(0, 8)}`} value={v.email} onChange={(e) => setDraft({ ...draft, accounts: { ...draft.accounts, [id]: { email: e.target.value } } })} />
                ))}
              </Stack>
            </Box>
          )}
          {err && <Alert severity="error">{err}</Alert>}
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Button variant="contained" disabled={!dirty && !isNew} onClick={save}>{isNew ? 'Create my profile' : 'Save'}</Button>
            {saved && <Stack direction="row" alignItems="center" spacing={0.5} sx={{ color: 'success.main' }}><CheckIcon fontSize="small" /><Typography variant="body2">Saved</Typography></Stack>}
          </Stack>
          <Typography variant="body2" color="text.secondary">Changed the backup time? Turn the daily backup off and on again on the Backups page so the new time is used.</Typography>
        </Stack>
      </Card>
    </Box>
  );
}
