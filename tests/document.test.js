import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeImage } from '../core/analyze.js';
import { createJoinPlanner, buildDocument, pairKey, safeFileName } from '../core/document.js';
import { makeNote, takeShot, CHROME_TOP, CHROME_BOTTOM, SHOT_HEIGHT, WIDTH } from './helpers.js';

const shot = (id, note, y) => ({ ...analyzeImage(takeShot(note, y)), id, isClip: false });

test('撮影した画像からページ分割前の文書を組み立てる', () => {
  const note = makeNote();
  const shots = [shot('a', note, 0), shot('b', note, 300)];
  const doc = buildDocument(shots, createJoinPlanner()(shots, {}), null);
  assert.deepEqual(doc.insets, { top: CHROME_TOP, bottom: CHROME_BOTTOM });
  assert.equal(doc.width, WIDTH);
  assert.equal(doc.ink.length, 300 + SHOT_HEIGHT - CHROME_TOP - CHROME_BOTTOM);
});

test('手動で決めたつなぎ方を自動判定より優先する', () => {
  const note = makeNote();
  const shots = [shot('a', note, 0), shot('b', note, 300)];
  const joins = createJoinPlanner()(shots, { [pairKey('a', 'b')]: { type: 'append' } });
  assert.deepEqual(joins, [{ type: 'append' }]);
});

test('貼り付けた手書きは重なりを探さず、切り落としもしない', () => {
  const clip = { ...analyzeImage(makeNote({ height: 200 })), id: 'c', isClip: true };
  const shots = [clip, { ...clip, id: 'd' }];
  const joins = createJoinPlanner()(shots, {});
  assert.deepEqual(joins, [{ type: 'append' }]);
  assert.equal(buildDocument(shots, joins, { top: 30, bottom: 30 }).ink.length, 400);
});

test('ファイル名に使えない文字を置き換える', () => {
  assert.equal(safeFileName(' 数学/第3回: 微分 '), '数学_第3回_ 微分');
  assert.equal(safeFileName('   '), '授業メモ');
});

test('手で合わせたつなぎ目からはメニューの高さを推定しない', () => {
  const note = makeNote();
  const shots = [shot('a', note, 0), shot('b', note, 300)];
  const doc = buildDocument(shots, [{ type: 'overlap', offset: 303, isManual: true }], null);
  assert.deepEqual(doc.insets, { top: 0, bottom: 0 });
});

test('つなぎ目を微調整しても、検出済みのメニューの高さを保つ', () => {
  const note = makeNote();
  const shots = [shot('a', note, 0), shot('b', note, 300)];
  const manual = { [pairKey('a', 'b')]: { type: 'overlap', offset: 302, isManual: true } };
  const doc = buildDocument(shots, createJoinPlanner()(shots, manual), null);
  assert.deepEqual(doc.insets, { top: CHROME_TOP, bottom: CHROME_BOTTOM });
});

test('自動判定と大きく違う位置に直したら、自動判定の結果は使わない', () => {
  const note = makeNote();
  const shots = [shot('a', note, 0), shot('b', note, 300)];
  const manual = { [pairKey('a', 'b')]: { type: 'overlap', offset: 200, isManual: true } };
  const doc = buildDocument(shots, createJoinPlanner()(shots, manual), null);
  assert.deepEqual(doc.insets, { top: 0, bottom: 0 });
});
