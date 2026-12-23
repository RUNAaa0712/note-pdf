import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { makeNote, takeShot, fillRect } from './helpers.js';
import { analyzeImage } from '../core/analyze.js';
import { normalizeShot, findOffset, planJoins } from '../core/stitch.js';
import { paginate, toPages, pageHeightFor } from '../core/paginate.js';
import { deflateRgb, buildPdf, placeOnPage, paper } from '../core/pdf.js';

test('淡い1画素の手書きと横幅の大半を占める塗りを残す', () => {
  const image = makeNote({text:false, height:600});
  fillRect(image, 20, 20, 360, 340, 80);
  for (let y = 400; y < 520; y++) fillRect(image, 120 + Math.round(Math.sin(y/10)*40), y, 1, 1, 246);
  const {rowInk} = analyzeImage(image);
  assert.ok(rowInk.slice(20,360).every(n => n >= 360));
  assert.ok(rowInk.slice(400,520).every(n => n === 1));
  assert.ok(paginate(rowInk, 300).every(c => c.y >= 360 && c.y < 400 && c.clean));
});

test('同じ縦横比の2倍画像との一致を高さ座標に反映する', () => {
  const note = makeNote();
  const b = takeShot(note, 315);
  const data = new Uint8ClampedArray(800*1200*4);
  for (let y = 0; y < 1200; y++) for (let x = 0; x < 800; x++) {
    const src = (Math.floor(y/2)*400 + Math.floor(x/2))*4;
    data.set(b.data.subarray(src, src+4), (y*800+x)*4);
  }
  const a = normalizeShot(analyzeImage(takeShot(note, 0)),800,1200);
  assert.equal(findOffset(a, analyzeImage({data,width:800,height:1200}))?.offset, 630);
});

test('余白が多くても短い固有の重なりを特定する', () => {
  const note = makeNote({text:false});
  for (let i=0;i<10;i++) fillRect(note, 20+i*i, 550+i, 4, 1, 25);
  const [a,b] = [0,500].map(y => analyzeImage(takeShot(note,y)));
  assert.equal(findOffset(a,b)?.offset, 500);
});

test('白紙、方眼と反復パターンの重なりを断定しない', () => {
  for (const grid of [false,true]) {
    const note = makeNote({text:false,grid});
    assert.equal(planJoins([0,300].map(y => analyzeImage(takeShot(note,y))))[0].type,'unknown');
    for(let y=0;y<1600;y+=50) for(let i=0;i<20;i++) fillRect(note, 30+i*5,y+i,12,1,20);
    assert.equal(findOffset(...[0,300].map(y => analyzeImage(takeShot(note,y)))),null);
  }
});

test('大きな表は前の余白で区切り、途中に空白ページを出さない', () => {
  const ink = new Float32Array(5000);
  ink.fill(20, 0,350).fill(2,400,1290).fill(10,4800);
  const cuts = paginate(ink,1000);
  assert.ok(cuts[0].y >= 350 && cuts[0].y < 400);
  const pages = toPages(ink,cuts,1000);
  assert.ok(pages.every(p => ink.slice(p.top,p.top+p.height).some(Boolean)));
  assert.equal(pages.reduce((n,p)=>n+ink.slice(p.top,p.top+p.height).filter(Boolean).length,0),1440);
});

test('可逆RGBは1pxの淡い線を復元でき、横向きのPDF配置は指定余白を守る', async () => {
  const image = makeNote({height:300,text:false});
  fillRect(image,23,5,1,270,244);
  const flate = await deflateRgb(image.data);
  assert.deepEqual(inflateSync(flate),Buffer.from(image.data.filter((_,i)=>i%4!==3)));
  const opts = {landscape:true,margin:20};
  const pdf = await buildPdf([{flate,width:400,height:300}], '数式',opts,true).arrayBuffer();
  assert.match(Buffer.from(pdf).toString('latin1'),/MediaBox \[0 0 841.89 595.28\][\s\S]*FlateDecode/);
  const sheet = paper(opts);
  const box = placeOnPage(400,300,opts);
  assert.ok(box.x >= sheet.inset && box.y >= sheet.inset-1e-6);
  assert.equal(pageHeightFor(400,opts),Math.floor(400*sheet.area.height/sheet.area.width));
});

test('重なり部分で一方にだけ追記がある場合は手動確認を求める', () => {
  const note = makeNote();
  const a = takeShot(note,0);
  const b = takeShot(note,200);
  fillRect(b,4,222,5,15,12);
  assert.equal(findOffset(analyzeImage(a),analyzeImage(b)),null);
});

test('右端まで続く図形をスクロールバーとして消さない', () => {
  const image = makeNote({height:600,text:false});
  fillRect(image,300,100,100,300,88);
  const result = analyzeImage(image);
  assert.equal(result.scrollbar,null);
  assert.equal(result.rowInk[110],100);
});

test('末尾に余白のない図を1.4倍以内で縮小し、超える場合は警告を残す', async () => {
  const {initialCuts} = await import('../core/paginate.js');
  const ink = new Float32Array(1200).fill(1);
  const cuts = initialCuts(ink,1000);
  assert.deepEqual(toPages(ink,cuts,1000),[{top:0,height:1200,shrunk:true}]);
  assert.equal(initialCuts(new Float32Array(1600).fill(1),1000)[0].clean,false);
});
