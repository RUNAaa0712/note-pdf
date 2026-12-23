// 1件のスナップショット。書込み完了時だけ成功を通知する。
export function draft(action, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('note-pdf-' + location.pathname.replace(/index\.html$/, ''), 1);
    request.onupgradeneeded = () => request.result.createObjectStore('work');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('work', action === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('work');
      tx.onabort = () => reject(tx.error);
      try {
        const result = action === 'put' ? store.put(value, 1) : store[action](1);
        tx.oncomplete = () => resolve(result.result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}
