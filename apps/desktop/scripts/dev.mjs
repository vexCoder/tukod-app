// Waits for the web app's dev server (started alongside by turbo), then launches
// Electron pointed at it. Main and preload are built beforehand by `vp pack`.
// Extra arguments are passed on to Electron, e.g. `node scripts/dev.mjs --inspect`.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const url = process.env['TUKOD_DEV_SERVER_URL'] ?? 'http://localhost:5173/';

async function waitForServer(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Web dev server not reachable at ${url}. Is @tukod/web running?`);
}

await waitForServer(30_000);
console.log(`Loading web app from ${url}`);

const electron = spawn(electronPath, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, TUKOD_DEV_SERVER_URL: url },
});

electron.on('close', (code) => process.exit(code ?? 0));
