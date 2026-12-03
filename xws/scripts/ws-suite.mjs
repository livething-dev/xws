// Runs `ws`'s own test suite against the xws build, for one `ws` version:
//   node scripts/ws-suite.mjs [version]   (default: the installed `ws`)
//
// It clones `ws` at that tag, makes its `require('..')` load xws, and makes xws's `ws` import load
// the clone, so the tests and xws share one copy of `ws`. The suite runs three times: on plain
// `ws`, then on xws with batching off and on. Old `ws` versions fail some of their own tests on a
// newer Node, so xws must pass every test plain `ws` passes. With batching on, the tests in
// KNOWN_DIFFERENCES are skipped.
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `ws` tests that check behavior xws changes on purpose. Each is in the docs' differences. */
const KNOWN_DIFFERENCES = [
  // Held frames count in `bufferedAmount` before they reach the socket's own buffer.
  'takes into account the data in the socket queue',
];

const root = fileURLToPath(new URL('..', import.meta.url));
const installed = JSON.parse(readFileSync(`${root}/node_modules/ws/package.json`, 'utf8')).version;
const version = process.argv[2] ?? installed;
const clone = `${root}/node_modules/.cache/ws-suite/${version}`;

const SHIM = `'use strict';

if (process.env.XWS_SUITE === 'ws') {
  module.exports = require('./index.ws.js');
} else {
  const WebSocket = require('./xws/dist/index.js');
  if (process.env.XWS_SUITE === 'off') {
    class UnbatchedServer extends WebSocket.WebSocketServer {
      handleUpgrade(request, socket, head, callback) {
        super.handleUpgrade(request, socket, head, (client, upgradeRequest) => {
          client.batchWrites = false;
          callback(client, upgradeRequest);
        });
      }
    }

    WebSocket.WebSocketServer = UnbatchedServer;
    WebSocket.Server = UnbatchedServer;
  }

  module.exports = WebSocket;
}
`;

function prepareClone() {
  if (!existsSync(`${clone}/index.ws.js`)) {
    rmSync(clone, { recursive: true, force: true });
    const repo = 'https://github.com/websockets/ws.git';
    execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', version, repo, clone]);
    const install = ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock'];
    execFileSync('npm', install, { cwd: clone, stdio: 'ignore' });

    renameSync(`${clone}/index.js`, `${clone}/index.ws.js`);
  }

  rmSync(`${clone}/xws`, { recursive: true, force: true });
  cpSync(`${root}/dist`, `${clone}/xws/dist`, { recursive: true });
  cpSync(`${root}/package.json`, `${clone}/xws/package.json`);
  writeFileSync(`${clone}/index.js`, SHIM);
  rmSync(`${clone}/node_modules/ws`, { recursive: true, force: true });

  symlinkSync('..', `${clone}/node_modules/ws`);
}

function escape(title) {
  return title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Run the suite, or the tests whose titles match `only`, and return the titles that failed. */
function failures(mode, only) {
  const args = ['mocha', '--exit', '--reporter', 'json', 'test/*.test.js'];
  if (only) {
    args.push('--grep', `^${escape(only)}$`);
  } else if (mode === 'on') {
    args.push('--grep', KNOWN_DIFFERENCES.map(escape).join('|'), '--invert');
  }

  let output;
  try {
    output = execFileSync('npx', args, {
      cwd: clone,
      env: { ...process.env, XWS_SUITE: mode },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    // Mocha exits with the number of failures.
    output = error.stdout;
  }

  const report = JSON.parse(output.slice(output.indexOf('{')));
  if (!only) {
    const { passes, failures: failed } = report.stats;
    console.log(`ws ${version}, ${mode}: ${passes} passed, ${failed} failed`);
  }

  return new Set(report.failures.map((test) => test.fullTitle));
}

/** Some `ws` tests fail now and then on plain `ws` too, so a test fails only if it fails 3 times. */
function failsEveryTime(mode, title) {
  return failures(mode, title).has(title) && failures(mode, title).has(title);
}

prepareClone();
const plain = failures('ws');
let failed = false;
for (const mode of ['off', 'on']) {
  for (const title of failures(mode)) {
    if (plain.has(title)) continue;

    if (!failsEveryTime(mode, title)) {
      console.log(`  passed on a retry, batching ${mode}: ${title}`);
      continue;
    }

    console.error(`  xws only, batching ${mode}: ${title}`);
    failed = true;
  }
}

if (failed) process.exit(1);
