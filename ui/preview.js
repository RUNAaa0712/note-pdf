// つないだメモのプレビューと、指で動かせる区切り線。
import { renderRange, releaseCanvas } from './images.js';
import { isBlankAt, toPages } from '../core/paginate.js';

const PREVIEW_WIDTH = 1000;
const KEY_STEP = 0.01;

const percent = (y, total) => `${(y / total) * 100}%`;

function element(tag, className, text, top) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  node.style.top = top;
  return node;
}

let observer;
export function clearStrip(strip) {
  observer?.disconnect();
  strip.querySelectorAll('canvas').forEach(releaseCanvas);
  strip.replaceChildren();
}

export function renderStrip(strip, { shots, doc, whiten, gray, isCurrent, onError }) {
  clearStrip(strip);
  const pending = new Set();
  let drawing = false;
  async function drain() {
    if (drawing) return;
    drawing = true;
    while (pending.size && isCurrent()) {
      const [slot] = pending;
      pending.delete(slot);
      const segment = doc.segments[Number(slot.dataset.index)];
      try {
        const canvas = await renderRange({ shots, segments: [segment], width: doc.width,
          top: segment.destY, height: segment.height, whiten, gray, maxWidth: PREVIEW_WIDTH });
        if (isCurrent() && slot.visible) slot.replaceChildren(canvas);
        else releaseCanvas(canvas);
      } catch (error) {
        if (isCurrent()) onError('プレビューを描けませんでした。画像を減らしてください。', error);
      }
    }
    drawing = false;
  }
  observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      target.visible = isIntersecting;
      if (isIntersecting) pending.add(target);
      else {
        pending.delete(target);
        target.querySelectorAll('canvas').forEach(releaseCanvas);
        target.replaceChildren();
      }
    }
    drain();
  }, { rootMargin: '700px' });
  doc.segments.forEach((segment, i) => {
    const slot = document.createElement('div');
    slot.dataset.index = i;
    slot.style.aspectRatio = `${doc.width} / ${segment.height}`;
    strip.append(slot);
    observer.observe(slot);
  });
}

const cutLabel = (clean) => (clean ? '↕ ここで区切る' : '↕ 文字に重なっています');

function makeCut(strip, doc, cut, index, onMove) {
  const total = doc.ink.length;
  const node = element('div', 'cut', '', percent(cut.y, total));
  const label = document.createElement('span');
  node.append(label);
  node.tabIndex = 0;
  node.setAttribute('role', 'slider');
  node.setAttribute('aria-orientation', 'vertical');
  node.setAttribute('aria-label', `${index + 1}ページ目の終わり`);
  node.setAttribute('aria-valuemin', '0');
  node.setAttribute('aria-valuemax', String(total));

  const show = (y, clean) => {
    node.style.top = percent(y, total);
    node.classList.toggle('overlaps', !clean);
    label.textContent = cutLabel(clean);
    node.setAttribute('aria-valuenow', String(Math.round(y)));
    node.setAttribute('aria-valuetext', cutLabel(clean).slice(2));
  };
  show(cut.y, cut.clean);

  let drag = null;
  node.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    node.setPointerCapture(event.pointerId);
    drag = { startY: event.pageY, y: cut.y };
  });
  node.addEventListener('pointermove', (event) => {
    if (!drag || !event.isPrimary) return;
    const moved = cut.y + ((event.pageY - drag.startY) * total) / strip.clientHeight;
    const y = Math.round(Math.min(total - 1, Math.max(0, moved)));
    drag = { ...drag, y };
    show(y, isBlankAt(doc.ink, y));
  });
  node.addEventListener('pointerup', () => {
    const y = drag?.y;
    drag = null;
    if (y !== undefined && y !== cut.y) onMove(index, y);
  });
  node.addEventListener('pointercancel', () => {
    drag = null;
    show(cut.y, cut.clean);
  });
  node.addEventListener('keydown', (event) => {
    const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    onMove(index, cut.y + direction * Math.round(doc.pageHeight * KEY_STEP));
  });
  return node;
}

function makeJoinChips(doc, joins, onJoin) {
  return doc.segments.slice(1).flatMap((segment) => {
    const index = segment.index - 1;
    const join = joins[index];
    if (join.type === 'append' && !join.canAlign) return [];
    const isUnknown = join.type === 'unknown';
    const chip = element('button', `join-chip${isUnknown ? ' unknown' : ''}`,
      isUnknown ? 'つなぎ目を確認' : 'つなぎ目', percent(segment.destY, doc.ink.length));
    chip.addEventListener('click', () => onJoin(index));
    return [chip];
  });
}

/** 区切り線・ページ番号・つなぎ目のボタンだけを置き直す */
export function renderMarks(strip, { doc, joins, cuts, onMove, onJoin }) {
  strip.querySelectorAll('.cut, .page-badge, .join-chip').forEach((node) => node.remove());
  const pages = toPages(doc.ink, cuts, doc.pageHeight);
  const badges = pages.map((page, i) => element('div', 'page-badge',
    `${i + 1} / ${pages.length}${page.shrunk ? '（縮小して収めます）' : ''}`, percent(page.top, doc.ink.length)));
  const lines = cuts.map((cut, i) => makeCut(strip, doc, cut, i, onMove));
  strip.append(...badges, ...makeJoinChips(doc, joins, onJoin), ...lines);
}
