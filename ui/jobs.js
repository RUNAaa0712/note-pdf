// 解析は直列。中止時には実行中の探索ごと終了させる。
let worker;
let unavailable = false;
export async function runJob(data, signal, fallback) {
  signal.throwIfAborted();
  if (!worker && !unavailable) {
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    } catch {
      unavailable = true;
    }
  }
  if (!worker) return fallback();
  try {
    return await new Promise((resolve, reject) => {
      const stop = () => {
        worker.terminate();
        worker = null;
        reject(signal.reason);
      };
      signal.addEventListener('abort', stop, { once: true });
      const clear = () => {
        signal.removeEventListener('abort', stop);
        worker.onmessage = worker.onerror = null;
      };
      worker.onmessage = ({ data }) => {
        clear();
        if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      };
      worker.onerror = () => {
        clear();
        worker.terminate();
        worker = null;
        unavailable = true;
        Promise.resolve().then(fallback).then(resolve, reject);
      };
      try {
        worker.postMessage(data, data.pixels ? [data.pixels.data.buffer] : []);
      } catch (error) {
        clear();
        reject(error);
      }
    });
  } finally {
    signal.throwIfAborted();
  }
}
