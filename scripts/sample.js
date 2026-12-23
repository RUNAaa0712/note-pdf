import { writeFileSync } from 'node:fs';
import { makeNote, fillRect } from '../tests/helpers.js';
import { deflateRgb, buildPdf } from '../core/pdf.js';
import { analyzeImage } from '../core/analyze.js';
import { paginate, pageHeightFor, toPages } from '../core/paginate.js';
import assert from 'node:assert/strict';

const img = makeNote({height:1050,text:false});
const line = (x,y,w,h,v=40) => fillRect(img,x,y,w,h,v);
for (let i=0;i<300;i++) {
  line(40+i,70+Math.round(18*Math.sin(i/12)),1,2,80);
  line(40+i,110+Math.round(18*Math.sin(i/12)),1,1,245);
}
// 分数と加算記号
line(80,210,100,2);
line(130,170,2,25);
line(110,230,40,2);
line(148,230,2,14);
line(110,244,40,2);
line(110,244,2,14);
line(110,258,40,2);
line(215,210,30,2);
line(229,196,2,30);
line(290,195,2,32);
for(let i=0;i<=6;i++) line(40,310+35*i,321,1);
for(let i=0;i<=4;i++) line(40+80*i,310,1,211);
line(50,650,2,260);
line(50,910,310,2);
for(let i=0;i<290;i++) line(55+i,820-Math.round(50*Math.sin(i/30)+i/4),1,3);
const {rowInk} = analyzeImage(img);
const height = pageHeightFor(400);
const ranges = toPages(rowInk,paginate(rowInk,height),height);
assert.equal(ranges.length,2);
assert.ok(ranges[0].height>520 && ranges[1].top<650);
const pages = [];
for (const range of ranges) {
  const rgba = img.data.subarray(range.top*1600,(range.top+range.height)*1600);
  pages.push({width:400,height:range.height,flate:await deflateRgb(rgba)});
}
writeFileSync('数式とグラフ.pdf',buildPdf(pages,'数式とグラフ'));
if (process.argv[2]) {
  const rgb = Buffer.from(img.data.filter((_,i)=>i%4!==3));
  writeFileSync(process.argv[2],Buffer.concat([Buffer.from('P6\n400 1050\n255\n'),rgb]));
}
