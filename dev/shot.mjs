// node dev/shot.mjs <url> <utfil.png> [bredd höjd]   Kräver playwright-core i PW_DIR och Chrome.
import { createRequire } from 'node:module';
const { chromium } = createRequire((process.env.PW_DIR ?? '/tmp/pw') + '/')('playwright-core');
const [url, out, w = 1500, h = 1000] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('console', (m) => { if (!/vite|ReadPixels/.test(m.text())) console.log(m.text().slice(0, 4000)); });
p.on('pageerror', (e) => console.log('ERR', e.stack));
await p.goto(url);
await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
await p.screenshot({ path: out });
await b.close();
