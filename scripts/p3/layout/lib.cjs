const { createRequire } = require('module');
const path = require('path');
const { pathToFileURL } = require('url');
// the repository root, three folders up from scripts/p3/layout
const REPO = path.join(__dirname, '..', '..', '..');
const req = createRequire(path.join(REPO, 'package.json'));
const { chromium } = req('playwright');
const ROOT = path.join(__dirname, '..', '..', '..', 'docs', 'screens', 'p3');
// built by `npm run build:standalone`
const URL0 = pathToFileURL(path.join(REPO, 'standalone', 'babel-atlas.html')).href;
const SIZES = { desk: { w: 1440, h: 900 }, tab: { w: 1024, h: 768 }, phone: { w: 390, h: 844 } };
async function launch() {
  return chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
}
async function open(browser, size, sentence, opts = {}) {
  const s = SIZES[size];
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: opts.dsf || 1, isMobile: size === 'phone', hasTouch: size === 'phone', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  const url = URL0 + (sentence ? '#s=' + sentence.split(/\s+/).map(encodeURIComponent).join('+') : '');
  await page.goto(url);
  return { ctx, page };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
module.exports = { chromium, REPO, ROOT, URL0, SIZES, launch, open, sleep, shot: (n) => path.join(ROOT, 'shots', n) };
