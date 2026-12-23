import { runJob } from './jobs.js';
// 画像の読み込みと描画。元画像はBlobのまま持ち、必要なときだけ展開する。
import { analyzeImage, SCROLLBAR_RATIO } from '../core/analyze.js';
import { whitenPixels } from '../core/whiten.js';

const THUMB_WIDTH = 280;
export const LIGHT_PAPER = '#ffffff';
export const DARK_PAPER = '#1c1c1e';
const MAX_CANVAS_AREA = 16_000_000; // iPadのSafariで安全に扱える大きさ

export function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function releaseCanvas(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('画像を変換できませんでした'))), type, quality);
  });
}

function readPixels(bitmap, paper) {
  const canvas = createCanvas(bitmap.width, bitmap.height);
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = paper;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } finally { releaseCanvas(canvas); }
}

// 透明な背景に白いペンで書かれた手書きは、白い紙に置くと消えてしまう
async function analyzeOnPaper(bitmap, signal) {
  const read = paper => runJob({ pixels: readPixels(bitmap, paper) }, signal,
    () => analyzeImage(readPixels(bitmap, paper)));
  const light = await read(LIGHT_PAPER);
  if (light.rowInk.some((ink) => ink > 0)) return { ...light, paper: LIGHT_PAPER };
  const dark = await read(DARK_PAPER);
  const isVisibleOnDark = dark.rowInk.some((ink) => ink > 0);
  return isVisibleOnDark ? { ...dark, paper: DARK_PAPER } : { ...light, paper: LIGHT_PAPER };
}

async function makeThumbnail(bitmap, paper) {
  const scale = Math.min(1, THUMB_WIDTH / bitmap.width);
  const canvas = createCanvas(bitmap.width * scale, bitmap.height * scale);
  try {
    const context = canvas.getContext('2d');
    context.fillStyle = paper;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    releaseCanvas(canvas);
  }
}

export async function loadImage(blob, isClip, signal) {
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width * bitmap.height > MAX_CANVAS_AREA) throw new RangeError('画像が大きすぎます');
    const analysis = await analyzeOnPaper(bitmap, signal);
    const thumbUrl = await makeThumbnail(bitmap, analysis.paper);
    return { ...analysis, id: crypto.randomUUID(), blob, isClip, thumbUrl };
  } finally {
    bitmap.close();
  }
}

function whitenArea(context, background, x, y, width, height) {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const pixels = context.getImageData(left, top, Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(y + height) - top));
  whitenPixels(pixels.data, background);
  context.putImageData(pixels, left, top);
}

function hideScrollbar(context, shot, boxTop, firstRow, rows, scale) {
  if (!shot.scrollbar || shot.isClip) return;
  const top = Math.max(0, shot.scrollbar.top - firstRow);
  const bottom = Math.min(rows, shot.scrollbar.bottom - firstRow);
  if (bottom <= top) return;
  const width = shot.width * SCROLLBAR_RATIO;
  context.fillStyle = `rgb(${shot.background} ${shot.background} ${shot.background})`;
  context.fillRect((shot.width - width) * scale, boxTop + top * scale, width * scale, (bottom - top) * scale);
}

/** 長い文書のtopからheight行分を、最大maxWidthの幅でキャンバスに描く */
export async function renderRange({ shots, segments, width, top, height, whiten, gray, maxWidth = Infinity }) {
  const scale = Math.min(1, maxWidth / width, Math.sqrt(MAX_CANVAS_AREA / (width * height)));
  const canvas = createCanvas(width * scale, height * scale);
  try {
    const context = canvas.getContext('2d', { willReadFrequently: whiten || gray });
    context.fillStyle = LIGHT_PAPER;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const segment of segments) {
      const from = Math.max(top, segment.destY);
      const to = Math.min(top + height, segment.destY + segment.height);
      if (to <= from) continue;
      const shot = shots[segment.index];
      const bitmap = await createImageBitmap(shot.blob);
      const box = [0, (from - top) * scale, shot.width * scale, (to - from) * scale];
      context.fillStyle = shot.paper;
      context.fillRect(...box);
      const firstRow = segment.srcY + from - segment.destY;
      try {
        const ratio = bitmap.height / shot.height;
        context.drawImage(bitmap, 0, firstRow * ratio, bitmap.width, (to - from) * ratio, ...box);
      } finally {
        bitmap.close();
      }
      hideScrollbar(context, shot, box[1], firstRow, to - from, scale);
      if (whiten && shot.isDark) whitenArea(context, shot.background, ...box);
    }
    if (gray) {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const d = pixels.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = d[i+1] = d[i+2] = (77*d[i] + 150*d[i+1] + 29*d[i+2]) >> 8;
      }
      context.putImageData(pixels, 0, 0);
    }
    return canvas;
  } catch (error) {
    releaseCanvas(canvas);
    throw error;
  }
}
