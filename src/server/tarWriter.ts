// Minimal .tar.gz writer for files that may be growing while we read them (live conversations).
// Each file is stored as it was when we reached it: exactly the size seen at stat time.
// Long or non-ASCII paths use a PAX header, so any tar reader (node-tar, Windows tar.exe) opens it.
// Compression runs in zlib's thread pool, so the server stays responsive.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';

const BLOCK = 512;

function octal(n: number, width: number): string {
  return n.toString(8).padStart(width - 1, '0') + '\0';
}

function header(name: string, size: number, mtimeSec: number, type: '0' | 'x'): Buffer {
  const h = Buffer.alloc(BLOCK, 0);
  h.write(name.slice(0, 100), 0, 100, 'utf8');
  h.write(octal(0o644, 8), 100, 8, 'ascii');
  h.write(octal(0, 8), 108, 8, 'ascii');
  h.write(octal(0, 8), 116, 8, 'ascii');
  h.write(octal(Math.min(size, 0o77777777777), 12), 124, 12, 'ascii');
  h.write(octal(Math.floor(mtimeSec), 12), 136, 12, 'ascii');
  h.write('        ', 148, 8, 'ascii');
  h.write(type, 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (String(len).length + Buffer.byteLength(body) !== len) len = String(len).length + Buffer.byteLength(body);
  return `${len}${body}`;
}

function listFiles(cwd: string, entries: string[], skip: (rel: string) => boolean): string[] {
  const out: string[] = [];
  const stack = entries.map((e) => e.replace(/\\/g, '/'));
  while (stack.length) {
    const rel = stack.pop()!;
    const abs = path.join(cwd, rel);
    let st: fs.Stats;
    try { st = fs.statSync(abs); } catch { continue; }
    if (st.isDirectory()) {
      let names: string[] = [];
      try { names = fs.readdirSync(abs); } catch { continue; }
      for (const n of names) stack.push(`${rel}/${n}`);
    } else if (st.isFile() && !skip(rel)) out.push(rel);
  }
  return out.sort();
}

export interface TarResult { files: number; bytes: number; problems: string[] }

export async function writeTarGz(outFile: string, cwd: string, entries: string[], opts: { skip?: (rel: string) => boolean; onFile?: (n: number, total: number) => void } = {}): Promise<TarResult> {
  const files = listFiles(cwd, entries, opts.skip ?? (() => false));
  const gz = zlib.createGzip({ level: 6 });
  const out = fs.createWriteStream(outFile);
  gz.pipe(out);
  const write = async (b: Buffer) => { if (!gz.write(b)) await once(gz, 'drain'); };
  const problems: string[] = [];
  let count = 0;
  let bytes = 0;
  for (const [i, rel] of files.entries()) {
    if (opts.onFile && i % 200 === 0) opts.onFile(i, files.length);
    const abs = path.join(cwd, rel);
    let st: fs.Stats;
    try { st = fs.statSync(abs); } catch { problems.push(`${rel}: gone before it could be read`); continue; }
    const size = st.size;
    const needsPax = Buffer.byteLength(rel) > 100 || /[^\x20-\x7e]/.test(rel) || size > 0o77777777777;
    if (needsPax) {
      const pax = Buffer.from(paxRecord('path', rel) + (size > 0o77777777777 ? paxRecord('size', String(size)) : ''), 'utf8');
      await write(header(`PaxHeader/${rel.slice(-80)}`.replace(/[^\x20-\x7e]/g, '_'), pax.length, st.mtimeMs / 1000, 'x'));
      await write(pax);
      if (pax.length % BLOCK) await write(Buffer.alloc(BLOCK - (pax.length % BLOCK)));
    }
    await write(header(needsPax ? rel.replace(/[^\x20-\x7e]/g, '_').slice(-100) : rel, size, st.mtimeMs / 1000, '0'));
    let got = 0;
    if (size > 0) {
      try {
        const fd = fs.openSync(abs, 'r');
        try {
          const buf = Buffer.alloc(Math.min(size, 1024 * 1024));
          while (got < size) {
            const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - got), got);
            if (n === 0) break;
            await write(Buffer.from(buf.subarray(0, n)));
            got += n;
          }
        } finally { fs.closeSync(fd); }
      } catch (e) {
        problems.push(`${rel}: ${(e as Error).message}`);
      }
      if (got < size) {
        if (!problems.some((p) => p.startsWith(`${rel}:`))) problems.push(`${rel}: became shorter while being read`);
        // Keep the archive valid: fill up to the size promised in the header.
        let left = size - got;
        while (left > 0) { const z = Math.min(left, 1024 * 1024); await write(Buffer.alloc(z)); left -= z; }
      }
    }
    if (size % BLOCK) await write(Buffer.alloc(BLOCK - (size % BLOCK)));
    count++;
    bytes += size;
  }
  await write(Buffer.alloc(BLOCK * 2));
  gz.end();
  await finished(out);
  return { files: count, bytes, problems };
}
