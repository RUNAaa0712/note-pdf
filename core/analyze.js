// 画像1枚を行ごとに調べ、連結と区切りに使う小さなデータへ要約する。
// 元の画素は保持しないので、枚数が増えてもメモリを圧迫しない。

export const BINS = 48;
const INK_CONTRAST = 7; // 背景との明るさの差がこれを超えたら文字とみなす
const VERTICAL_RULE_RATIO = 0.96; // この割合以上の行に現れる列は方眼の縦線とみなす
export const SCROLLBAR_RATIO = 0.012; // 右端のこの幅はスクロールバーが写るので文字に数えない
const SCROLLBAR_MIN_LENGTH = 0.04; // 画面の高さに対する長さ
const DARK_LUMINANCE = 100;

function toLuminance({ data, width, height }) {
  const lum = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < lum.length; i += 1, p += 4) {
    lum[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return lum;
}

function indexOfMax(values) {
  let best = 0;
  for (let i = 1; i < values.length; i += 1) if (values[i] > values[best]) best = i;
  return best;
}

function findBackground(lum, width, height) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < lum.length; i += 1) histogram[lum[i]] += 1;
  // 中央を塗りつぶした図の色が全体の最頻値になる場合は左右の紙色を優先。
  const edges = new Uint32Array(256);
  for (let y = 0; y < height; y++) {
    edges[lum[y * width]]++;
    edges[lum[(y + 1) * width - 1]]++;
  }
  const side = indexOfMax(edges);
  return edges[side] >= 1.25 * height && histogram[side] >= lum.length * 0.05
    ? side : indexOfMax(histogram);
}

// 罫線の行では罫線の色が中央値になるため、罫線自体は文字として数えられない
function rowMedians(lum, width, height) {
  const medians = new Uint8Array(height);
  const histogram = new Uint32Array(256);
  for (let y = 0; y < height; y += 1) {
    histogram.fill(0);
    for (let i = y * width; i < (y + 1) * width; i += 1) histogram[lum[i]] += 1;
    let seen = 0;
    let value = 0;
    while (seen + histogram[value] <= width / 2) {
      seen += histogram[value];
      value += 1;
    }
    medians[y] = value;
  }
  return medians;
}

// 等間隔の細い線のみ罫線候補。大きな塗りや単独の縦線は残す。
function repeatedLines(flags) {
  const at = [];
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] && !flags[i-1] && !flags[i+1]) at.push(i);
  }
  const lines = new Set();
  for (let i = 2; i < at.length; i++) {
    const pitch = at[i] - at[i-1];
    if (pitch >= 6 && Math.abs(pitch - at[i-1] + at[i-2]) <= 1) {
      lines.add(at[i-2]).add(at[i-1]).add(at[i]);
    }
  }
  return lines;
}

function markInk(lum, width, height, background) {
  const medians = rowMedians(lum, width, height);
  const rules = repeatedLines(medians.map(v => Math.abs(v - background) > INK_CONTRAST));
  const mask = new Uint8Array(lum.length);
  const columnCounts = new Uint32Array(width);
  for (let y = 0; y < height; y += 1) {
    const base = rules.has(y) ? medians[y] : background;
    for (let x = 0; x < width; x += 1) {
      const value = lum[y * width + x];
      const isInk = Math.abs(value - base) > INK_CONTRAST && Math.abs(value - background) > INK_CONTRAST;
      if (!isInk) continue;
      mask[y * width + x] = 1;
      columnCounts[x] += 1;
    }
  }
  return { mask, columnCounts };
}

/** 右端の細い帯で、縦に長く続くものをスクロールバーとみなす */
function findScrollbar(mask, width, height) {
  const left = Math.ceil(width * (1 - SCROLLBAR_RATIO));
  let longest = { top: 0, bottom: 0 };
  let top = 0;
  for (let y = 0; y < height; y += 1) {
    if (!mask.subarray(y * width + left, (y + 1) * width).includes(1)) top = y + 1;
    else if (y + 1 - top > longest.bottom - longest.top) longest = { top, bottom: y + 1 };
  }
  if (longest.bottom - longest.top < height * SCROLLBAR_MIN_LENGTH ||
      longest.bottom - longest.top > height * 0.9) return null;
  // 端まで達した表・塗り・手書きを帯ごと消さない。
  const first = longest.top * width + left;
  const sample = mask.subarray(first, first + width - left);
  for (let y = longest.top; y < longest.bottom; y++) {
    if (mask[y * width + left - 1]) return null;
    for (let x = left; x < width; x++) {
      if (mask[y * width + x] !== sample[x - left]) return null;
    }
  }
  return longest;
}

/** @returns 行ごとの文字量(rowInk)、照合用の特徴(inkBins)、明るさ(rawBins)など */
export function analyzeImage(image) {
  const { width, height } = image;
  if (!(width > 0 && height > 0)) throw new RangeError('画像の大きさが正しくありません');
  const lum = toLuminance(image);
  const background = findBackground(lum, width, height);
  const { mask, columnCounts } = markInk(lum, width, height, background);
  const rowInk = new Float32Array(height);
  const inkBins = new Float32Array(height * BINS);
  const rawBins = new Float32Array(height * BINS);
  const binOf = Uint8Array.from({ length: width }, (_, x) => Math.floor((x * BINS) / width));
  const binSizes = new Uint32Array(BINS);
  binOf.forEach((bin) => { binSizes[bin] += 1; });
  const vertical = repeatedLines(columnCounts.map(n => n > height * VERTICAL_RULE_RATIO));
  const scrollbar = findScrollbar(mask, width, height);
  const textRight = Math.ceil(width * (1 - SCROLLBAR_RATIO));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const size = binSizes[binOf[x]];
      const bin = y * BINS + binOf[x];
      rawBins[bin] += lum[at] / size;
      if (!mask[at] || vertical.has(x)) continue;
      if (x >= textRight && scrollbar && y >= scrollbar.top && y < scrollbar.bottom) continue;
      rowInk[y] += 1;
      inkBins[bin] += Math.abs(lum[at] - background) / size;
    }
  }
  return { width, height, background, isDark: background < DARK_LUMINANCE, rowInk, inkBins, rawBins, scrollbar };
}
