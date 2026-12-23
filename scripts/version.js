import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const worker = readFileSync('sw.js', 'utf8');
const normalized = worker.replace(/const VERSION = '[^']+';/, "const VERSION = 'note-pdf-VERSION';");
const hash = createHash('sha256').update(normalized);
for (const [, path] of normalized.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)) {
  if (path !== './') hash.update(readFileSync(path));
}
const updated = normalized.replace('note-pdf-VERSION', 'note-pdf-' + hash.digest('hex').slice(0, 16));
if (updated !== worker) writeFileSync('sw.js', updated);
