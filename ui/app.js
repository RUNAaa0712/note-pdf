import { createJoinPlanner, buildDocument, pairKey } from '../core/document.js';
import { paginate, moveCut, toPages } from '../core/paginate.js';
import { orderByContent } from '../core/stitch.js';
import { loadImage } from './images.js';
import { renderStrip, renderMarks } from './preview.js';
import { editJoin } from './join-editor.js';
import { createPages, showResult } from './export.js';

const LOW_RESOLUTION_WIDTH = 1000;
const EDGE_ROWS = 4;
const EMPTY = { shots: [], manualJoins: {}, joins: [], trim: null, whiten: true, doc: null, cuts: [], messages: [] };

const $ = (selector) => document.querySelector(selector);
const strip = $('#strip');
const planJoinsFor = createJoinPlanner();
const nextFrame = () => new Promise((resolve) => { setTimeout(resolve, 30); });

let state = EMPTY;
let renderId = 0;

function showError(message, error) {
  if (error) console.error(message, error);
  $('#error-text').textContent = message;
  $('#error').hidden = false;
}

async function withBusy(text, task) {
  $('#busy-text').textContent = text;
  $('#busy').hidden = false;
  await nextFrame();
  try {
    return await task();
  } catch (error) {
    showError('処理できませんでした。画像を減らすか、選び直してください。', error);
    return undefined;
  } finally {
    $('#busy').hidden = true;
  }
}

const setBusyText = (text) => {
  $('#busy-text').textContent = text;
  return nextFrame();
};

// ---- 画面の更新 ----

function notice(text, { info = false, button, onClick } = {}) {
  const node = document.createElement('div');
  node.className = `notice${info ? ' info' : ''}`;
  const label = document.createElement('span');
  label.textContent = text;
  node.append(label);
  if (button) {
    const action = document.createElement('button');
    action.textContent = button;
    action.addEventListener('click', onClick);
    node.append(action);
  }
  return node;
}

function scrollToMark(selector) {
  strip.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

const hasInkNear = (ink, from, to) => ink.subarray(from, to).some((value) => value > 1);

// 端に文字がかかっているなら、メニューに隠れて欠けている可能性がある
function edgeWarnings(ink) {
  return [
    ...(hasInkNear(ink, 0, EDGE_ROWS) ? ['先頭の文字が切れているかもしれません。メモを一番上まで戻した画面を追加すると直せます。'] : []),
    ...(hasInkNear(ink, ink.length - EDGE_ROWS, ink.length) ? ['末尾の文字が切れているかもしれません。続きの画面があれば追加してください。'] : []),
  ];
}

function renderNotices() {
  const { joins, cuts, doc, messages, shots } = state;
  const unknown = joins.findIndex((join) => join.type === 'unknown');
  const overlapping = cuts.filter((cut) => !cut.clean).length;
  const hasDetectedMenu = doc.insets.top > 0 || doc.insets.bottom > 0;
  const needsTrimHint = !state.trim && !hasDetectedMenu && shots.some((shot) => !shot.isClip);
  $('#notices').replaceChildren(
    ...messages.map((text) => notice(text, { info: true })),
    ...(unknown >= 0 ? [notice(`${unknown + 1}枚目と${unknown + 2}枚目の重なりが見つかりません。`,
      { button: '合わせる', onClick: () => openJoin(unknown) })] : []),
    ...(overlapping > 0 ? [notice(`文字に重なる区切りが${overlapping}か所あります。`,
      { button: '見る', onClick: () => scrollToMark('.cut.overlaps') })] : []),
    ...(needsTrimHint || shots.at(-1).isClip ? [] : edgeWarnings(doc.ink).map((text) => notice(text))),
    ...(needsTrimHint ? [notice('上下にメニューが写っていたら切り落とせます。',
      { info: true, button: '調整', onClick: () => { $('#adjust').open = true; } })] : []),
    ...(doc.width < LOW_RESOLUTION_WIDTH ? [notice('画像の幅が小さいため、印刷すると粗く見えることがあります。')] : []),
  );
}

function renderSummary() {
  const { doc, cuts, joins } = state;
  $('#summary').textContent = `A4 ${toPages(doc.ink, cuts, doc.pageHeight).length}ページ`;
  $('#export').disabled = joins.some((join) => join.type === 'unknown');
}

function shotItem(shot, index) {
  const item = document.createElement('li');
  item.className = 'shot';
  const image = document.createElement('img');
  image.src = shot.thumbUrl;
  image.alt = `${index + 1}枚目`;
  const buttons = document.createElement('div');
  const add = (text, label, onClick, disabled = false) => {
    const button = document.createElement('button');
    button.textContent = text;
    button.setAttribute('aria-label', `${index + 1}枚目を${label}`);
    button.disabled = disabled;
    button.addEventListener('click', onClick);
    buttons.append(button);
  };
  add('◀', '前へ', () => swapShots(index - 1), index === 0);
  add('✕', '外す', () => removeShot(index));
  add('▶', '後ろへ', () => swapShots(index), index === state.shots.length - 1);
  item.append(image, buttons);
  return item;
}

function renderControls() {
  const { shots, trim, doc, whiten } = state;
  $('#shot-list').replaceChildren(...shots.map(shotItem));
  const height = Math.max(...shots.map((shot) => shot.height));
  const shown = trim ?? doc.insets;
  $('#trim-top').value = String((shown.top / height) * 100);
  $('#trim-bottom').value = String((shown.bottom / height) * 100);
  $('#whiten').checked = whiten;
  $('#whiten').closest('label').hidden = !shots.some((shot) => shot.isDark);
}

function renderCuts() {
  renderNotices();
  renderSummary();
  renderMarks(strip, { doc: state.doc, joins: state.joins, cuts: state.cuts, onMove: handleMoveCut, onJoin: openJoin });
}

async function renderAll() {
  const hasShots = state.shots.length > 0;
  $('#start').hidden = hasShots;
  $('#editor').hidden = !hasShots;
  renderId += 1;
  if (!hasShots) {
    strip.replaceChildren();
    return;
  }
  const id = renderId;
  const isCurrent = () => id === renderId;
  renderControls();
  await renderStrip(strip, { shots: state.shots, doc: state.doc, whiten: state.whiten, isCurrent });
  if (isCurrent()) renderCuts();
}

/** 変更を反映し、つなぎ方と区切りを計算し直す */
async function update(changes) {
  const next = { ...state, ...changes };
  if (next.shots.length === 0) {
    state = { ...EMPTY };
    return renderAll();
  }
  const joins = planJoinsFor(next.shots, next.manualJoins);
  const doc = buildDocument(next.shots, joins, next.trim);
  if (doc.ink.length === 0) throw new RangeError('切り落とし量が大きすぎます');
  state = { ...next, joins, doc, cuts: paginate(doc.ink, doc.pageHeight) };
  return renderAll();
}

// ---- 操作 ----

function dropDuplicates(shots) {
  return shots.reduce((kept, shot) => {
    const previous = kept.at(-1);
    const isDuplicate = previous && planJoinsFor([previous, shot], {})[0].type === 'duplicate';
    if (isDuplicate) URL.revokeObjectURL(shot.thumbUrl);
    return isDuplicate ? kept : [...kept, shot];
  }, []);
}

function arrange(shots) {
  const hasGap = planJoinsFor(shots, state.manualJoins).some((join) => join.type === 'unknown');
  const order = hasGap && shots.every((shot) => !shot.isClip) ? orderByContent(shots) : null;
  const ordered = order ? order.map((i) => shots[i]) : shots;
  const unique = dropDuplicates(ordered);
  const messages = [
    ...(order ? ['内容の重なりから、画像の順番を並べ直しました。'] : []),
    ...(unique.length < ordered.length ? [`同じ画面の画像を${ordered.length - unique.length}枚省きました。`] : []),
  ];
  return { shots: unique, messages };
}

async function loadAll(blobs, isClip) {
  const loaded = [];
  const failed = [];
  for (const [i, blob] of blobs.entries()) {
    await setBusyText(`画像を読み込んでいます（${i + 1} / ${blobs.length}）`);
    try {
      loaded.push(await loadImage(blob, isClip));
    } catch (error) {
      console.error('画像の読み込みに失敗', error);
      failed.push(blob.name ?? `${i + 1}枚目`);
    }
  }
  return { loaded, failed };
}

function addImages(blobs, isClip) {
  if (blobs.length === 0) return undefined;
  return withBusy('画像を読み込んでいます', async () => {
    const { loaded, failed } = await loadAll(blobs, isClip);
    if (failed.length > 0) showError(`読み込めない画像がありました：${failed.join('、')}`);
    if (loaded.length === 0) return;
    await setBusyText('重なりを探しています');
    await update(arrange([...state.shots, ...loaded]));
  });
}

function handleFiles(event) {
  const files = [...event.target.files].sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
  event.target.value = '';
  addImages(files, false);
}

async function pasteFromClipboard() {
  try {
    const items = await navigator.clipboard.read();
    const blobs = await Promise.all(items.flatMap((item) => {
      const type = item.types.find((name) => name.startsWith('image/'));
      return type ? [item.getType(type)] : [];
    }));
    if (blobs.length === 0) {
      showError('コピーされた画像がありません。メモで手書きを囲んで「コピー」してから、もう一度お試しください。');
      return;
    }
    await addImages(blobs, true);
  } catch (error) {
    showError('貼り付けできませんでした。コピーし直して、表示される「ペースト」を押してください。', error);
  }
}

function handlePasteEvent(event) {
  const blobs = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
  if (blobs.length === 0) return;
  event.preventDefault();
  addImages(blobs, true);
}

const refresh = (changes) => withBusy('プレビューを更新しています', () => update({ messages: [], ...changes }));

function swapShots(index) {
  const { shots } = state;
  refresh({ shots: [...shots.slice(0, index), shots[index + 1], shots[index], ...shots.slice(index + 2)] });
}

function removeShot(index) {
  URL.revokeObjectURL(state.shots[index].thumbUrl);
  refresh({ shots: state.shots.filter((_, i) => i !== index) });
}

function handleMoveCut(index, y) {
  state = { ...state, cuts: moveCut(state.doc.ink, state.doc.pageHeight, state.cuts, index, y) };
  renderCuts();
  strip.querySelectorAll('.cut')[index]?.focus({ preventScroll: true });
}

async function openJoin(index) {
  const [a, b] = [state.shots[index], state.shots[index + 1]];
  try {
    const join = await editJoin(a, b, state.joins[index], state.doc.insets);
    if (join) await refresh({ manualJoins: { ...state.manualJoins, [pairKey(a.id, b.id)]: join } });
  } catch (error) {
    showError('つなぎ目の画面を開けませんでした。', error);
  }
}

function handleTrim() {
  const height = Math.max(...state.shots.map((shot) => shot.height));
  const rows = (selector) => Math.round((Number($(selector).value) / 100) * height);
  refresh({ trim: { top: rows('#trim-top'), bottom: rows('#trim-bottom') } });
}

function restart() {
  if (!window.confirm('読み込んだ画像を消して、最初からやり直しますか？')) return;
  state.shots.forEach((shot) => URL.revokeObjectURL(shot.thumbUrl));
  $('#file-name').value = '';
  update({ shots: [] });
}

async function exportPdf() {
  const pages = await withBusy('PDFを作っています', () => createPages({
    ...state, onProgress: (done, total) => { $('#busy-text').textContent = `PDFを作っています（${done} / ${total}）`; },
  }));
  if (pages) showResult(pages, showError);
}

const actions = {
  pick: () => $('#file-input').click(),
  paste: pasteFromClipboard,
  restart,
  reset: () => refresh({ trim: null }),
  export: exportPdf,
  dismiss: () => { $('#error').hidden = true; },
};

document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action) actions[action]();
});
document.addEventListener('paste', handlePasteEvent);
$('#file-input').addEventListener('change', handleFiles);
$('#trim-top').addEventListener('change', handleTrim);
$('#trim-bottom').addEventListener('change', handleTrim);
$('#whiten').addEventListener('change', (event) => refresh({ whiten: event.target.checked }));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((error) => console.error('オフライン用の保存に失敗', error));
}
