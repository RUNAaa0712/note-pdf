// 画像・つなぎ方・切り落とし量から、1本の長い文書を組み立てる。
import { planJoins, detectInsets, composeSegments } from './stitch.js';
import { buildInkProfile, pageHeightFor } from './paginate.js';

const FINE_TUNE_ROWS = 8; // 手動の位置がこの範囲内なら、自動の照合も正しかったとみなす
const DEFAULT_NAME = '授業メモ';

export const pairKey = (a, b) => `${a}|${b}`;

/** 同じ組み合わせの照合を繰り返さないよう、結果を覚えておく関数を作る */
export function createJoinPlanner() {
  const known = new Map();
  const planPair = (a, b) => {
    if (a.isClip || b.isClip) return { type: 'append' };
    const key = pairKey(a.id, b.id);
    if (!known.has(key)) known.set(key, planJoins([a, b])[0]);
    return known.get(key);
  };
  const plan = (shots, manualJoins) => shots.slice(1).map((shot, i) => {
    const manual = manualJoins[pairKey(shots[i].id, shot.id)];
    if (manual?.type !== 'overlap') return manual ?? planPair(shots[i], shot);
    const { offset } = planPair(shots[i], shot);
    const isFineTuned = Math.abs(offset - manual.offset) <= FINE_TUNE_ROWS;
    return isFineTuned ? { ...manual, detectedOffset: offset } : manual;
  });
  plan.seed = (shots, joins) => joins.forEach((join, i) => {
    known.set(pairKey(shots[i].id, shots[i+1].id), join);
  });
  return plan;
}

// 手で合わせた位置は数ピクセルずれうるため、メニューの検出には使わない
function measureInsets(shots, joins) {
  const pairs = joins.flatMap((join, i) => {
    const offset = join.isManual ? join.detectedOffset : join.offset;
    return join.type === 'overlap' && offset !== undefined ? [{ a: shots[i], b: shots[i + 1], offset }] : [];
  });
  return detectInsets(pairs);
}

/** trimがnullなら、検出したメニューの高さで切り落とす */
export function buildDocument(shots, joins, trim, settings) {
  const insets = measureInsets(shots, joins);
  const segments = composeSegments(shots, joins, insets, trim ?? insets, trim == null);
  const width = Math.max(...shots.map((shot) => shot.width));
  return { insets, segments, width, ink: buildInkProfile(segments, shots), pageHeight: pageHeightFor(width, settings) };
}

export function safeFileName(name) {
  return name.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || DEFAULT_NAME;
}
