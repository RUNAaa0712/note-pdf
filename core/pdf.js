// 画像を1ページに1枚ずつ貼ったA4のPDFを組み立てる。
// 必要な機能がこれだけなので、更新が必要になる外部ライブラリは使わない。

const POINTS_PER_MM = 72 / 25.4;
const MARGIN_MM = 8;
export const A4 = { width: 595.28, height: 841.89 };
export function paper({ landscape = false, margin = MARGIN_MM } = {}) {
  const size = landscape ? { width: A4.height, height: A4.width } : A4;
  const inset = margin * POINTS_PER_MM;
  if (!(inset >= 0 && inset <= 40 * POINTS_PER_MM)) throw new RangeError('余白の範囲外です');
  return { ...size, inset, area: { width: size.width - 2 * inset, height: size.height - 2 * inset } };
}

export const PRINT_AREA = paper().area;

export function placeOnPage(width, height, settings) {
  const sheet = paper(settings);
  const scale = Math.min(sheet.area.width / width, sheet.area.height / height);
  const box = { width: width * scale, height: height * scale };
  return { ...box, x: (sheet.width - box.width) / 2, y: sheet.height - sheet.inset - box.height };
}

// PDF FlateDecode は zlib 形式。RGBAから不透明なRGBだけを順次渡す。
export async function deflateRgb(data) {
  const stream = new CompressionStream('deflate');
  const output = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  for (let start = 0; start < data.length; start += 262144) {
    const end = Math.min(start + 262144, data.length);
    const rgb = new Uint8Array((end - start) * 3 / 4);
    for (let i = start, j = 0; i < end; i += 4) {
      rgb[j++] = data[i];
      rgb[j++] = data[i+1];
      rgb[j++] = data[i+2];
    }
    await writer.write(rgb);
  }
  await writer.close();
  return new Uint8Array(await output);
}

const encodeAscii = (text) => new TextEncoder().encode(text);

function pdfText(text) {
  const units = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0'));
  return `<FEFF${units.join('').toUpperCase()}>`;
}

function stream(dictionary, bytes) {
  return [encodeAscii(`<< ${dictionary} /Length ${bytes.length} >>\nstream\n`), bytes, encodeAscii('\nendstream')];
}

function pageObjects({ jpeg, flate, width, height }, firstId, settings) {
  const box = placeOnPage(width, height, settings);
  const sheet = paper(settings);
  const matrix = [box.width, 0, 0, box.height, box.x, box.y].map((n) => n.toFixed(3)).join(' ');
  return [
    [encodeAscii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${sheet.width} ${sheet.height}] `
      + `/Resources << /XObject << /Im0 ${firstId + 2} 0 R >> >> /Contents ${firstId + 1} 0 R >>`)],
    stream('', encodeAscii(`q ${matrix} cm /Im0 Do Q`)),
    stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${flate ? 'FlateDecode' : 'DCTDecode'}`, flate ?? jpeg),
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

/** @param {{jpeg?: Uint8Array, flate?: Uint8Array, width: number, height: number}[]} pages */
export function buildPdf(pages, title, settings, asBlob = false) {
  if (pages.length === 0) throw new RangeError('PDFにするページがありません');
  const kids = pages.map((_, i) => `${FIRST_PAGE_ID + i * OBJECTS_PER_PAGE} 0 R`).join(' ');
  const objects = [
    [encodeAscii('<< /Type /Catalog /Pages 2 0 R >>')],
    [encodeAscii(`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`)],
    [encodeAscii(`<< /Title ${pdfText(title)} >>`)],
    ...pages.flatMap((page, i) => pageObjects(page, FIRST_PAGE_ID + i * OBJECTS_PER_PAGE, settings)),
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
  return asBlob ? new Blob(chunks, { type: 'application/pdf' }) : concat(chunks);
}
