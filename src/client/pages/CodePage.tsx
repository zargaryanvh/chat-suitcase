// Code safety: every repository and worktree the chats use, and any unsaved work in them.
import { Alert, Box, Button, Chip, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { usePoll } from '../api';
import { Card, PageHeader } from '../shared';
import type { CodeRepoStatus } from '../../shared/types';

export function CodePage() {
  const { data, error, reload } = usePoll<CodeRepoStatus[]>('/api/code');
  const unsaved = (data ?? []).filter((r) => r.changedFiles || r.untrackedFiles || r.unpushedCommits);
  return (
    <Box>
      <PageHeader title="Code safety" subtitle="Switching accounts never changes your code folders. This list shows work that exists only on this laptop; the safety backup in the guide keeps a copy of it, and committing and pushing keeps it safest."
        action={<Button variant="outlined" onClick={reload}>Check again</Button>} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {data && <Alert severity={unsaved.length ? 'info' : 'success'} sx={{ mb: 2 }}>{unsaved.length ? `${unsaved.length} of ${data.length} folders have unsaved work.` : `All ${data.length} folders are committed and pushed.`}</Alert>}
      <Card sx={{ p: 0 }}>
        <Table size="small">
          <TableHead><TableRow><TableCell>Folder</TableCell><TableCell>Branch</TableCell><TableCell>Changed</TableCell><TableCell>New files</TableCell><TableCell>Commits not pushed (all branches)</TableCell></TableRow></TableHead>
          <TableBody>
            {(data ?? []).map((r) => (
              <TableRow key={r.path} hover>
                <TableCell sx={{ maxWidth: 420 }}>
                  <Tooltip title={r.path}><Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>{r.name}{r.isWorktree && <Chip size="small" label="worktree" sx={{ ml: 1 }} />}</Typography></Tooltip>
                  {r.error && <Typography variant="caption" color="error">{r.error}</Typography>}
                </TableCell>
                <TableCell>{r.branch}</TableCell>
                <TableCell>{r.changedFiles || '-'}</TableCell>
                <TableCell>{r.untrackedFiles || '-'}</TableCell>
                <TableCell>{r.unpushedCommits || '-'}</TableCell>
              </TableRow>
            ))}
            {data === null && !error && <TableRow><TableCell colSpan={5}><Typography color="text.secondary" sx={{ py: 2 }}>Checking your folders...</Typography></TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </Box>
  );
}
