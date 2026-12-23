// 文字に重ならない余白を探し、A4に収まる長さで区切る。
import { paper } from './pdf.js';

const BLANK_INK = 0;
const MIN_FILL = 0.6; // ページの6割より上では区切らない
const WIDE_GAP = 0.04; // これ以上広い余白は同じ評価にする
const GAP_WEIGHT = 0.6;
const FILL_WEIGHT = 0.4;
const SNAP_RANGE = 0.025;
const MAX_SHRINK = 1.4; // 手動ではA4の1.4倍まで1ページに縮小できる
const MIN_PAGE = 0.05;
const END_PADDING = 0.02;

export const pageHeightFor = (width, settings) => {
  const { area } = paper(settings);
  return Math.max(1, Math.floor(width * area.height / area.width));
};

export function buildInkProfile(segments, analyses) {
  const total = segments.reduce((sum, s) => sum + s.height, 0);
  const ink = new Float32Array(total);
  segments.forEach(({ index, srcY, height, destY }) => {
    ink.set(analyses[index].rowInk.subarray(srcY, srcY + height), destY);
  });
  return ink;
}

export const isBlankAt = (ink, y) => !(ink[y] > BLANK_INK);

const lastInkRow = (ink) => ink.findLastIndex((_, y) => !isBlankAt(ink, y));

export function contentEnd(ink) {
  const last = lastInkRow(ink);
  if (last < 0) return ink.length;
  return Math.min(ink.length, last + 1 + Math.ceil(ink.length * END_PADDING));
}

function findGaps(ink, from, to) {
  const gaps = [];
  let start = -1;
  for (let y = from; y <= to; y += 1) {
    const isBlank = y < to && isBlankAt(ink, y);
    if (isBlank && start < 0) start = y;
    if (isBlank || start < 0) continue;
    gaps.push({ start, end: y });
    start = -1;
  }
  return gaps;
}

const gapCenter = ({ start, end }) => Math.floor((start + end) / 2);

function quietestRow(ink, from, to) {
  let best = to - 1;
  for (let y = to - 1; y >= from; y -= 1) if (ink[y] < ink[best]) best = y;
  return best;
}

function chooseCut(ink, pageStart, pageHeight) {
  const from = pageStart + Math.floor(pageHeight * MIN_FILL);
  const to = pageStart + pageHeight;
  const minGap = Math.max(2, Math.ceil(pageHeight * 0.004));
  const usable = gap => gap.end - gap.start >= minGap;
  const gaps = findGaps(ink, from, to).filter(usable);
  if (!gaps.length) {
    const prior = findGaps(ink, pageStart, from).filter(g => usable(g) && g.start > pageStart).at(-1);
    if (prior) return { y: gapCenter(prior), clean: true };
    const limit = pageStart + Math.floor(pageHeight * MAX_SHRINK);
    const next = findGaps(ink, to, Math.min(ink.length, limit)).find(usable);
    if (next) return { y: Math.min(next.start + minGap, gapCenter(next)), clean: true };
  }
  if (gaps.length === 0) return { y: quietestRow(ink, from, to), clean: false };
  const wide = pageHeight * WIDE_GAP;
  const score = (gap) => GAP_WEIGHT * Math.min(1, (gap.end - gap.start) / wide)
    + FILL_WEIGHT * ((gapCenter(gap) - from) / (to - from));
  const best = gaps.reduce((a, b) => (score(b) >= score(a) ? b : a));
  return { y: gapCenter(best), clean: true };
}

/** @returns {{y: number, clean: boolean}[]} cleanがfalseの区切りは文字に重なる */
export function paginate(ink, pageHeight, pageStart = 0) {
  if (!(pageHeight >= 1)) throw new RangeError('用紙の高さが足りません');
  const lastInk = lastInkRow(ink);
  const cuts = [];
  let start = pageStart;
  while (lastInk >= start + pageHeight) {
    const cut = chooseCut(ink, start, pageHeight);
    cut.y = Math.max(start + 1, cut.y);
    cuts.push(cut);
    start = cut.y;
  }
  return cuts;
}

function snap(ink, y, radius, low, high) {
  for (let distance = 0; distance <= radius; distance += 1) {
    for (const candidate of [y - distance, y + distance]) {
      if (candidate >= low && candidate <= high && isBlankAt(ink, candidate)) return { y: candidate, clean: true };
    }
  }
  return { y, clean: false };
}

/** 区切りを1本動かす。それより上は保ち、下は自動で計算し直す */
export function moveCut(ink, pageHeight, cuts, index, targetY) {
  const pageStart = index === 0 ? 0 : cuts[index - 1].y;
  const low = pageStart + Math.ceil(pageHeight * MIN_PAGE);
  const high = Math.min(ink.length - 1, pageStart + Math.floor(pageHeight * MAX_SHRINK));
  const target = Math.round(Math.min(high, Math.max(low, targetY)));
  if (target > lastInkRow(ink)) return cuts.slice(0, index);
  const moved = snap(ink, target, Math.floor(pageHeight * SNAP_RANGE), low, high);
  return [...cuts.slice(0, index), moved, ...paginate(ink, pageHeight, moved.y)];
}

export function toPages(ink, cuts, pageHeight) {
  const lastStart = cuts.at(-1)?.y ?? 0;
  const fits = lastInkRow(ink) < lastStart + pageHeight;
  const end = fits ? Math.min(contentEnd(ink), lastStart + pageHeight) : contentEnd(ink);
  const edges = [0, ...cuts.map((cut) => cut.y), end];
  const pages = edges.slice(1).map((bottom, i) => ({
    top: edges[i], height: bottom - edges[i], shrunk: bottom - edges[i] > pageHeight,
  }));
  const visible = pages.filter(p => ink.subarray(p.top, p.top + p.height).some(n => n > 0));
  return visible.length ? visible : pages.slice(0, 1);
}

// 末尾まで連続する図には後方の余白がない。最後の危険な区切りだけを
// 初回配置で外し、手動で追加・移動した区切りはそのまま扱う。
export function initialCuts(ink, pageHeight) {
  const cuts = paginate(ink, pageHeight);
  const start = cuts.at(-2)?.y ?? 0;
  if (cuts.length && !cuts.at(-1).clean && contentEnd(ink) - start <= Math.floor(pageHeight * MAX_SHRINK)) {
    cuts.pop();
  }
  return cuts;
}
