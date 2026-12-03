// Compares xws with ws on the server side: wall time and server CPU to deliver every message,
// and the round-trip time of an echo. The clients are plain ws, in a child process, so their
// work doesn't count against the server.
//   pnpm bench            (builds first)
//
// To run the clients on another machine, set BENCH_CLIENT_HOST to its SSH host and
// BENCH_SERVER_HOST to this machine's address as the clients see it. The other machine needs
// this repo, built, at BENCH_CLIENT_SCRIPT (default: xws/xws/bench/bench.mjs in its home folder).
import { spawn as spawnProcess } from 'node:child_process';
import { on, once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import WS, { WebSocketServer as WsServer } from 'ws';
import { PreparedFrame, WebSocketServer as XwsServer } from '../dist/index.js';

const RUNS = Number(process.env.BENCH_RUNS ?? 5);

const chatMessage = JSON.stringify({
  type: 'message.created',
  channelId: 'general',
  message: { id: 'msg_2041', authorId: 'user_17', text: 'Standup moved to 10:30.', sentAt: 0 },
});

const SCENARIOS = [
  { name: 'broadcast: 500 sockets, 1 message per turn', connections: 500, rounds: 400, perTurn: 1 },
  { name: 'burst: 50 sockets, 20 messages per turn', connections: 50, rounds: 400, perTurn: 20 },
  { name: 'one socket, 100 messages per turn', connections: 1, rounds: 2000, perTurn: 100 },
  {
    name: 'large: 50 sockets, 64 KiB binary per turn',
    connections: 50,
    rounds: 200,
    perTurn: 1,
    payload: Buffer.alloc(64 * 1024, 7),
  },
];

const IMPLEMENTATIONS = [
  { name: 'ws', Server: WsServer, prepare: (payload) => payload },
  { name: 'xws', Server: XwsServer, prepare: (payload) => payload },
  {
    name: 'xws + PreparedFrame',
    Server: XwsServer,
    prepare: (payload) => new PreparedFrame(payload),
  },
];

const self = fileURLToPath(import.meta.url);
const clientHost = process.env.BENCH_CLIENT_HOST;
const serverHost = process.env.BENCH_SERVER_HOST ?? '127.0.0.1';

/**
 * A client process, here or over SSH. It reports to the benchmark in lines on its stdout, and
 * exits by itself after the last one. The benchmark stops if one fails.
 */
function spawn(args) {
  const child = clientHost
    ? spawnProcess(
        'ssh',
        [clientHost, 'node', process.env.BENCH_CLIENT_SCRIPT ?? 'xws/xws/bench/bench.mjs', ...args],
        { stdio: ['ignore', 'pipe', 'inherit'] },
      )
    : spawnProcess(process.execPath, [self, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.on('exit', (code) => {
    if (code !== 0) {
      console.error(`A client process exited with code ${code}.`);
      process.exit(1);
    }
  });
  const lines = on(createInterface({ input: child.stdout }), 'line')[Symbol.asyncIterator]();

  return async () => (await lines.next()).value[0];
}

/** Report a line to the benchmark. */
function report(line, exit = false) {
  process.stdout.write(`${line}\n`, () => {
    if (exit) process.exit(0);
  });
}

/** The client process: opens the connections, then reports when every message has arrived. */
async function runClients(args) {
  const [host, port, connections, perConnection] = args;
  const expected = Number(connections) * Number(perConnection);
  let received = 0;
  // In groups, since macOS queues only 128 connections waiting to be accepted.
  for (let opened = 0; opened < Number(connections); opened += 50) {
    const group = Math.min(50, Number(connections) - opened);
    const sockets = Array.from({ length: group }, () => {
      const socket = new WS(`ws://${host}:${port}`);
      socket.on('message', () => {
        received += 1;
        if (received === expected) report('done', true);
      });

      return socket;
    });

    await Promise.all(sockets.map((socket) => once(socket, 'open')));
  }

  report('ready');
}

/** The echo client: sends one message at a time and reports the average round trip in µs. */
async function runEcho(args) {
  const [host, port, count] = args;
  const socket = new WS(`ws://${host}:${port}`);
  await once(socket, 'open');

  let left = Number(count);
  const start = performance.now();
  socket.on('message', () => {
    left -= 1;
    if (left > 0) {
      socket.send(chatMessage);
      return;
    }

    report(((performance.now() - start) * 1000) / Number(count), true);
  });
  socket.send(chatMessage);
}

async function listen(implementation) {
  const server = new implementation.Server({ port: 0 });
  await once(server, 'listening');

  return server;
}

async function broadcast(implementation, scenario) {
  const server = await listen(implementation);
  const sockets = [];
  server.on('connection', (socket) => sockets.push(socket));
  const perConnection = scenario.rounds * scenario.perTurn;
  const port = server.address().port;

  const args = ['clients', serverHost, port, scenario.connections, perConnection];

  const nextLine = spawn(args);
  await nextLine();

  const payload = scenario.payload ?? chatMessage;
  const cpu = process.cpuUsage();
  const start = performance.now();
  for (let round = 0; round < scenario.rounds; round++) {
    // A new buffer each round, as an app sends new data: reusing one would spare ws the
    // allocation that every other server pays.
    const fresh = typeof payload === 'string' ? payload : Buffer.from(payload);
    const data = implementation.prepare(fresh);
    for (let index = 0; index < scenario.perTurn; index++) {
      for (const socket of sockets) socket.send(data);
    }

    await nextTurn();
  }

  await nextLine();
  const wall = performance.now() - start;
  const used = process.cpuUsage(cpu);
  for (const socket of sockets) socket.terminate();

  server.close();

  return { wall, cpu: (used.user + used.system) / 1000 };
}

async function echo(implementation) {
  const server = await listen(implementation);
  server.on('connection', (socket) => {
    socket.on('message', (data, isBinary) => socket.send(data, { binary: isBinary }));
  });
  const nextLine = spawn(['echo', serverHost, server.address().port, 20_000]);
  const microseconds = Number(await nextLine());
  server.close();

  return microseconds;
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function compare(value, base) {
  const change = ((value - base) / base) * 100;
  return `${change > 0 ? '+' : ''}${change.toFixed(0)}%`;
}

async function main() {
  console.log(`Node ${process.version}, median of ${RUNS} runs after one warm-up.\n`);
  for (const scenario of SCENARIOS) {
    const results = new Map(IMPLEMENTATIONS.map((implementation) => [implementation, []]));
    for (let run = 0; run <= RUNS; run++) {
      for (const implementation of IMPLEMENTATIONS) {
        const result = await broadcast(implementation, scenario);
        if (run > 0) results.get(implementation).push(result);
      }
    }

    console.log(scenario.name);
    const base = results.get(IMPLEMENTATIONS[0]);
    const baseWall = median(base.map((result) => result.wall));
    const baseCpu = median(base.map((result) => result.cpu));
    for (const [implementation, runs] of results) {
      const wall = median(runs.map((result) => result.wall));
      const cpu = median(runs.map((result) => result.cpu));
      const name = implementation.name.padEnd(20);
      const wallText = `${wall.toFixed(0).padStart(6)} ms ${compare(wall, baseWall).padStart(5)}`;
      console.log(
        `  ${name} wall ${wallText}   server CPU ${cpu.toFixed(0).padStart(6)} ms ${compare(cpu, baseCpu).padStart(5)}`,
      );
    }

    console.log();
  }

  console.log('echo: one socket, 20,000 round trips one at a time');
  const echoes = new Map(IMPLEMENTATIONS.slice(0, 2).map((implementation) => [implementation, []]));
  for (let run = 0; run <= RUNS; run++) {
    for (const [implementation, runs] of echoes) {
      const microseconds = await echo(implementation);
      if (run > 0) runs.push(microseconds);
    }
  }

  const baseEcho = median(echoes.get(IMPLEMENTATIONS[0]));
  for (const [implementation, runs] of echoes) {
    const value = median(runs);
    console.log(
      `  ${implementation.name.padEnd(20)} ${value.toFixed(1).padStart(6)} µs per round trip ${compare(value, baseEcho).padStart(5)}`,
    );
  }
}

const [role, ...args] = process.argv.slice(2);
if (role === 'clients') await runClients(args);
else if (role === 'echo') await runEcho(args);
else await main();
