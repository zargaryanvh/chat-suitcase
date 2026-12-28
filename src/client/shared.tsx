// Small shared pieces: app data context, account labels, confirm dialog, page header.
import { createContext, useContext, type ReactNode } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import type { AccountInfo, LiveStatus, ProfileListing } from '../shared/types';

export interface AppData {
  listing: ProfileListing | null;
  accounts: AccountInfo[];
  status: LiveStatus | null;
  reload: () => void;
}

export const AppDataContext = createContext<AppData>({ listing: null, accounts: [], status: null, reload: () => {} });
export const useAppData = () => useContext(AppDataContext);

export function accountLabel(a: AccountInfo | undefined | null): string {
  if (!a) return 'Unknown account';
  return a.email ?? `Account ${a.accountId.slice(0, 8)} (no email saved yet)`;
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
      <Box>
        <Typography variant="h5">{title}</Typography>
        {subtitle && <Typography color="text.secondary" sx={{ mt: 0.5, maxWidth: 760 }}>{subtitle}</Typography>}
      </Box>
      {action}
    </Stack>
  );
}

export function Card({ children, sx }: { children: ReactNode; sx?: object }) {
  return <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, ...sx }}>{children}</Paper>;
}

export function Metric({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  return (
    <Box sx={{ bgcolor: 'action.hover', borderRadius: 2.5, px: 2, py: 1.5, minWidth: 0 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography sx={{ fontSize: 26, fontWeight: 700, color }}>{value}</Typography>
    </Box>
  );
}

export function Info({ text }: { text: string }) {
  return (
    <Tooltip title={text}>
      <InfoOutlinedIcon sx={{ fontSize: 18, color: 'text.secondary', verticalAlign: 'middle', ml: 0.5, cursor: 'help' }} />
    </Tooltip>
  );
}

export function StatusChip({ ok, okText, badText }: { ok: boolean; okText: string; badText: string }) {
  return <Chip size="small" color={ok ? 'success' : 'warning'} variant={ok ? 'filled' : 'outlined'} label={ok ? okText : badText} />;
}

export function ConfirmDialog(props: {
  open: boolean; title: string; body: ReactNode; confirmText: string; danger?: boolean;
  onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Dialog open={props.open} onClose={props.onCancel} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ textAlign: 'center', fontWeight: 700, position: 'relative', pr: 6, pl: 6 }}>
        {props.title}
        <IconButton aria-label="Close" onClick={props.onCancel} sx={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)' }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>{props.body}</DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button variant="outlined" onClick={props.onCancel} sx={{ flex: 1 }}>Cancel</Button>
        <Button variant="contained" color={props.danger ? 'error' : 'primary'} onClick={props.onConfirm} sx={{ flex: 1 }}>{props.confirmText}</Button>
      </DialogActions>
    </Dialog>
  );
}
