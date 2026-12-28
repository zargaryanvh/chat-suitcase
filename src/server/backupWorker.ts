// Runs a backup in a worker thread so compressing gigabytes never slows the screens down.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { BackupInfo, Profile } from '../shared/types.js';
import { makeBackup } from './backup.js';

interface Job { profile: Profile; kind: 'daily' | 'safety'; note: string; full: boolean }
type Msg = { type: 'progress'; text: string } | { type: 'done'; info: BackupInfo } | { type: 'error'; message: string };

export function backupInWorker(job: Job, onProgress: (s: string) => void): Promise<BackupInfo> {
  return new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: job });
    w.on('message', (m: Msg) => {
      if (m.type === 'progress') onProgress(m.text);
      else if (m.type === 'done') resolve(m.info);
      else reject(new Error(m.message));
    });
    w.on('error', reject);
    w.on('exit', (code) => { if (code !== 0) reject(new Error(`Backup worker stopped (code ${code}).`)); });
  });
}

if (!isMainThread && parentPort) {
  const job = workerData as Job;
  const port = parentPort;
  makeBackup(job.profile, job.kind, job.note, job.full, (text) => port.postMessage({ type: 'progress', text } satisfies Msg))
    .then((info) => port.postMessage({ type: 'done', info } satisfies Msg))
    .catch((e: Error) => port.postMessage({ type: 'error', message: e.message } satisfies Msg));
}
