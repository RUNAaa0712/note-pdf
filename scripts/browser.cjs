// Development only. Run with a local server on 8792 and Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
(async () => {
  const browser = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {});
  try {
    const context = await browser.newContext({ viewport:{width:820,height:1180}, hasTouch:true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('http://127.0.0.1:8792/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const input = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 1640;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,800,1640);
      ctx.fillStyle = '#303030';
      ctx.font = '30px sans-serif';
      for (let i=1;i<=24;i++) ctx.fillText('数学  y = ' + i + 'x²',40,60*i);
      return canvas.toDataURL().split(',')[1];
    });
    await page.setInputFiles('#file-input',{name:'数学.png',mimeType:'image/png',buffer:Buffer.from(input,'base64')});
    await page.waitForSelector('#strip canvas');
    await page.click('#settings >> .. >> summary');
    await page.selectOption('#direction','landscape');
    await page.waitForSelector('#busy',{state:'hidden'});
    await page.selectOption('#quality','lossless');
    await page.waitForSelector('#busy',{state:'hidden'});
    await page.click('#undo');
    assert.equal(await page.inputValue('#quality'),'high');
    await page.click('#redo');
    await page.click('[data-action=saveWork]');
    await page.waitForSelector('#busy',{state:'hidden'});
    await context.setOffline(true);
    await page.reload();
    await page.click('[data-action=restore]');
    await page.waitForSelector('#strip canvas');
    assert.equal(await page.inputValue('#quality'),'lossless');
    await page.click('[data-action=preview]');
    await page.click('#next');
    await page.click('#pages form button:last-child');
    await page.click('#export');
    await page.fill('#file-name','数学のメモ');
    const download = page.waitForEvent('download');
    await page.click('[data-result=save]');
    const file = await download;
    assert.equal(file.suggestedFilename(),'数学のメモ.pdf');
    await file.saveAs(file.suggestedFilename());
    assert.match(readFileSync(file.suggestedFilename(),'latin1'),/MediaBox \[0 0 841.89 595.28\][\s\S]*FlateDecode/);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
})();
