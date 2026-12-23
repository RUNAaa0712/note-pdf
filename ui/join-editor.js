// 自動でつなげなかった2枚を、重ねて見ながら手で合わせる。
import { maxOffset } from '../core/stitch.js';
import { DARK_PAPER, LIGHT_PAPER } from './images.js';

const VIEW_TOP = 0.35; // 上の画像はこの位置から下だけを見せる
const VIEW_HEIGHT = 0.75;
const CANVAS_WIDTH = 1200;
const DEFAULT_OFFSET = 0.6;

/** @returns {Promise<object|null>} 新しいつなぎ方。キャンセルならnull */
export async function editJoin(a, b, join, insets) {
  const dialog = document.querySelector('#join-dialog');
  const canvas = document.querySelector('#join-canvas');
  const range = document.querySelector('#join-range');
  const upper = await createImageBitmap(a.blob);
  let lower;
  try {
    lower = await createImageBitmap(b.blob);
  } catch (error) {
    upper.close();
    throw error;
  }
  const scale = Math.min(1, CANVAS_WIDTH / a.width);
  const viewTop = a.height * VIEW_TOP;
  const largest = Math.max(0, maxOffset(a.height, insets));
  canvas.width = a.width * scale;
  canvas.height = a.height * VIEW_HEIGHT * scale;
  const context = canvas.getContext('2d');
  const listeners = new AbortController();
  const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: listeners.signal });
  let offset = Math.min(largest, join.offset ?? Math.round(a.height * DEFAULT_OFFSET));

  const draw = () => {
    range.value = String(offset);
    context.globalAlpha = 1;
    context.fillStyle = a.isDark ? DARK_PAPER : LIGHT_PAPER;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(upper, 0, -viewTop * scale, a.width * scale, a.height * scale);
    context.globalAlpha = 0.5;
    context.drawImage(lower, 0, (offset - viewTop) * scale, b.width * scale, b.height * scale);
  };
  const setOffset = (value) => {
    offset = Math.round(Math.min(largest, Math.max(0, value)));
    draw();
  };

  range.max = String(largest);
  listen(range, 'input', () => setOffset(Number(range.value)));
  dialog.querySelectorAll('[data-step]').forEach((button) => {
    listen(button, 'click', () => setOffset(offset + Number(button.dataset.step)));
  });

  const zoom = dialog.querySelector('#zoom');
  zoom.setAttribute('aria-pressed', 'false');
  canvas.classList.remove('large-view');
  listen(zoom, 'click', () => {
    zoom.setAttribute('aria-pressed', String(canvas.classList.toggle('large-view')));
  });

  let drag = null;
  listen(canvas, 'pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    drag = { y: event.clientY, offset };
  });
  listen(canvas, 'pointermove', (event) => {
    if (!drag) return;
    const box = canvas.getBoundingClientRect();
    const shown = Math.min(box.width / canvas.width, box.height / canvas.height);
    setOffset(drag.offset + (event.clientY - drag.y) / (shown * scale));
  });
  ['pointerup', 'pointercancel'].forEach((type) => listen(canvas, type, () => { drag = null; }));

  try {
    draw();
    dialog.showModal();
  } catch (error) {
    listeners.abort();
    upper.close();
    lower.close();
    canvas.width = 0;
    throw error;
  }
  return new Promise((resolve) => {
    let result = null;
    dialog.querySelectorAll('[data-join]').forEach((button) => listen(button, 'click', () => {
      const choices = { overlap: { type: 'overlap', offset, isManual: true }, append: { type: 'append', canAlign: true } };
      result = choices[button.dataset.join] ?? null;
      dialog.close();
    }));
    listen(dialog, 'close', () => {
      listeners.abort();
      upper.close();
      lower.close();
      canvas.width = 0;
      resolve(result);
    });
  });
}
