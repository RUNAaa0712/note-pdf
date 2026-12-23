import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeImage } from '../core/analyze.js';
import { makeNote, fillRect, WIDTH, INK_HEIGHT, LINE_PITCH } from './helpers.js';

test('文字の行だけをインクとして数え、行間は空白とみなす', () => {
  const result = analyzeImage(makeNote({ height: 300 }));
  assert.equal(result.rowInk[10 + INK_HEIGHT + 5], 0);
  assert.ok(result.rowInk.subarray(10, 10 + INK_HEIGHT).some((n) => n > 0));
});

test('罫線と方眼はインクに数えない', () => {
  const result = analyzeImage(makeNote({ height: 300, grid: true, text: false }));
  assert.ok(result.rowInk.every((n) => n === 0));
});

test('方眼の上の文字は検出し、行間は空白のままにする', () => {
  const result = analyzeImage(makeNote({ height: 300, grid: true }));
  assert.ok(result.rowInk.subarray(10, 34).some((n) => n > 0));
  assert.equal(result.rowInk[10 + LINE_PITCH - 8], 0);
});

test('明るい背景と暗い背景を判別する', () => {
  assert.equal(analyzeImage(makeNote({ height: 300 })).isDark, false);
  assert.equal(analyzeImage(makeNote({ height: 300, bg: 28, ink: 240 })).isDark, true);
});

test('大きさのない画像はエラーにする', () => {
  assert.throws(() => analyzeImage({ data: new Uint8ClampedArray(), width: 0, height: 0 }), RangeError);
});

test('右端に写ったスクロールバーは文字とみなさない', () => {
  const image = makeNote({ height: 300, text: false });
  fillRect(image, WIDTH - 4, 50, 3, 100, 120);
  const result = analyzeImage(image);
  assert.ok(result.rowInk.every((n) => n === 0));
  assert.deepEqual(result.scrollbar, { top: 50, bottom: 150 });
});

test('右端の短い線や罫線はスクロールバーとみなさない', () => {
  const image = makeNote({ height: 300, ruled: true });
  fillRect(image, WIDTH - 4, 50, 3, 8, 120);
  assert.equal(analyzeImage(image).scrollbar, null);
});

test('幅が区間数で割り切れなくても、無地の明るさは均一になる', () => {
  const { rawBins } = analyzeImage(makeNote({ height: 20, text: false }));
  assert.ok(rawBins.every((value) => Math.abs(value - 255) < 0.01));
});
