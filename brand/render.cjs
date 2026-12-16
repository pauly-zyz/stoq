// Renders brand/logo.svg and brand/banner.html to PNG with Playwright (Chromium).
const { chromium } = require('playwright');
const d = __dirname;
(async () => {
  const b = await chromium.launch();
  let p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
  await p.goto('file://' + d + '/logo.svg'); await p.screenshot({ path: d + '/stoq-logo-1000.png' });
  p = await b.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 0.5 });
  await p.goto('file://' + d + '/logo.svg'); await p.screenshot({ path: d + '/stoq-logo-500.png' });
  p = await b.newPage({ viewport: { width: 1500, height: 500 } });
  await p.goto('file://' + d + '/banner.html'); await p.waitForTimeout(500); await p.screenshot({ path: d + '/stoq-banner-1500x500.png' });
  p = await b.newPage({ viewport: { width: 1500, height: 500 }, deviceScaleFactor: 2 });
  await p.goto('file://' + d + '/banner.html'); await p.waitForTimeout(500); await p.screenshot({ path: d + '/stoq-banner-3000x1000.png' });
  p = await b.newPage({ viewport: { width: 1500, height: 500 } });
  await p.goto('file://' + d + '/banner-x.html'); await p.waitForTimeout(500); await p.screenshot({ path: d + '/stoq-x-header-1500x500.png' });
  p = await b.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 0.4 });
  await p.goto('file://' + d + '/logo.svg'); await p.screenshot({ path: d + '/stoq-x-avatar-400.png' });
  await b.close();
})();
