import { analyzeImage } from '../core/analyze.js';
import { orderByContent, planJoins } from '../core/stitch.js';

self.onmessage = ({ data: { pixels, shots, reorder } }) => {
  try {
    if (pixels) {
      const result = analyzeImage(pixels);
      self.postMessage({ result }, [result.rowInk.buffer, result.inkBins.buffer, result.rawBins.buffer]);
      return;
    }
    const joins = planJoins(shots);
    const order = reorder && joins.some(j => j.type === 'unknown') ? orderByContent(shots) : null;
    self.postMessage({ result: { order, joins: order ? planJoins(order.map(i => shots[i])) : joins } });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
