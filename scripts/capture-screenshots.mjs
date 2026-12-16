// Captures submission screenshots from the running Docker stack (Grafana on :3000).
import { createRequire } from 'node:module';
const require = createRequire(new URL('../ahmedovac-opspulseai-panel/package.json', import.meta.url));
const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';
const DASH = `${BASE}/d/a538aeff-5a8a-42a5-901c-938d896fdd6f?kiosk=false`;
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.goto(`${BASE}/login`);
await page.fill('input[name="user"]', 'admin');
await page.fill('input[name="password"]', 'opspulse-local-admin');
await page.click('button[type="submit"]');
await page.waitForURL((u) => !u.pathname.includes('/login'));
const skip = page.getByText('Skip');
if (await skip.count()) await skip.first().click().catch(() => {});

async function shot(name, url, wait = 6000, full = false) {
  await page.goto(url);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage: full });
  console.log('saved', name);
}

await shot('01-plugins-registered', `${BASE}/plugins?filterBy=installed&q=opspulse`);
await shot('02-datasource-config', `${BASE}/connections/datasources/edit/opspulse-ds`);
await page.getByRole('button', { name: /save & test/i }).click().catch(() => {});
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}02-datasource-config.png`, fullPage: true });
await shot('03-dashboard-top', DASH, 9000);
await shot('04-dashboard-full', `${DASH}&kiosk`, 12000, true);
await browser.close();
