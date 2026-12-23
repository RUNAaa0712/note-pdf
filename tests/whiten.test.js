import test from 'node:test';
import assert from 'node:assert/strict';
import { whitenPixels } from '../core/whiten.js';

const convert = (rgb, background = 0) => {
  const data = Uint8ClampedArray.of(...rgb, 255);
  whitenPixels(data, background);
  return [...data.subarray(0, 3)];
};
const luminance = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;

test('暗い背景は白に、白い文字は黒になる', () => {
  assert.deepEqual(convert([0, 0, 0]), [255, 255, 255]);
  assert.deepEqual(convert([28, 28, 28], 28), [255, 255, 255]);
  assert.deepEqual(convert([255, 255, 255]), [0, 0, 0]);
});

test('黄・青・赤・緑の文字は、色味を保って白地でも読める濃さになる', () => {
  for (const color of [[200, 160, 40], [50, 100, 220], [190, 30, 30], [70, 170, 80]]) {
    const result = convert(color);
    assert.ok(luminance(result) < 150, `${color} → ${result}`);
    assert.equal(result.indexOf(Math.max(...result)), color.indexOf(Math.max(...color)));
  }
});
