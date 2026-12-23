// 暗い背景のメモを、白い紙に書いたような色に変える。

const DEEPEN = 1.4; // 白と黒は変えずに、中間の色だけを濃くする
const TONES = Uint8ClampedArray.from({ length: 256 }, (_, i) => 255 * (i / 255) ** DEEPEN);
const toTone = (value) => TONES[Math.round(Math.min(255, Math.max(0, value)))];

/**
 * 色味を保って明暗を反転する。大きな画像を扱うため、渡された画素を直接書き換える。
 * 黄色などは単純に反転すると白地で読みにくいので、2通りの反転のうち暗いほうを使う。
 */
export function whitenPixels(data, background) {
  const gain = 255 / (255 - background);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const byLightness = 255 - Math.max(r, g, b) - Math.min(r, g, b);
    const byLuminance = 255 - 2 * (0.3 * r + 0.59 * g + 0.11 * b);
    const shift = Math.min(byLightness, byLuminance);
    data[i] = toTone((r + shift) * gain);
    data[i + 1] = toTone((g + shift) * gain);
    data[i + 2] = toTone((b + shift) * gain);
  }
}
