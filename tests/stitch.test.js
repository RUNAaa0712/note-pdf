import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeImage } from '../core/analyze.js';
import { findOffset, detectInsets, planJoins, orderByContent, composeSegments, maxOffset } from '../core/stitch.js';
import { makeNote, takeShot, fillRect, SHOT_HEIGHT, CHROME_TOP, CHROME_BOTTOM, WIDTH } from './helpers.js';

const shotsAt = (note, positions) => positions.map((y) => analyzeImage(takeShot(note, y)));

for (const options of [{}, { ruled: true }, { grid: true }, { bg: 28, ink: 240 }]) {
  test(`スクロール量を1ピクセル単位で当てる ${JSON.stringify(options)}`, () => {
    const note = makeNote(options);
    for (const scroll of [37, 150, 263, 350]) {
      const [a, b] = shotsAt(note, [100, 100 + scroll]);
      assert.equal(findOffset(a, b)?.offset, scroll);
    }
  });
}

test('重なりのない2枚は「不明」にする', () => {
  const [a, b] = shotsAt(makeNote(), [0, 900]);
  assert.equal(findOffset(a, b), null);
});

test('罫線だけの画面は勝手につながない', () => {
  const [a, b] = shotsAt(makeNote({ ruled: true, text: false }), [0, 200]);
  assert.equal(findOffset(a, b), null);
});

test('大きさの違う画像はつながない', () => {
  const [a] = shotsAt(makeNote(), [0]);
  const b = analyzeImage(makeNote({ height: 300 }));
  assert.equal(findOffset(a, b), null);
});

test('上下のメニューの高さを検出する', () => {
  const [a, b] = shotsAt(makeNote(), [0, 200]);
  assert.deepEqual(detectInsets([{ a, b, offset: 200 }]), { top: CHROME_TOP, bottom: CHROME_BOTTOM });
});

test('同じ画面を2回撮ったものは重複とする', () => {
  const [a, b] = shotsAt(makeNote(), [100, 100]);
  assert.equal(planJoins([a, b])[0].type, 'duplicate');
});

test('順番が入れ替わっていても内容から並べ直す', () => {
  const shots = shotsAt(makeNote(), [600, 0, 300]);
  assert.deepEqual(orderByContent(shots), [1, 2, 0]);
});

test('つながらない画像が混ざるときは並べ替えない', () => {
  const note = makeNote({ height: 3000 });
  assert.equal(orderByContent(shotsAt(note, [0, 2200])), null);
});

test('つないだ結果は元のメモと行単位で一致し、メニューを含まない', () => {
  const note = makeNote();
  const positions = [0, 280, 610, 900];
  const pixels = positions.map((y) => takeShot(note, y));
  const shots = pixels.map(analyzeImage);
  const joins = planJoins(shots);
  assert.ok(joins.every((join) => join.type === 'overlap'));
  const insets = detectInsets(joins.map((join, i) => ({ a: shots[i], b: shots[i + 1], offset: join.offset })));
  const segments = composeSegments(shots, joins, insets, insets);
  let row = CHROME_TOP;
  for (const segment of segments) {
    assert.equal(segment.destY, row - CHROME_TOP);
    const source = pixels[segment.index].data;
    const from = segment.srcY * WIDTH * 4;
    const actual = source.subarray(from, from + segment.height * WIDTH * 4);
    const expected = note.data.subarray(row * WIDTH * 4, (row + segment.height) * WIDTH * 4);
    assert.equal(Buffer.compare(Buffer.from(actual), Buffer.from(expected)), 0);
    row += segment.height;
  }
  assert.equal(row, 900 + SHOT_HEIGHT - CHROME_BOTTOM);
});

test('重なりなしの連結では両方の画像をすべて残す', () => {
  const [a, b] = shotsAt(makeNote(), [0, 900]);
  const insets = { top: 40, bottom: 30 };
  const segments = composeSegments([a, b], [{ type: 'append' }], insets, insets);
  assert.deepEqual(segments.map((s) => s.height), [530, 530]);
});

test('手動のずれ量は重なりが残る範囲に収める', () => {
  assert.equal(maxOffset(600, { top: 40, bottom: 30 }), 530);
});

test('1画面分スクロールして、わずかしか重ならない2枚もつなぐ', () => {
  const [a, b] = shotsAt(makeNote(), [0, 465]);
  assert.equal(findOffset(a, b)?.offset, 465);
  assert.deepEqual(detectInsets([{ a, b, offset: 465 }]), { top: CHROME_TOP, bottom: CHROME_BOTTOM });
});

test('右下の角に固定表示される印もメニューとして切り落とす', () => {
  const note = makeNote();
  const shots = [0, 300].map((y) => {
    const image = makeNote({ height: SHOT_HEIGHT, text: false });
    image.data.set(note.data.subarray(y * WIDTH * 4, (y + SHOT_HEIGHT) * WIDTH * 4));
    fillRect(image, WIDTH - 14, SHOT_HEIGHT - 12, 6, 8, 90);
    return analyzeImage(image);
  });
  assert.equal(findOffset(...shots)?.offset, 300);
  const { bottom } = detectInsets([{ a: shots[0], b: shots[1], offset: 300 }]);
  assert.ok(bottom >= 12 && bottom <= 20, `bottom=${bottom}`);
});

test('表の縦線のように続く内容はメニューとみなさない', () => {
  const note = makeNote();
  fillRect(note, 200, 0, 2, 1000, 20);
  const [a, b] = shotsAt(note, [100, 400]);
  assert.deepEqual(detectInsets([{ a, b, offset: 300 }]), { top: CHROME_TOP, bottom: CHROME_BOTTOM });
});
