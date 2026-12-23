import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdf, placeOnPage, A4 } from '../core/pdf.js';

const text = (bytes) => Buffer.from(bytes).toString('latin1');
const jpeg = Uint8Array.of(0xff, 0xd8, 1, 2, 3, 0xff, 0xd9);
const page = { jpeg, width: 1640, height: 2000 };

test('ページ数と用紙サイズが正しいPDFを作る', () => {
  const pdf = text(buildPdf([page, page], '授業メモ'));
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.includes('/Count 2'));
  assert.equal(pdf.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g).length, 2);
  assert.ok(pdf.includes('/Title <FEFF6388696D'));
});

test('相互参照表が各オブジェクトの位置を指す', () => {
  const pdf = text(buildPdf([page], 'a'));
  const start = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.slice(start).startsWith('xref'));
  const offsets = [...pdf.slice(start).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  offsets.forEach((offset, i) => assert.ok(pdf.slice(offset).startsWith(`${i + 1} 0 obj`)));
});

test('縦横比を保って余白の内側に収める', () => {
  for (const [w, h] of [[1640, 2000], [1640, 4000], [1640, 200]]) {
    const box = placeOnPage(w, h);
    assert.ok(Math.abs(box.width / box.height - w / h) < 1e-6);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= A4.width && box.y + box.height <= A4.height);
  }
});

test('ページがなければエラーにする', () => {
  assert.throws(() => buildPdf([], 'a'), RangeError);
});
