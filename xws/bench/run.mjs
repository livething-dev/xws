// Compares xws with ws, and with ws plus its native add-ons, on the app shapes in shapes.mjs.
// Every run starts a new server process. The table shows how much one CPU core of the server
// handles per second (more is better), or memory per connection (less is better).
//   pnpm bench                       (builds first)
//
//   BENCH_RUNS         runs of each server for each shape, after one warm-up (default 5)
//   BENCH_SHAPES       shape keys to run, comma-separated (default: all)
//   BENCH_CLIENT_HOST  run the clients on this SSH host, with this repo, built, at
//                      BENCH_CLIENT_SCRIPT (default: xws/xws/bench/client.mjs in its home folder)
//   BENCH_SERVER_HOST  this machine's address as the clients see it (default 127.0.0.1)
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SHAPES } from './shapes.mjs';

const runs = Number(process.env.BENCH_RUNS ?? 5);
const only = process.env.BENCH_SHAPES?.split(',');
const serverScript = fileURLToPath(new URL('./server.mjs', import.meta.url));
const require = createRequire(import.meta.url);
const NO_ADD_ONS = { WS_NO_BUFFER_UTIL: '1', WS_NO_UTF_8_VALIDATE: '1' };

const IMPLEMENTATIONS = [
  { name: 'ws', env: NO_ADD_ONS },
  { name: 'ws + native add-ons', env: {} },
  { name: 'xws', env: NO_ADD_ONS },
  { name: 'xws + 5 ms batchDelay', env: NO_ADD_ONS, kinds: ['broadcast'] },
  { name: 'xws + PreparedFrame', env: NO_ADD_ONS, kinds: ['broadcast'] },
  { name: 'xws + PreparedFrame + 5 ms batchDelay', env: NO_ADD_ONS, kinds: ['broadcast'] },
];

function runOnce(implementation, shape) {
  const output = execFileSync(
    process.execPath,
    ['--expose-gc', serverScript, implementation.name, shape.key],
    {
      env: { ...process.env, ...implementation.env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );

  return JSON.parse(output.trim().split('\n').at(-1));
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function format(value) {
  return value.toLocaleString('en-US', { maximumSignificantDigits: 3 });
}

/** One result as the table shows it. */
function score(shape, result) {
  if (shape.kind === 'idle') return result.bytes / 1024;

  return result.units / (result.cpu / 1000);
}

require.resolve('bufferutil');
console.log(`Node ${process.version}, ${process.arch}, median of ${runs} runs after one warm-up.`);
console.log('ws + native add-ons: ws with bufferutil and utf-8-validate installed.\n');

const header = IMPLEMENTATIONS.map((implementation) => implementation.name);
console.log(`| App shape | ${header.join(' | ')} |`);
console.log(`|---|${header.map(() => '---').join('|')}|`);
for (const shape of SHAPES) {
  if (only && !only.includes(shape.key)) continue;

  const implementations = IMPLEMENTATIONS.filter(
    (implementation) => !implementation.kinds || implementation.kinds.includes(shape.kind),
  );
  const scores = new Map(implementations.map((implementation) => [implementation, []]));
  for (let run = 0; run <= runs; run++) {
    for (const implementation of implementations) {
      const result = runOnce(implementation, shape);
      if (run > 0) scores.get(implementation).push(score(shape, result));
    }
  }

  const unit = shape.kind === 'idle' ? ' KB' : ' /s';
  const cells = IMPLEMENTATIONS.map((implementation) =>
    scores.has(implementation) ? `${format(median(scores.get(implementation)))}${unit}` : '—',
  );
  console.log(`| ${shape.title} (${shape.unit}) | ${cells.join(' | ')} |`);
}
