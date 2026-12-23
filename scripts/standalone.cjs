// Optional developer utility. No library is loaded by the resulting page.
const { buildSync } = require('esbuild');
const { readFileSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const bundle = entry => buildSync({
  entryPoints: [entry], bundle: true, format: 'esm', write: false, legalComments: 'none',
}).outputFiles[0].text;
const worker = bundle('ui/worker.js');
const code = bundle('ui/app.js').replace(/new URL\(["']\.\/worker.js["'], import.meta.url\)/,
  () => `URL.createObjectURL(new Blob([${JSON.stringify(worker)}], {type: 'text/javascript'}))`);
if (code.includes('import.meta.url') || code.includes('</script>')) throw new Error('Check bundled code');
const hash = createHash('sha256').update(code).digest('base64');
const html = readFileSync('index.html','utf8')
  .replace(/<link [^>]+>/g, '')
  .replace("default-src 'self';", `default-src 'none'; worker-src blob:; style-src 'unsafe-inline'; script-src 'sha256-${hash}';`)
  .replace('</head>', () => `<style>${readFileSync('style.css','utf8')}</style></head>`)
  .replace('<script type="module" src="ui/app.js"></script>', () => `<script type="module">${code}</script>`);
writeFileSync('メモをA4に.html', html);
