// Draws the generic social preview image public/og.png using the dev server's poster code.
// Usage: node scripts/make-og.mjs <devServerUrl>
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:5174/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(base + '#s=The+admiral+drank+coffee+and+tea+with+sugar+on+a+sofa', { waitUntil: 'load' });
await page.waitForSelector('body[data-phase="migrate"], body[data-phase="lift"]', { timeout: 15000 });
await page.click('#skip-btn');
await page.waitForSelector('body[data-state="atlas"]');
const url = await page.evaluate(() => window.__app.makeOg());
writeFileSync('public/og.png', Buffer.from(url.split(',')[1], 'base64'));
console.log('wrote public/og.png');
await browser.close();
