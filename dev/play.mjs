// Kör spelet i Chrome och tar bilder.  node dev/play.mjs <utmapp> <skript.mjs>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire((process.env.PW_DIR ?? '/tmp/pw') + '/')('playwright-core');
const [out, script, url = 'http://127.0.0.1:5199/'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1100, height: 750 } });
p.on('console', (m) => { if (!/vite|ReadPixels/.test(m.text())) console.log(m.text().slice(0, 1500)); });
p.on('pageerror', (e) => console.log('ERR', e.stack));
await (await import(pathToFileURL(script).href)).default(p, { out, url, wait: () => p.waitForFunction(() => window.ready, null, { timeout: 90000 }) });
await b.close();
