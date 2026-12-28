// Drawn pictures of the Claude screens the guide sends you to. Drawn rather than screenshots,
// so the tool shows no one's private chats and works on any laptop.
import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';

const ACCENT = '#5290FF';
const HILITE = '#FF8A3D';

function Frame({ children, caption, height = 230 }: { children: ReactNode; caption?: string; height?: number }) {
  const t = useTheme();
  const dark = t.palette.mode === 'dark';
  return (
    <Box sx={{ my: 1.5 }}>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2.5, overflow: 'hidden', bgcolor: dark ? '#1b1d22' : '#fafafa', maxWidth: 620 }}>
        <Box sx={{ height: 26, display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, bgcolor: dark ? '#24272e' : '#ececec' }}>
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => <Box key={c} sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: c, opacity: 0.8 }} />)}
          <Typography sx={{ fontSize: 11, color: 'text.secondary', ml: 1 }}>Claude</Typography>
        </Box>
        <Box sx={{ position: 'relative', height }}>{children}</Box>
      </Box>
      <Typography variant="caption" color="text.secondary">{caption ?? 'Your screen may look a little different, but the place is the same.'}</Typography>
    </Box>
  );
}

/** Orange ring + numbered tag around whatever it wraps. */
function Spot({ children, label, n = 1, side = 'bottom', align = 'left' }: { children: ReactNode; label: string; n?: number; side?: 'bottom' | 'top' | 'left' | 'right'; align?: 'left' | 'right' }) {
  const edge = align === 'right' ? { right: 0 } : { left: 0 };
  const middle = { top: '50%', transform: 'translateY(-50%)' };
  const pos = side === 'top' ? { bottom: '100%', mb: 0.75, ...edge }
    : side === 'left' ? { right: '100%', mr: 1, ...middle }
      : side === 'right' ? { left: '100%', ml: 1.25, ...middle }
        : { top: '100%', mt: 0.75, ...edge };
  return (
    <Box sx={{ position: 'relative', display: 'inline-flex', outline: `2.5px solid ${HILITE}`, outlineOffset: 3, borderRadius: 1.5, boxShadow: `0 0 0 7px ${alpha(HILITE, 0.18)}` }}>
      {children}
      <Box sx={{ position: 'absolute', ...pos, display: 'flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap', zIndex: 2 }}>
        <Box sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: HILITE, color: '#fff', fontSize: 12, fontWeight: 800, display: 'grid', placeItems: 'center' }}>{n}</Box>
        <Box sx={{ bgcolor: HILITE, color: '#fff', fontSize: 12, fontWeight: 700, px: 1, py: 0.25, borderRadius: 1 }}>{label}</Box>
      </Box>
    </Box>
  );
}

function Bar({ w, o = 0.18 }: { w: number | string; o?: number }) {
  const t = useTheme();
  return <Box sx={{ height: 8, width: w, borderRadius: 4, bgcolor: alpha(t.palette.text.primary, o) }} />;
}

function Sidebar({ children, rows = 6, w = 170 }: { children?: ReactNode; rows?: number; w?: number }) {
  return (
    <Box sx={{ position: 'absolute', inset: 0, right: 'auto', width: w, borderRight: 1, borderColor: 'divider', p: 1.25, display: 'flex', flexDirection: 'column', gap: 1.1 }}>
      <Bar w="55%" o={0.3} />
      {Array.from({ length: rows }).map((_, i) => (
        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: i < 2 ? alpha(ACCENT, 0.7) : 'action.disabled' }} />
          <Bar w={`${60 + ((i * 13) % 30)}%`} />
        </Box>
      ))}
      {children}
    </Box>
  );
}

function Switch({ on }: { on: boolean }) {
  return (
    <Box sx={{ width: 30, height: 17, borderRadius: 9, bgcolor: on ? ACCENT : 'action.disabled', position: 'relative' }}>
      <Box sx={{ position: 'absolute', top: 2, left: on ? 15 : 2, width: 13, height: 13, borderRadius: '50%', bgcolor: '#fff' }} />
    </Box>
  );
}

export function PhoneSwitchPicture() {
  return (
    <Frame caption="Open each chat that still has the phone on. The switch sits in the chat's top bar. Your screen may look a little different.">
      <Sidebar />
      <Box sx={{ position: 'absolute', left: 170, right: 0, top: 0, height: 40, borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center', px: 1.5, gap: 1 }}>
        <Bar w={140} o={0.35} />
        <Box sx={{ ml: 'auto' }}>
          <Spot label="Turn Remote Control off" side="bottom" align="right">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 0.75, py: 0.25 }}>
              <Typography sx={{ fontSize: 11, fontWeight: 600 }}>Remote Control</Typography>
              <Switch on />
            </Box>
          </Spot>
        </Box>
      </Box>
      <Box sx={{ position: 'absolute', left: 190, right: 30, top: 110, display: 'flex', flexDirection: 'column', gap: 1.2 }}>
        <Bar w="70%" /><Bar w="85%" /><Bar w="50%" />
      </Box>
    </Frame>
  );
}

export function StopAgentPicture() {
  return (
    <Frame caption="Open each chat in the list and press stop, or wait until it says it is done. Your screen may look a little different.">
      <Sidebar />
      <Box sx={{ position: 'absolute', left: 190, right: 24, top: 20, display: 'flex', flexDirection: 'column', gap: 1.2 }}>
        <Bar w="75%" /><Bar w="60%" /><Bar w="82%" />
        <Typography sx={{ fontSize: 11, color: 'text.secondary', mt: 0.5 }}>Working...</Typography>
      </Box>
      <Box sx={{ position: 'absolute', left: 190, right: 24, bottom: 18, height: 44, border: 1, borderColor: 'divider', borderRadius: 2.5, display: 'flex', alignItems: 'center', px: 1.5 }}>
        <Bar w="40%" o={0.12} />
        <Box sx={{ ml: 'auto' }}>
          <Spot label="Stop" side="top" align="right">
            <Box sx={{ width: 26, height: 26, borderRadius: '50%', bgcolor: 'text.primary', display: 'grid', placeItems: 'center' }}>
              <Box sx={{ width: 9, height: 9, bgcolor: 'background.paper', borderRadius: 0.4 }} />
            </Box>
          </Spot>
        </Box>
      </Box>
    </Frame>
  );
}

export function TrayQuitPicture() {
  const t = useTheme();
  return (
    <Frame height={210} caption="Closing the window with X is not enough: Claude keeps running in the tray. Use Quit. This page turns green when Claude has really closed.">
      <Box sx={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 36, bgcolor: t.palette.mode === 'dark' ? '#111' : '#dfe3ea', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', px: 1.5, gap: 1.25 }}>
        <Spot label="1. Click the up arrow" n={1} side="left">
          <Typography sx={{ fontSize: 14, px: 0.5 }}>^</Typography>
        </Spot>
        <Bar w={34} /><Typography sx={{ fontSize: 11, color: 'text.secondary' }}>12:00</Typography>
      </Box>
      <Box sx={{ position: 'absolute', right: 70, bottom: 46, width: 150, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', p: 1, display: 'flex', gap: 1, alignItems: 'center' }}>
        <Box sx={{ width: 22, height: 22, borderRadius: 1, bgcolor: '#D97757', display: 'grid', placeItems: 'center', color: '#fff', fontSize: 12, fontWeight: 800 }}>C</Box>
        <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>right-click the Claude icon</Typography>
      </Box>
      <Box sx={{ position: 'absolute', right: 230, bottom: 60, width: 150, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', py: 0.75 }}>
        <Typography sx={{ fontSize: 12, px: 1.5, py: 0.5 }}>Open Claude</Typography>
        <Typography sx={{ fontSize: 12, px: 1.5, py: 0.5, color: 'text.secondary' }}>Settings</Typography>
        <Box sx={{ px: 1, pt: 0.25 }}>
          <Spot label="2. Quit" n={2} side="top">
            <Typography sx={{ fontSize: 12, px: 0.5, py: 0.25, fontWeight: 700 }}>Quit</Typography>
          </Spot>
        </Box>
      </Box>
    </Frame>
  );
}

export function LogoutPicture({ email }: { email: string }) {
  return (
    <Frame height={250} caption="Bottom left of the Claude window: your name, then Log out. Your screen may look a little different.">
      <Sidebar rows={4} w={210}>
        <Box sx={{ mt: 'auto', border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', py: 0.5, mb: 1 }}>
          <Typography sx={{ fontSize: 11, px: 1.25, py: 0.4, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</Typography>
          <Typography sx={{ fontSize: 12, px: 1.25, py: 0.4 }}>Settings</Typography>
          <Typography sx={{ fontSize: 12, px: 1.25, py: 0.4 }}>Get help</Typography>
          <Box sx={{ px: 0.75, py: 0.25 }}>
            <Spot label="2. Log out" n={2} side="right">
              <Typography sx={{ fontSize: 12, px: 0.5, fontWeight: 700 }}>Log out</Typography>
            </Spot>
          </Box>
        </Box>
        <Spot label="1. Click your name" n={1} side="right">
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 0.5, py: 0.25 }}>
            <Box sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: '#7c5cff', color: '#fff', fontSize: 11, display: 'grid', placeItems: 'center', fontWeight: 700 }}>Y</Box>
            <Typography sx={{ fontSize: 12, fontWeight: 600 }}>You · Plan</Typography>
          </Box>
        </Spot>
      </Sidebar>
    </Frame>
  );
}

export function SignInPicture({ email }: { email: string }) {
  return (
    <Frame height={230} caption="Sign in the same way you normally do for this email (Google or email code).">
      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
        <Box sx={{ width: 280, display: 'flex', flexDirection: 'column', gap: 1, alignItems: 'stretch' }}>
          <Typography sx={{ textAlign: 'center', fontWeight: 700, fontSize: 15, mb: 0.5 }}>Log in to Claude</Typography>
          <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, py: 0.75, textAlign: 'center', fontSize: 12 }}>Continue with Google</Box>
          <Typography sx={{ textAlign: 'center', fontSize: 11, color: 'text.secondary' }}>or</Typography>
          <Spot label={`Use ${email}`} side="bottom">
            <Box sx={{ width: 272, border: 1, borderColor: 'divider', borderRadius: 2, py: 0.75, px: 1.25, fontSize: 12 }}>{email}</Box>
          </Spot>
        </Box>
      </Box>
    </Frame>
  );
}

export function ChatsCheckPicture({ open, archived }: { open: number; archived: number }) {
  return (
    <Frame height={200} caption="The open chats are in the sidebar as before. Archived ones are under Archived.">
      <Sidebar rows={7} w={230}>
        <Spot label={`${open} open chats here`} side="right"><Box sx={{ width: 200, height: 4 }} /></Spot>
      </Sidebar>
      <Box sx={{ position: 'absolute', left: 250, top: 30 }}>
        <Spot label={`Archived: ${archived}`} side="bottom">
          <Typography sx={{ fontSize: 12, fontWeight: 600, px: 0.75 }}>Archived</Typography>
        </Spot>
      </Box>
    </Frame>
  );
}

export function ConnectorsPicture() {
  return (
    <Frame height={220} caption="Connectors belong to an account, so add the ones you use once in each account. Your screen may look a little different.">
      <Box sx={{ position: 'absolute', inset: 0, right: 'auto', width: 160, borderRight: 1, borderColor: 'divider', p: 1.25, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.5 }}>Settings</Typography>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>General</Typography>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Account</Typography>
        <Spot label="1. Open" n={1} side="right"><Typography sx={{ fontSize: 12, fontWeight: 700, px: 0.5 }}>Connectors</Typography></Spot>
      </Box>
      <Box sx={{ position: 'absolute', left: 180, right: 20, top: 20, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {['Your connector', 'Another connector'].map((c, i) => (
          <Box key={c} sx={{ display: 'flex', alignItems: 'center', border: 1, borderColor: 'divider', borderRadius: 2, px: 1.25, py: 1 }}>
            <Typography sx={{ fontSize: 12 }}>{c}</Typography>
            <Box sx={{ ml: 'auto' }}>
              {i === 0
                ? <Spot label="2. Connect" n={2} side="bottom" align="right"><Box sx={{ fontSize: 11, px: 1, py: 0.25, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>Connect</Box></Spot>
                : <Box sx={{ fontSize: 11, px: 1, py: 0.25, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>Connect</Box>}
            </Box>
          </Box>
        ))}
      </Box>
    </Frame>
  );
}
