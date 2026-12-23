// 合成した「長いメモ」と、そのスクリーンショットを作るテスト用ヘルパー
export const WIDTH = 400;
export const SHOT_HEIGHT = 600;
export const CHROME_TOP = 40;
export const CHROME_BOTTOM = 30;
export const LINE_PITCH = 50;
export const INK_HEIGHT = 24;

export function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function createPixels(width, height, value) {
  const data = new Uint8ClampedArray(width * height * 4).fill(value);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { data, width, height };
}

export function fillRect(image, x, y, w, h, value) {
  for (let row = Math.max(0, y); row < Math.min(image.height, y + h); row += 1) {
    for (let col = Math.max(0, x); col < Math.min(image.width, x + w); col += 1) {
      const at = (row * image.width + col) * 4;
      image.data[at] = value;
      image.data[at + 1] = value;
      image.data[at + 2] = value;
    }
  }
}

export function makeNote({ height = 1800, seed = 7, ruled = false, grid = false, bg = 255, ink = 20, text = true } = {}) {
  const note = createPixels(WIDTH, height, bg);
  const line = bg > 128 ? bg - 40 : bg + 40;
  if (ruled || grid) for (let y = 45; y < height; y += LINE_PITCH) fillRect(note, 0, y, WIDTH, 1, line);
  if (grid) for (let x = 25; x < WIDTH; x += 50) fillRect(note, x, 0, 1, height, line);
  if (!text) return note;
  const next = random(seed);
  for (let y = 10; y + INK_HEIGHT < height; y += LINE_PITCH) {
    for (let x = 20; x < WIDTH - 40; x += 14) {
      if (next() < 0.3) continue;
      const shade = ink + Math.floor(next() * 40) * (bg > 128 ? 1 : -1);
      fillRect(note, x + Math.floor(next() * 10), y + Math.floor(next() * 14), 3 + Math.floor(next() * 8), 3 + Math.floor(next() * 7), shade);
    }
  }
  return note;
}

export function takeShot(note, scrollY) {
  const shot = createPixels(WIDTH, SHOT_HEIGHT, 255);
  const from = scrollY * WIDTH * 4;
  shot.data.set(note.data.subarray(from, from + SHOT_HEIGHT * WIDTH * 4));
  fillRect(shot, 0, 0, WIDTH, CHROME_TOP, 240);
  fillRect(shot, 20, 12, 60, 14, 90);
  fillRect(shot, 0, SHOT_HEIGHT - CHROME_BOTTOM, WIDTH, CHROME_BOTTOM, 225);
  fillRect(shot, 150, SHOT_HEIGHT - 20, 100, 8, 60);
  return shot;
}
