// Renders scripts/og.html to public/og.png with headless Chrome: `node scripts/og.mjs`.
// Set CHROME to the browser's path if it is not in the usual place on macOS.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const page = new URL('og.html', import.meta.url).href;
const output = fileURLToPath(new URL('../public/og.png', import.meta.url));

execFileSync(chrome, [
  '--headless=new',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--window-size=1200,630',
  '--virtual-time-budget=2000',
  `--screenshot=${output}`,
  page,
]);
