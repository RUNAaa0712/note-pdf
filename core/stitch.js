// スクリーンショット同士の重なりを見つけ、1本の長いメモとして並べる。
import { BINS } from './analyze.js';

// メニューやペンのパレットが写りうる範囲
const CHROME_TOP_LIMIT = 0.13;
const CHROME_BOTTOM_LIMIT = 0.15;
const CHROME_PADDING = 0.007; // メニューの影やぼかしの分だけ余分に照合から外す
const CHROME_EDGE_LIMIT = 0.03;
const STATIC_RUN = 4;
const STATIC_INK = 1;
const STATIC_TOLERANCE = 0.5;
const COARSE = 4; // 粗い照合でまとめる行数
const COARSE_CANDIDATES = 12;
const MIN_OVERLAP = 0.015;
const MIN_INK_ROWS = 8;
const FEW_INK_ROWS = 100; // 手がかりがこれより少ないときは、より厳密な一致を求める
const STRICT_MISMATCH = 0.06;
const MAX_MISMATCH = 0.12; // 0=完全一致、1=無関係
const RIVAL_MARGIN = 0.12; // 2番目の候補とこれだけ差がなければ「不明」とする
const RIVAL_DISTANCE = 3;
const CHROME_DIFFERENCE = 6;
const DUPLICATE_OFFSET = 2;
const USED_BINS = BINS - 2; // 右端はスクロールバーが写るので除く

const reduced = new WeakMap();
function shrinkRows(bins, height) {
  if (reduced.has(bins)) return reduced.get(bins);
  const rows = Math.floor(height / COARSE);
  const out = new Float32Array(rows * BINS);
  for (let y = 0; y < rows * COARSE; y += 1) {
    const to = Math.floor(y / COARSE) * BINS;
    for (let b = 0; b < BINS; b += 1) out[to + b] += bins[y * BINS + b] / COARSE;
  }
  reduced.set(bins, out);
  return out;
}

// 2枚の同じ場所に同じものが写っている行。スクロールしても動かないメニューの手がかりになる
function isStaticRow(a, b, y, includeEdge) {
  for (let bin = 0; bin < USED_BINS; bin += 1) {
    const value = a.rawBins[y * BINS + bin];
    const isVisible = Math.abs(value - a.background) > CHROME_DIFFERENCE;
    if (isVisible && Math.abs(value - b.rawBins[y * BINS + bin]) < STATIC_TOLERANCE) return true;
  }
  if (!includeEdge) return false;
  // 右端はスクロールバーの明るさが混ざるので、それを除いたインク量で比べる
  for (let bin = USED_BINS; bin < BINS; bin += 1) {
    const ink = a.inkBins[y * BINS + bin];
    if (ink > STATIC_INK && Math.abs(ink - b.inkBins[y * BINS + bin]) < STATIC_TOLERANCE) return true;
  }
  return false;
}

/** 画面の端から見て、固定表示が最後に現れる位置。偶然の一致を除くため、連続した行だけを数える */
function staticDepth(limit, isChromeRow) {
  let depth = 0;
  let run = 0;
  for (let i = 0; i < limit; i += 1) {
    run = isChromeRow(i) ? run + 1 : 0;
    if (run >= STATIC_RUN) depth = i + 1;
  }
  return depth;
}

const findStaticEdges = (height, isChromeRow) => ({
  top: staticDepth(Math.floor(height * CHROME_TOP_LIMIT), isChromeRow),
  bottom: staticDepth(Math.floor(height * CHROME_BOTTOM_LIMIT), (i) => isChromeRow(height - 1 - i)),
});

function rowsToCompare(a, b) {
  const { height } = a;
  const { top, bottom } = findStaticEdges(height, (y) => isStaticRow(a, b, y, false));
  const padding = Math.ceil(height * CHROME_PADDING);
  return { from: top > 0 ? top + padding : 0, to: height - (bottom > 0 ? bottom + padding : 0) };
}

/** bをoffset行だけ下にずらしてaと重ねたときの食い違い */
function mismatchAt(a, b, rows, offset) {
  let difference = 0;
  let total = 0;
  let inkRows = 0;
  for (let y = rows.from; y < rows.to - offset; y += 1) {
    let rowTotal = 0;
    for (let bin = 0; bin < USED_BINS; bin += 1) {
      const va = a[(y + offset) * BINS + bin];
      const vb = b[y * BINS + bin];
      difference += Math.abs(va - vb);
      rowTotal += va + vb;
    }
    total += rowTotal;
    if (rowTotal > 0) inkRows += 1;
  }
  return { offset, inkRows, score: total > 0 ? difference / total : 1 };
}

function scan(a, b, rows, first, last, minInkRows) {
  const results = [];
  for (let offset = first; offset <= last; offset += 1) {
    const result = mismatchAt(a, b, rows, offset);
    if (result.inkRows >= minInkRows) results.push(result);
  }
  return results.sort((x, y) => x.score - y.score);
}

function distinct(sorted, distance, limit) {
  const picked = [];
  for (const item of sorted) {
    if (picked.length >= limit) break;
    if (picked.every((p) => Math.abs(p.offset - item.offset) > distance)) picked.push(item);
  }
  return picked;
}

// 同じ縦横比のスクリーンショットを共通の行座標で比較。描画時には原画像を使う。
export function normalizeShot(shot, width, height) {
  if (shot.isClip || shot.width === width || Math.abs(shot.height * width / shot.width - height) > 1) return shot;
  const ratio = height / shot.height;
  const resize = (values, stride) => {
    const out = new Float32Array(height * stride);
    for (let y = 0; y < height; y++) {
      const src = Math.floor(y / ratio) * stride;
      out.set(values.subarray(src, src + stride), y * stride);
    }
    return out;
  };
  const bar = shot.scrollbar;
  return { ...shot, normalized: true, width, height, rowInk: resize(shot.rowInk, 1),
    rawBins: resize(shot.rawBins, BINS), inkBins: resize(shot.inkBins, BINS),
    scrollbar: bar && { top: bar.top * ratio, bottom: bar.bottom * ratio } };
}

const isSameSize = (a, b) => a.width === b.width && a.height === b.height;

/** aからbまでのスクロール量。確信が持てなければnull */
export function findOffset(a, b) {
  if (!isSameSize(a, b)) return null;
  const { height } = a;
  const rows = rowsToCompare(a, b);
  const coarseRows = { from: Math.ceil(rows.from / COARSE), to: Math.floor(rows.to / COARSE) };
  const largest = rows.to - rows.from - Math.floor(height * MIN_OVERLAP);
  const coarse = scan(
    shrinkRows(a.inkBins, height), shrinkRows(b.inkBins, height),
    coarseRows, 0, Math.floor(largest / COARSE), MIN_INK_ROWS / COARSE,
  );
  if (!coarse.length) return null;
  // 粗探索で既に大差がついた候補を再走査しない。
  const shortlist = coarse.filter(candidate => candidate.score <= coarse[0].score + 0.45);
  const refined = distinct(shortlist, 2, COARSE_CANDIDATES).flatMap(({ offset }) => scan(
    a.inkBins, b.inkBins, rows,
    Math.max(0, (offset - 1) * COARSE), Math.min(largest, (offset + 2) * COARSE), MIN_INK_ROWS,
  )).sort((x, y) => x.score - y.score);
  const [best, rival] = distinct(refined, RIVAL_DISTANCE, 2);
  if (!best || best.score > (best.inkRows < FEW_INK_ROWS ? STRICT_MISMATCH : MAX_MISMATCH)) return null;
  if (rival && rival.score - best.score < RIVAL_MARGIN) return null;
  // 一様な塗り・一本の縦線だけでは位置を特定できない。
  const patterns = new Set();
  for (let y = rows.from; y < rows.to - best.offset && patterns.size < 4; y++) {
    let pattern = 0;
    for (let k = 0; k < USED_BINS; k++) {
      if (b.inkBins[y * BINS + k] > 0) pattern += 2 ** k;
    }
    if (pattern) patterns.add(pattern);
  }
  if (patterns.size < 4 || (best.inkRows < 12 && best.score > 0.015)) return null;
  // 全体の一致度が高くても、一方にしかない筆跡が続く場合は手動確認。
  if (best.score > 0) {
    let run = 0;
    for (let y = rows.from; y < rows.to - best.offset; y++) {
      let missing = false;
      for (let k = 0; k < USED_BINS; k++) {
        const x = a.inkBins[(y + best.offset) * BINS + k];
        const z = b.inkBins[y * BINS + k];
        if (Math.max(x, z) <= 12 || Math.min(x, z) >= 1) continue;
        // 解像度の違いで区画の境界がずれた場合は隣も照合する。
        if (a.normalized || b.normalized) {
          const other = x > z ? b : a;
          const at = (x > z ? y : y + best.offset) * BINS + k;
          if ((k && other.inkBins[at-1] > 0) || other.inkBins[at+1] > 0) continue;
        }
        missing = true;
      }
      run = missing ? run + 1 : 0;
      if (run >= 4) return null;
    }
  }
  return { offset: best.offset, score: best.score };
}

/** 隣り合う画像のつなぎ方を決める。unknownは利用者の確認が必要 */
export function planJoins(shots) {
  return shots.slice(1).map((shot, i) => {
    const found = findOffset(shots[i], shot);
    if (!found) return { type: 'unknown' };
    return { type: found.offset <= DUPLICATE_OFFSET ? 'duplicate' : 'overlap', offset: found.offset };
  });
}

/** 全画像が重なりでつながる場合だけ、上からの順番を返す */
export function orderByContent(shots) {
  if (shots.length === 0) return null;
  const positions = new Map([[0, 0]]);
  const queue = [0];
  while (queue.length > 0) {
    const current = queue.shift();
    shots.forEach((shot, other) => {
      if (positions.has(other)) return;
      const down = findOffset(shots[current], shot);
      const up = down ? null : findOffset(shot, shots[current]);
      if (!down && !up) return;
      positions.set(other, positions.get(current) + (down ? down.offset : -up.offset));
      queue.push(other);
    });
  }
  if (positions.size < shots.length) return null;
  const order = [...positions.keys()].sort((x, y) => positions.get(x) - positions.get(y) || x - y);
  // 似た図などで誤って結び付いた場合は位置が矛盾するので、並べ替えをやめる
  const isConsistent = order.slice(1).every((shot, i) => {
    const distance = positions.get(shot) - positions.get(order[i]);
    const found = findOffset(shots[order[i]], shots[shot]);
    return found !== null && Math.abs(found.offset - distance) <= DUPLICATE_OFFSET;
  });
  return isConsistent ? order : null;
}

function rowsDiffer(a, b, rowA, rowB) {
  for (let bin = 0; bin < USED_BINS; bin += 1) {
    if (Math.abs(a.rawBins[rowA * BINS + bin] - b.rawBins[rowB * BINS + bin]) > CHROME_DIFFERENCE) return true;
  }
  return false;
}

function edgeDiffers(a, b, rowA, rowB) {
  for (let bin = USED_BINS; bin < BINS; bin += 1) {
    if (Math.abs(a.inkBins[rowA * BINS + bin] - b.inkBins[rowB * BINS + bin]) > STATIC_TOLERANCE) return true;
  }
  return false;
}

function insetsOfPair({ a, b, offset }) {
  const { height } = a;
  // 位置を合わせると一致する行は、表の縦線などの内容なのでメニューではない
  const isAligned = (rowA, rowB) => rowA < height && rowB >= 0
    && !rowsDiffer(a, b, rowA, rowB) && !edgeDiffers(a, b, rowA, rowB);
  const moves = (y) => isAligned(y + offset, y) || isAligned(y, y - offset);
  const edges = findStaticEdges(height, (y) => isStaticRow(a, b, y, true) && !moves(y));
  let { top, bottom } = edges;
  const edgeLimit = Math.floor(height * CHROME_EDGE_LIMIT);
  const differs = (y) => y >= 0 && y + offset < height && rowsDiffer(a, b, y + offset, y);
  while (top > 0 && top < edges.top + edgeLimit && differs(top)) top += 1;
  while (bottom > 0 && bottom < edges.bottom + edgeLimit && differs(height - bottom - 1 - offset)) bottom += 1;

  const topLimit = Math.floor(height * CHROME_TOP_LIMIT);
  const bottomLimit = Math.ceil(height * (1 - CHROME_BOTTOM_LIMIT));
  for (let y = 0; y + offset < height; y += 1) {
    if (!differs(y)) continue;
    if (y < topLimit && y + offset < bottomLimit) top = Math.max(top, y + 1);
    if (y + offset >= bottomLimit && y >= topLimit) bottom = Math.max(bottom, height - y - offset);
  }
  return { top, bottom };
}

/** 位置を合わせても食い違う上下の帯を、固定表示のメニューとみなす */
export function detectInsets(pairs) {
  return pairs.map(insetsOfPair).reduce(
    (max, inset) => ({ top: Math.max(max.top, inset.top), bottom: Math.max(max.bottom, inset.bottom) }),
    { top: 0, bottom: 0 },
  );
}

export const maxOffset = (height, insets) => height - insets.top - insets.bottom;

const seamRow = (height, insets, offset) => Math.round((height + insets.top - insets.bottom - offset) / 2);

/**
 * 各画像のどの範囲を縦に並べるかを決める。
 * insetsはメニューの高さ、trimは最初と最後(および重なりなしの連結部)で切り落とす高さ。
 */
export function composeSegments(shots, joins, insets, trim, automatic = false) {
  const none = { top: 0, bottom: 0 };
  const segments = [];
  // 連結の両側で必ず同じ行を境界にする。高さの違う手動ペアにも対応。
  const seams = joins.map((join, i) => {
    if (join.type !== 'overlap') return null;
    const room = Math.min(shots[i+1].height, shots[i].height - join.offset);
    const y = seamRow(shots[i].height, insets, join.offset);
    return Math.max(0, Math.min(room, y));
  });
  let destY = 0;
  shots.forEach((shot, index) => {
    const before = joins[index - 1];
    const after = joins[index];
    const edge = shot.isClip ? none : trim;
    const top = automatic && (before || after?.type !== 'overlap') ? 0 : edge.top;
    const bottom = automatic && (after || before?.type !== 'overlap') ? 0 : edge.bottom;
    const start = seams[index-1] ?? top;
    const end = after?.type === 'overlap'
      ? seams[index] + after.offset
      : shot.height - bottom;
    const height = Math.max(0, end - start);
    if (height === 0) throw new RangeError('画像全体が切り落とされます');
    segments.push({ index, srcY: start, height, destY });
    destY += height;
  });
  return segments;
}
