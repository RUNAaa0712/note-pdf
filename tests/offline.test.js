import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

test('アプリのすべてのファイルがオフライン用に保存される', async () => {
  const worker = await readFile(new URL('sw.js', root), 'utf8');
  const folders = await Promise.all(['core', 'ui'].map(async (folder) => (
    (await readdir(new URL(folder, root))).map((name) => `${folder}/${name}`)
  )));
  for (const file of ['index.html', 'style.css', 'manifest.webmanifest', ...folders.flat()]) {
    assert.ok(worker.includes(`'${file}'`), `${file} がsw.jsにありません`);
  }
});

test('外部のサーバーへ接続するコードを含まない', async () => {
  const files = ['index.html', 'style.css', 'sw.js', 'ui/app.js', 'ui/images.js', 'ui/export.js'];
  for (const file of files) {
    assert.doesNotMatch(await readFile(new URL(file, root), 'utf8'), /https?:\/\//, file);
  }
});
