import { draft } from './storage.js';
import { runJob } from './jobs.js';
import { createJoinPlanner, buildDocument, pairKey } from '../core/document.js';
import { initialCuts, moveCut, toPages } from '../core/paginate.js';
import { normalizeShot, orderByContent, planJoins } from '../core/stitch.js';
import { loadImage } from './images.js';
import { clearStrip, renderStrip, renderMarks } from './preview.js';
import { editJoin } from './join-editor.js';
import { previewPages, createPages, showResult } from './export.js';

const LOW_RESOLUTION_WIDTH = 1000;
const EDGE_ROWS = 4;
const EMPTY = { settings: { landscape: false, margin: 8, gray: false, quality: 'high' }, shots: [], manualJoins: {}, joins: [], trim: null, whiten: true, doc: null, cuts: [], messages: [] };

const $ = (selector) => document.querySelector(selector);
const strip = $('#strip');
const planJoinsFor = createJoinPlanner();
const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0));

let state = EMPTY;
let renderId = 0;
let job;
const past = [];
const future = [];

function controls() {
  $('#undo').disabled = !past.length;
  $('#redo').disabled = !future.length;
  $('#resume-undo').hidden = !past.length;
  $('#resume-redo').hidden = !future.length;
}

function remember(next) {
  past.push(state);
  if (past.length > 16) past.shift();
  future.length = 0;
  state = next;
  controls();
}

function travel(from, to) {
  if (job || !from.length) return;
  to.push(state);
  state = from.pop();
  controls();
  renderAll();
}

function showError(message, error) {
  if (error) console.error(message, error);
  $('#error-text').textContent = message;
  $('#error').hidden = false;
}

async function withBusy(text, task, cancelable = false) {
  if (job) return;
  job = new AbortController();
  $('#cancel').hidden = !cancelable;
  $('#editor').inert = $('#start').inert = true;
  $('#busy-text').textContent = text;
  $('#busy').hidden = false;
  await nextFrame();
  try {
    return await task();
  } catch (error) {
    if (error instanceof RangeError) showError(error.message, error);
    else if (error.name !== 'AbortError') showError(error.name === 'QuotaExceededError'
      ? '端末の空き容量が不足しています。保存できませんでした。'
      : '処理できませんでした。空き容量を確認するか、画像を減らしてください。', error);
    return undefined;
  } finally {
    job = null;
    $('#editor').inert = $('#start').inert = false;
    $('#busy').hidden = true;
  }
}

const setBusyText = (text) => {
  $('#busy-text').textContent = text;
  job.signal.throwIfAborted();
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

const hasInkNear = (ink, from, to) => ink.subarray(from, to).some((value) => value > 0);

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
  item.draggable = true;
  item.ondragstart = e => e.dataTransfer.setData('application/x-note-index', String(index));
  item.ondrop = e => {
    const source = e.dataTransfer.getData('application/x-note-index');
    if (!source || !state.shots[Number(source)]) return;
    e.preventDefault();
    const shots = [...state.shots];
    shots.splice(index, 0, ...shots.splice(Number(source), 1));
    refresh({ shots });
  };
  const image = document.createElement('img');
  image.draggable = false;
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
  const { landscape, margin, gray, quality } = state.settings;
  $('#direction').value = landscape ? 'landscape' : 'portrait';
  $('#margin').value = String(margin);
  $('#gray').checked = gray;
  $('#quality').value = quality;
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
    clearStrip(strip);
    $('#shot-list').replaceChildren();
    $('#notices').replaceChildren();
    return;
  }
  const id = renderId;
  const isCurrent = () => id === renderId;
  renderControls();
  await renderStrip(strip, { shots: state.shots, doc: state.doc, whiten: state.whiten, gray: state.settings.gray, onError: showError, isCurrent });
  if (isCurrent()) renderCuts();
}

/** 変更を反映し、つなぎ方と区切りを計算し直す */
async function update(changes) {
  const next = { ...state, ...changes };
  if (next.shots.length === 0) {
    remember(EMPTY);
    return renderAll();
  }
  const joins = planJoinsFor(next.shots, next.manualJoins).map(join =>
    join.type === 'duplicate' ? { type: 'unknown' } : join);
  const geometryChanged = changes.shots || changes.manualJoins || 'trim' in changes ||
    next.settings.landscape !== state.settings.landscape || next.settings.margin !== state.settings.margin;
  const doc = geometryChanged ? buildDocument(next.shots, joins, next.trim, next.settings) : state.doc;
  if (doc.ink.length === 0) throw new RangeError('切り落とし量が大きすぎます');
  const keep = !changes.shots && !changes.manualJoins && !('trim' in changes) && doc.pageHeight === state.doc?.pageHeight;
  remember({ ...next, joins, doc, cuts: keep ? state.cuts : initialCuts(doc.ink, doc.pageHeight) });
  return renderAll();
}

// ---- 操作 ----

async function identical(a, b) {
  if (a.size !== b.size) return false;
  const left = new Uint8Array(await a.arrayBuffer());
  const right = new Uint8Array(await b.arrayBuffer());
  return left.every((v, i) => v === right[i]);
}

async function arrange(shots) {
  const reference = state.shots.find(s => !s.isClip) ??
    shots.filter(s => !s.isClip).sort((a,b) => b.width - a.width)[0];
  job.signal.throwIfAborted();
  if (!reference || shots.length === 1) return { shots, messages: [] };
  shots = shots.map(s => normalizeShot(s, reference.width, reference.height));
  const reorder = shots.every(s => !s.isClip) && !Object.keys(state.manualJoins).length;
  const features = shots.map(({ width, height, inkBins, rawBins, background, normalized }) =>
    ({ width, height, inkBins, rawBins, background, normalized }));
  const { order, joins } = await runJob({ shots: features, reorder }, job.signal, () => {
    const initial = planJoins(features);
    const order = reorder && initial.some(j => j.type === 'unknown') ? orderByContent(features) : null;
    return { order, joins: order ? planJoins(order.map(i => features[i])) : initial };
  });
  const ordered = order ? order.map((i) => shots[i]) : shots;
  planJoinsFor.seed(ordered, joins);
  const unique = [];
  for (const [i, shot] of ordered.entries()) {
    if (joins[i-1]?.type === 'duplicate' && !shot.isClip && !unique.at(-1).isClip
        && await identical(unique.at(-1).blob, shot.blob)) continue;
    unique.push(shot);
  }
  job.signal.throwIfAborted();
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
      loaded.push(await loadImage(blob, isClip, job.signal));
    } catch (error) {
      job.signal.throwIfAborted();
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
    await update(await arrange([...state.shots, ...loaded]));
  }, true);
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
  if (document.querySelector('dialog[open]')) return;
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
  refresh({ shots: state.shots.filter((_, i) => i !== index) });
}

function handleMoveCut(index, y) {
  remember({ ...state, cuts: moveCut(state.doc.ink, state.doc.pageHeight, state.cuts, index, y) });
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
  past.length = future.length = 0;
  state = EMPTY;
  controls();
  $('#file-name').value = '';
  renderAll();
}

async function exportPdf() {
  if (state.cuts.some(c => !c.clean) && !confirm('文字や図形に重なる区切りがあります。このままPDFを作りますか？')) return;
  const pages = await withBusy('PDFを作っています', () => createPages({
    ...state, signal: job.signal, onProgress: (done, total) => { $('#busy-text').textContent = `PDFを作っています（${done} / ${total}）`; },
  }), true);
  if (pages) {
    try {
      showResult(pages, showError, state.settings);
    } catch (error) {
      showError('PDFを組み立てられませんでした。容量優先をお試しください。', error);
    }
  }
}

async function saveWork() {
  if (!confirm('元画像を含む作業をこのブラウザに保存します。以前の保存内容は上書きされます。')) return;
  await withBusy('保存しています', async () => {
    await draft('put', { version: 1, state, name: $('#file-name').value });
    alert('この端末に保存しました。');
  });
}

const actions = {
  saveWork,
  restore: () => withBusy('復元しています', async () => {
    const saved = await draft('get');
    if (!saved) return showError('保存した作業はありません。');
    if (saved.version !== 1) return showError('この版では復元できません。');
    remember(saved.state);
    $('#file-name').value = saved.name;
    await renderAll();
  }),
  erase: () => {
    if (confirm('このブラウザに保存した作業を削除しますか？')) {
      withBusy('削除しています', async () => { await draft('delete'); alert('保存した作業を削除しました。'); });
    }
  },
  undo: () => travel(past, future),
  redo: () => travel(future, past),
  preview: () => previewPages(state, showError),
  cancel: () => job?.abort(),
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

controls();
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => {
  event.preventDefault();
  if (!document.querySelector('dialog[open]')) addImages([...event.dataTransfer.files].filter(f => f.type.startsWith('image/')), false);
});
$('#settings').onchange = () => refresh({ settings: {
  landscape: $('#direction').value === 'landscape', gray: $('#gray').checked,
  quality: $('#quality').value, margin: Number($('#margin').value),
} });
if (!globalThis.CompressionStream) $('#quality option[value=lossless]').disabled = true;

if (location.protocol !== 'file:' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    const announce = () => { $('#upgrade').hidden = false; };
    if (reg.waiting) announce();
    reg.onupdatefound = () => {
      const worker = reg.installing;
      worker.onstatechange = () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) announce();
      };
    };
  }).catch((error) => console.error('オフライン用の保存に失敗', error));
}
