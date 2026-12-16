// Records a ~90s scripted demo video (docs/demo/) of the running Docker stack using Playwright.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../ahmedovac-opspulseai-panel/package.json', import.meta.url));
const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';
const DASH = `${BASE}/d/a538aeff-5a8a-42a5-901c-938d896fdd6f`;
const OUT = new URL('../docs/demo/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, recordVideo: { dir: OUT, size: { width: 1600, height: 900 } } });
const page = await ctx.newPage();
const step = async (fn, ms = 4000) => { try { await fn(); } catch (e) { console.log('skip:', e.message.split('\n')[0]); } await page.waitForTimeout(ms); };

await page.goto(`${BASE}/login`);
await page.fill('input[name="user"]', 'admin');
await page.fill('input[name="password"]', 'opspulse-local-admin');
await page.click('button[type="submit"]');
await page.waitForTimeout(3000);

await step(() => page.goto(`${BASE}/plugins?filterBy=installed&q=opspulse`), 7000);        // 4 plugins + names
await step(() => page.goto(`${BASE}/connections/datasources/edit/opspulse-ds`), 6000);       // datasource config
await step(() => page.getByRole('button', { name: /save & test/i }).click(), 5000);
await step(() => page.goto(DASH), 8000);                                                    // main panel
await step(() => page.mouse.move(800, 600), 2000);
await step(() => page.mouse.move(1100, 620, { steps: 20 }), 3000);                          // hover tooltip
await step(() => page.getByText('Client-Side ML Details').first().click(), 5000);
await step(() => page.getByText('Analyze with OpsPulse AI').first().click(), 12000);
page.setDefaultTimeout(8000);
await step(() => page.getByText('OpsPulse Live WebSocket Stream').first().scrollIntoViewIfNeeded(), 5000);
await step(() => page.getByText('Inject Live Chaos Spike').first().click(), 6000);
await step(() => page.getByText('OpsPulse AI Causal & Forecast Studio').first().scrollIntoViewIfNeeded(), 7000);
await step(() => page.getByText('Developed by Atahan Timuray').first().scrollIntoViewIfNeeded(), 4000);

const video = page.video();
await ctx.close();
console.log('video:', await video.path());
await browser.close();
