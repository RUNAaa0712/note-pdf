// PDFの生成と、共有・保存。
import { buildPdf } from '../core/pdf.js';
import { toPages } from '../core/paginate.js';
import { safeFileName } from '../core/document.js';
import { renderRange, canvasToBlob, releaseCanvas } from './images.js';

const JPEG_QUALITY = 0.94;
const URL_LIFETIME_MS = 60_000;

export async function createPages({ shots, doc, cuts, whiten, onProgress }) {
  const ranges = toPages(doc.ink, cuts, doc.pageHeight);
  const pages = [];
  for (const [i, { top, height }] of ranges.entries()) {
    onProgress(i + 1, ranges.length);
    const canvas = await renderRange({ shots, segments: doc.segments, width: doc.width, top, height, whiten });
    const blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY);
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
    releaseCanvas(canvas);
  }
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

export function showResult(pages, onError) {
  const dialog = document.querySelector('#result-dialog');
  const nameInput = document.querySelector('#file-name');
  const shareButton = dialog.querySelector('[data-result=share]');
  const listeners = new AbortController();
  const makeFile = () => {
    const name = safeFileName(nameInput.value);
    return new File([buildPdf(pages, name)], `${name}.pdf`, { type: 'application/pdf' });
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
