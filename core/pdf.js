// JPEGを1ページに1枚ずつ貼ったA4のPDFを組み立てる。
// 必要な機能がこれだけなので、更新が必要になる外部ライブラリは使わない。

const POINTS_PER_MM = 72 / 25.4;
const MARGIN_MM = 8;
export const A4 = { width: 595.28, height: 841.89 };
const MARGIN = MARGIN_MM * POINTS_PER_MM;
export const PRINT_AREA = { width: A4.width - MARGIN * 2, height: A4.height - MARGIN * 2 };

export function placeOnPage(width, height) {
  const scale = Math.min(PRINT_AREA.width / width, PRINT_AREA.height / height);
  const box = { width: width * scale, height: height * scale };
  return { ...box, x: (A4.width - box.width) / 2, y: A4.height - MARGIN - box.height };
}

const encodeAscii = (text) => new TextEncoder().encode(text);

function pdfText(text) {
  const units = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0'));
  return `<FEFF${units.join('').toUpperCase()}>`;
}

function stream(dictionary, bytes) {
  return [encodeAscii(`<< ${dictionary} /Length ${bytes.length} >>\nstream\n`), bytes, encodeAscii('\nendstream')];
}

function pageObjects({ jpeg, width, height }, firstId) {
  const box = placeOnPage(width, height);
  const matrix = [box.width, 0, 0, box.height, box.x, box.y].map((n) => n.toFixed(3)).join(' ');
  return [
    [encodeAscii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] `
      + `/Resources << /XObject << /Im0 ${firstId + 2} 0 R >> >> /Contents ${firstId + 1} 0 R >>`)],
    stream('', encodeAscii(`q ${matrix} cm /Im0 Do Q`)),
    stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} `
      + '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpeg),
  ];
}

function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, at);
    at += chunk.length;
  });
  return out;
}

const FIRST_PAGE_ID = 4;
const OBJECTS_PER_PAGE = 3;

/** @param {{jpeg: Uint8Array, width: number, height: number}[]} pages */
export function buildPdf(pages, title) {
  if (pages.length === 0) throw new RangeError('PDFにするページがありません');
  const kids = pages.map((_, i) => `${FIRST_PAGE_ID + i * OBJECTS_PER_PAGE} 0 R`).join(' ');
  const objects = [
    [encodeAscii('<< /Type /Catalog /Pages 2 0 R >>')],
    [encodeAscii(`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`)],
    [encodeAscii(`<< /Title ${pdfText(title)} >>`)],
    ...pages.flatMap((page, i) => pageObjects(page, FIRST_PAGE_ID + i * OBJECTS_PER_PAGE)),
  ];
  const chunks = [encodeAscii('%PDF-1.4\n'), Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a)];
  let length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const offsets = objects.map((body, i) => {
    const offset = length;
    const parts = [encodeAscii(`${i + 1} 0 obj\n`), ...body, encodeAscii('\nendobj\n')];
    chunks.push(...parts);
    length += parts.reduce((sum, part) => sum + part.length, 0);
    return offset;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const size = objects.length + 1;
  chunks.push(encodeAscii(`xref\n0 ${size}\n0000000000 65535 f \n${table}`
    + `trailer\n<< /Size ${size} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return concat(chunks);
}
