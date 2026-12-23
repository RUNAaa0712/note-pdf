// PDFの生成と、共有・保存。
import { buildPdf, deflateRgb, paper, placeOnPage } from '../core/pdf.js';
import { toPages } from '../core/paginate.js';
import { safeFileName } from '../core/document.js';
import { renderRange, canvasToBlob, releaseCanvas } from './images.js';


const URL_LIFETIME_MS = 60_000;

export async function createPages({ shots, doc, cuts, whiten, settings, onProgress, signal }) {
  const ranges = toPages(doc.ink, cuts, doc.pageHeight);
  const pages = [];
  for (const [i, { top, height }] of ranges.entries()) {
    signal.throwIfAborted();
    onProgress(i + 1, ranges.length);
    const canvas = await renderRange({ shots, segments: doc.segments, width: doc.width, top, height, whiten,
      gray: settings.gray, maxWidth: settings.quality === 'small' ? 1440 : Infinity });
    try {
      const size = { width: canvas.width, height: canvas.height };
      if (settings.quality === 'lossless') {
        const pixels = canvas.getContext('2d').getImageData(0, 0, size.width, size.height);
        pages.push({ ...size, flate: await deflateRgb(pixels.data) });
      } else {
        const blob = await canvasToBlob(canvas, 'image/jpeg', settings.quality === 'small' ? 0.8 : 0.94);
        pages.push({ ...size, jpeg: new Uint8Array(await blob.arrayBuffer()) });
      }
    } finally {
      releaseCanvas(canvas);
    }
  }
  signal.throwIfAborted();
  return pages;
}

function defaultName() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `授業メモ_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function download(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
}

export function showResult(pages, onError, settings) {
  const dialog = document.querySelector('#result-dialog');
  const nameInput = document.querySelector('#file-name');
  const shareButton = dialog.querySelector('[data-result=share]');
  const listeners = new AbortController();
  let cached;
  const makeFile = () => {
    const name = safeFileName(nameInput.value);
    if (cached?.name === `${name}.pdf`) return cached;
    cached = new File([buildPdf(pages, name, settings, true)], `${name}.pdf`, { type: 'application/pdf' });
    return cached;
  };

  nameInput.value ||= defaultName();
  const sample = makeFile();
  const megabytes = (sample.size / 1_000_000).toFixed(1);
  document.querySelector('#result-info').textContent = `A4 ${pages.length}ページ・${megabytes}MB`;
  shareButton.hidden = !navigator.canShare?.({ files: [sample] });

  const actions = {
    close: () => dialog.close(),
    save: () => download(makeFile()),
    share: async () => {
      try {
        await navigator.share({ files: [makeFile()] });
      } catch (error) {
        if (error.name !== 'AbortError') onError('共有できませんでした。「保存する」をお試しください。', error);
      }
    },
  };
  dialog.querySelectorAll('[data-result]').forEach((button) => {
    button.addEventListener('click', actions[button.dataset.result], { signal: listeners.signal });
  });
  dialog.addEventListener('close', () => listeners.abort(), { signal: listeners.signal });
  dialog.showModal();
}

export function previewPages({ shots, doc, cuts, whiten, settings }, onError) {
  const dialog = document.querySelector('#pages');
  const pages = toPages(doc.ink, cuts, doc.pageHeight);
  const sheet = paper(settings);
  const output = dialog.querySelector('canvas');
  const prev = dialog.querySelector('#prev');
  const next = dialog.querySelector('#next');
  let index = 0;
  async function draw() {
    prev.disabled = next.disabled = true;
    dialog.querySelector('output').textContent = `${index + 1} / ${pages.length}`;
    const scale = 1000 / sheet.width;
    output.width = 1000;
    output.height = Math.round(scale * sheet.height);
    try {
      const image = await renderRange({ shots, segments: doc.segments, width: doc.width,
        ...pages[index], whiten, gray: settings.gray, maxWidth: 1000 });
      try {
        if (!dialog.open || dialog.onclose !== cleanup) return;
        const box = placeOnPage(image.width, image.height, settings);
        const ctx = output.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, output.width, output.height);
        ctx.drawImage(image, box.x * scale, sheet.inset * scale, box.width * scale, box.height * scale);
        prev.disabled = index === 0;
        next.disabled = index === pages.length - 1;
      } finally {
        releaseCanvas(image);
      }
    } catch (error) {
      dialog.close();
      onError('ページを描けませんでした。画像を減らしてください。', error);
    }
  }
  function cleanup() {
    releaseCanvas(output);
    prev.onclick = next.onclick = dialog.onclose = null;
  }
  dialog.onclose = cleanup;
  prev.onclick = () => { index--; draw(); };
  next.onclick = () => { index++; draw(); };
  dialog.showModal();
  draw();
}
