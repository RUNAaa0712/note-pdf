import { makeNote, takeShot } from '../tests/helpers.js';
import { analyzeImage } from '../core/analyze.js';
import { createJoinPlanner, buildDocument } from '../core/document.js';
import { paginate } from '../core/paginate.js';
import assert from 'node:assert/strict';

const n = Number(process.argv[2]);
const note = makeNote({height: 600 + 300 * n});
const start = performance.now();
const shots = Array.from({ length:n }, (_,id) => ({...analyzeImage(takeShot(note,id*300)), id}));
const joins = createJoinPlanner()(shots,{});
assert.ok(joins.every(j => j.offset === 300));
const doc = buildDocument(shots, joins, null);
const cuts = paginate(doc.ink, doc.pageHeight);
console.log(n, cuts.length+1, Math.round(performance.now()-start), (process.resourceUsage().maxRSS/1024).toFixed(1));
