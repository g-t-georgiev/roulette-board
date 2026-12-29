import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { isPublished, readTunnelHost } from './tunnelAddress';

// Usage: vp run share
// Serves the built game and the tables from this computer, behind a temporary public address.

const METRICS = '127.0.0.1:8790';
const CHECK_EVERY_MS = 5_000;

const server = spawn(
  'node',
  [
    'node_modules/wrangler/bin/wrangler.js',
    'dev',
    '--config=server/wrangler.jsonc',
    '--assets=server/.wrangler/share',
    '--var=ALLOWED_ORIGINS:*',
    '--tunnel',
  ],
  {
    stdio: 'inherit',
    // Friends must not reach the page that shows the stored tables
    env: { ...process.env, X_LOCAL_EXPLORER: 'false', TUNNEL_METRICS: METRICS },
  }
);

const stopped = new AbortController();
server.on('exit', (code) => {
  stopped.abort();
  process.exitCode = code ?? 0;
});
// Ctrl+C reaches the server too, which closes the tunnel. Wait for it.
process.on('SIGINT', () => undefined);

/** Cloudflare prints a new address some minutes before browsers can find it. */
async function announceWhenReady(): Promise<void> {
  let host = '';
  while (!stopped.signal.aborted) {
    // One check after the other
    // oxlint-disable-next-line no-await-in-loop
    await sleep(CHECK_EVERY_MS, undefined, { signal: stopped.signal });
    // oxlint-disable-next-line no-await-in-loop
    const current = await readTunnelHost(METRICS);
    if (current !== '' && current !== host) {
      host = current;
      console.info('\nWaiting until browsers can find the address. This can take 15 minutes.');
    }
    // oxlint-disable-next-line no-await-in-loop
    if (host !== '' && (await isPublished(host))) {
      console.info(`\nReady for your friends: https://${host}\n`);
      return;
    }
  }
}

announceWhenReady().catch(() => {
  // The server stopped first
});
