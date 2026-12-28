import { useMemo, useState } from 'react';
import { Alert, Box, Chip, CssBaseline, List, ListItemButton, ListItemIcon, ListItemText, Stack, ThemeProvider, Typography } from '@mui/material';
import RouteOutlinedIcon from '@mui/icons-material/RouteOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import BackupOutlinedIcon from '@mui/icons-material/BackupOutlined';
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { getTheme } from './theme';
import { usePoll } from './api';
import { AppDataContext, accountLabel } from './shared';
import type { AccountInfo, LiveStatus, ProfileListing } from '../shared/types';
import { GuidePage } from './pages/GuidePage';
import { ChatsPage } from './pages/ChatsPage';
import { BackupsPage } from './pages/BackupsPage';
import { CodePage } from './pages/CodePage';
import { SettingsPage } from './pages/SettingsPage';
import { LogsPage } from './pages/LogsPage';

type Page = 'guide' | 'chats' | 'backups' | 'code' | 'settings' | 'logs';

const NAV: { key: Page; label: string; icon: JSX.Element }[] = [
  { key: 'guide', label: 'Move guide', icon: <RouteOutlinedIcon /> },
  { key: 'chats', label: 'Chats', icon: <ForumOutlinedIcon /> },
  { key: 'backups', label: 'Backups', icon: <BackupOutlinedIcon /> },
  { key: 'code', label: 'Code safety', icon: <CodeOutlinedIcon /> },
  { key: 'settings', label: 'Settings', icon: <TuneOutlinedIcon /> },
  { key: 'logs', label: 'Logs', icon: <ReceiptLongOutlinedIcon /> },
];

export function App() {
  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const theme = useMemo(() => getTheme(prefersDark ? 'dark' : 'light'), [prefersDark]);
  const profile = usePoll<ProfileListing>('/api/profile');
  const hasProfile = Boolean(profile.data?.profile);
  const accounts = usePoll<AccountInfo[]>(hasProfile ? '/api/accounts' : null, 5000);
  const status = usePoll<LiveStatus>(hasProfile ? '/api/status' : null, 2000);
  const [page, setPage] = useState<Page>('guide');
  const shown: Page = hasProfile ? page : 'settings';

  const data = useMemo(() => ({
    listing: profile.data,
    accounts: accounts.data ?? [],
    status: status.data,
    reload: () => { profile.reload(); accounts.reload(); status.reload(); },
  }), [profile, accounts, status]);

  const current = data.accounts.find((a) => a.isCurrent);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      <AppDataContext.Provider value={data}>
        <Box sx={{ display: 'flex', minHeight: '100vh' }}>
          <Box component="nav" sx={{ width: 232, flexShrink: 0, borderRight: 1, borderColor: 'divider', bgcolor: 'background.paper', display: 'flex', flexDirection: 'column', position: 'sticky', top: 0, height: '100vh' }}>
            <Box sx={{ px: 2.5, py: 2.5 }}>
              <Typography sx={{ fontWeight: 800, fontSize: 17 }}>Chat Suitcase</Typography>
              <Typography variant="body2" color="text.secondary">Keep your chats when you switch accounts</Typography>
            </Box>
            <List sx={{ px: 1 }}>
              {NAV.map((n) => (
                <ListItemButton key={n.key} selected={shown === n.key} disabled={!hasProfile && n.key !== 'settings'} onClick={() => setPage(n.key)} sx={{ borderRadius: 2.5, mb: 0.5 }}>
                  <ListItemIcon sx={{ minWidth: 36 }}>{n.icon}</ListItemIcon>
                  <ListItemText primary={n.label} primaryTypographyProps={{ fontWeight: 600, fontSize: 14 }} />
                </ListItemButton>
              ))}
            </List>
            <Box sx={{ mt: 'auto', p: 2, borderTop: 1, borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary">Signed in to Claude now</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-all' }}>{current ? accountLabel(current) : '-'}</Typography>
              <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                <Chip size="small" color={status.data?.claudeRunning ? 'primary' : 'default'} label={!status.data ? 'Checking Claude...' : status.data.claudeRunning ? 'Claude is open' : 'Claude is closed'} />
              </Stack>
              {profile.data?.active && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>Profile: {profile.data.active}</Typography>}
            </Box>
          </Box>
          <Box component="main" sx={{ flex: 1, minWidth: 0, p: 3, maxWidth: 1180 }}>
            {profile.error && <Alert severity="error" sx={{ mb: 2 }}>Can't reach the app: {profile.error}. Open Chat Suitcase again from the Start menu (or Start.cmd).</Alert>}
            {status.data?.startedInsideClaude && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                This copy of the app was started from inside a Claude chat, so it stops when you quit Claude, in the middle of the guide.
                Before you switch accounts: ask Claude to stop it, then open Chat Suitcase from the Start menu (or double-click Start.cmd) yourself and use that one.
              </Alert>
            )}
            {shown === 'guide' && <GuidePage />}
            {shown === 'chats' && <ChatsPage />}
            {shown === 'backups' && <BackupsPage />}
            {shown === 'code' && <CodePage />}
            {shown === 'settings' && <SettingsPage />}
            {shown === 'logs' && <LogsPage />}
          </Box>
        </Box>
      </AppDataContext.Provider>
    </ThemeProvider>
  );
}
