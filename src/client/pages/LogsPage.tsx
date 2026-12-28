import { Box, Chip, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { fmtDate, usePoll } from '../api';
import { Card, PageHeader, useAppData } from '../shared';
import type { LogEntry } from '../../shared/types';

export function LogsPage() {
  const { listing } = useAppData();
  const { data } = usePoll<LogEntry[]>('/api/logs', 10000);
  return (
    <Box>
      <PageHeader title="Logs" subtitle={`Every backup, copy and restore, newest first. Kept about 90 days in ${listing?.profile?.backupDir ?? '-'}\\logs.`} />
      <Card sx={{ p: 0 }}>
        <Table size="small">
          <TableHead><TableRow><TableCell>When</TableCell><TableCell>Level</TableCell><TableCell>What</TableCell><TableCell>Details</TableCell></TableRow></TableHead>
          <TableBody>
            {(data ?? []).map((l, i) => (
              <TableRow key={`${l.at}-${i}`}>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(l.at)}</TableCell>
                <TableCell><Chip size="small" color={l.level === 'error' ? 'error' : l.level === 'warn' ? 'warning' : 'default'} label={l.level} /></TableCell>
                <TableCell>{l.action}</TableCell>
                <TableCell sx={{ wordBreak: 'break-word' }}>{l.message}</TableCell>
              </TableRow>
            ))}
            {data?.length === 0 && <TableRow><TableCell colSpan={4}><Typography color="text.secondary" sx={{ py: 2 }}>Nothing logged yet.</Typography></TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </Box>
  );
}
