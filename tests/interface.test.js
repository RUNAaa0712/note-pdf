import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPages } from '../ui/export.js';
import { inflateSync } from 'node:zlib';

test('操作ボタンとアプリの参照先はHTMLに存在する', () => {
  const markup = readFileSync('index.html','utf8');
  const app = readFileSync('ui/app.js','utf8');
  const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const [,id] of app.matchAll(/\$\('#([\w-]+)/g)) assert.ok(ids.includes(id),id);
  const actions = app.slice(app.indexOf('const actions ='), app.indexOf("document.addEventListener('click'"));
  for (const [,name] of markup.matchAll(/data-action="([^"]+)"/g)) assert.ok(actions.includes(name),name);
});

test('出力の中止時に次ページを展開せず、キャンバスとビットマップを解放する', async t => {
  let closed = 0;
  const canvases = [];
  const pixels = Uint8ClampedArray.of(255,0,0,255, 0,0,255,255);
  const ctx = {fillRect(){},drawImage(){},getImageData:()=>({data:pixels}),putImageData(){}};
  globalThis.document = {createElement() {
    const canvas = {getContext:()=>ctx};
    canvases.push(canvas);
    return canvas;
  }};
  globalThis.createImageBitmap = async () => ({width:2,height:2,close:()=>closed++});
  t.after(()=>{ delete globalThis.document; delete globalThis.createImageBitmap; });
  const controller = new AbortController();
  const input = { shots:[{width:2,height:2}],doc:{
    pageHeight:1,width:2,ink:Float32Array.of(5,5),segments:[{index:0,destY:0,srcY:0,height:2}],
  }, cuts:[{y:1}], settings:{quality:'lossless',gray:true}, signal:controller.signal,
  onProgress:()=>controller.abort() };
  await assert.rejects(createPages(input),{name:'AbortError'});
  assert.ok(closed <= 1);
  assert.ok(canvases.every(c=>!c.width && !c.height));
  const pages = await createPages({...input, signal:new AbortController().signal,onProgress(){}});
  assert.equal(pages.length,2);
  assert.deepEqual([...inflateSync(pages[0].flate)],[76,76,76,28,28,28]);
});
