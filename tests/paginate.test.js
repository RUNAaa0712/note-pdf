import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInkProfile, paginate, moveCut, contentEnd, toPages, pageHeightFor, isBlankAt } from '../core/paginate.js';

const profile = (height, inkRanges) => {
  const ink = new Float32Array(height);
  inkRanges.forEach(([from, to]) => ink.fill(10, from, to));
  return ink;
};

test('文字に重ならない位置で区切る', () => {
  const ink = profile(2500, Array.from({ length: 50 }, (_, i) => [i * 50, i * 50 + 35]));
  const cuts = paginate(ink, 1000);
  assert.ok(cuts.length >= 2);
  cuts.forEach((cut) => {
    assert.ok(cut.clean);
    assert.equal(ink[cut.y], 0);
  });
});

test('行間より段落の広い余白を優先する', () => {
  const lines = Array.from({ length: 40 }, (_, i) => [i * 50 + (i >= 17 ? 80 : 0), i * 50 + 40 + (i >= 17 ? 80 : 0)]);
  const [first] = paginate(profile(2100, lines), 1000);
  assert.ok(first.y > 840 && first.y < 930, `y=${first.y}`);
});

test('余白がなければ影響の少ない行で区切って警告する', () => {
  const ink = new Float32Array(1500).fill(50);
  ink[900] = 3;
  const [first] = paginate(ink, 1000);
  assert.deepEqual(first, { y: 900, clean: false });
});

test('1ページに収まるメモは区切らない', () => {
  assert.deepEqual(paginate(profile(900, [[0, 500]]), 1000), []);
});

test('末尾の空白だけのページは作らない', () => {
  assert.deepEqual(paginate(profile(3000, [[0, 700]]), 1000), []);
});

test('どのページもA4の高さを超えない', () => {
  const cuts = paginate(new Float32Array(7000).fill(20), 1000);
  const edges = [0, ...cuts.map((c) => c.y), 7000];
  edges.slice(1).forEach((y, i) => assert.ok(y - edges[i] <= 1000));
});

test('区切りを動かすと近くの余白に吸着し、以降を計算し直す', () => {
  const ink = profile(3000, Array.from({ length: 60 }, (_, i) => [i * 50, i * 50 + 35]));
  const cuts = paginate(ink, 1000);
  const moved = moveCut(ink, 1000, cuts, 0, 703);
  assert.ok(moved[0].clean);
  assert.ok(Math.abs(moved[0].y - 703) <= 25);
  assert.ok(moved[1].y - moved[0].y <= 1000);
  assert.notEqual(moved, cuts);
});

test('A4より少し長いページは縮小して収められる', () => {
  const ink = new Float32Array(3000).fill(20);
  const moved = moveCut(ink, 1000, paginate(ink, 1000), 0, 1300);
  assert.equal(moved[0].y, 1300);
  const [page] = toPages(ink, moved, 1000);
  assert.ok(page.shrunk);
});

test('区切りは前の区切りを追い越せない', () => {
  const ink = new Float32Array(3000).fill(20);
  const cuts = paginate(ink, 1000);
  const moved = moveCut(ink, 1000, cuts, 1, 10);
  assert.ok(moved[1].y > moved[0].y);
});

test('連結した画像のインク量を並べる', () => {
  const analyses = [{ rowInk: Float32Array.of(1, 2, 3) }, { rowInk: Float32Array.of(4, 5, 6) }];
  const segments = [{ index: 0, srcY: 1, height: 2, destY: 0 }, { index: 1, srcY: 0, height: 1, destY: 2 }];
  assert.deepEqual([...buildInkProfile(segments, analyses)], [2, 3, 4]);
});

test('内容の終わりと空白の判定、A4比率の高さ', () => {
  const ink = profile(1000, [[100, 200]]);
  assert.ok(contentEnd(ink) >= 200 && contentEnd(ink) < 300);
  assert.equal(contentEnd(new Float32Array(50)), 50);
  assert.ok(isBlankAt(ink, 50));
  assert.ok(!isBlankAt(ink, 150));
  assert.ok(Math.abs(pageHeightFor(1640) / 1640 - 281 / 194) < 0.01);
});

test('最後のページは余白を足してもA4を超えず、縮小されない', () => {
  const ink = profile(3000, [[0, 995]]);
  const [page, ...rest] = toPages(ink, paginate(ink, 1000), 1000);
  assert.deepEqual(rest, []);
  assert.deepEqual(page, { top: 0, height: 1000, shrunk: false });
});

test('区切りを文字の終わりより下へ動かすと前のページとまとまる', () => {
  const ink = profile(1400, [[0, 1200]]);
  const cuts = paginate(ink, 1000);
  assert.equal(cuts.length, 1);
  assert.deepEqual(moveCut(ink, 1000, cuts, 0, 1300), []);
});
