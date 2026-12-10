// Runs one app shape on one server, and prints the result as JSON on its last line. The runner
// starts a new process for every run, so ws can load with or without its native add-ons.
//   node --expose-gc bench/server.mjs <implementation> <shape key>
import { spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { createInterface } from 'node:readline';
import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { channelHistory, chatMessage, SHAPES } from './shapes.mjs';

const [implementation, shapeKey] = process.argv.slice(2);
const shape = SHAPES.find((candidate) => candidate.key === shapeKey);
const library = implementation.startsWith('xws')
  ? await import('../dist/index.js')
  : await import('ws');
const prepared = implementation.includes('PreparedFrame');
const serverOptions = implementation.includes('batchDelay') ? { batchDelay: 5 } : {};

const clientHost = process.env.BENCH_CLIENT_HOST;
const serverHost = process.env.BENCH_SERVER_HOST ?? '127.0.0.1';
const clientScript = fileURLToPath(new URL('./client.mjs', import.meta.url));
const remoteClientScript = process.env.BENCH_CLIENT_SCRIPT ?? 'xws/xws/bench/client.mjs';

function quote(arg) {
  return `'${arg.replaceAll("'", `'\\''`)}'`;
}

/** Starts a client process, here or on BENCH_CLIENT_HOST over SSH. */
function startClients(role, port, options = {}) {
  const args = [role, serverHost, String(port), String(shape.connections), JSON.stringify(options)];
  const stdio = ['pipe', 'pipe', 'inherit'];
  const child = clientHost
    ? spawn('ssh', [clientHost, 'node', remoteClientScript, ...args.map(quote)], { stdio })
    : spawn(process.execPath, [clientScript, ...args], { stdio });
  child.on('exit', (code) => {
    if (code !== 0) {
      console.error(`The client process exited with code ${code}.`);
      process.exit(1);
    }
  });
  const lines = on(createInterface({ input: child.stdout }), 'line')[Symbol.asyncIterator]();

  return {
    next: async () => (await lines.next()).value[0],
    order: (line) => child.stdin.write(`${line}\n`),
    /** Ends the client process, so the server can close its side without a false failure. */
    stop: async () => {
      child.stdin.end();
      await once(child, 'exit');
    },
  };
}

async function listen(options = {}) {
  const server = new library.WebSocketServer({ port: 0, ...serverOptions, ...options });
  await once(server, 'listening');
  const sockets = [];
  server.on('connection', (socket) => sockets.push(socket));

  return { server, sockets, port: server.address().port };
}

function close(listening) {
  for (const socket of listening.sockets) socket.terminate();
  listening.server.close();
}

/** Server CPU time in ms, all threads, while `work` runs. */
async function cpuTime(work) {
  const start = process.cpuUsage();
  await work();
  const used = process.cpuUsage(start);

  return (used.user + used.system) / 1000;
}

async function broadcast() {
  const listening = await listen(shape.deflate ? { perMessageDeflate: true } : {});
  const perConnection = shape.rounds * shape.perTurn;
  const clients = startClients('sink', listening.port, { perConnection, deflate: shape.deflate });
  await clients.next();

  let payload = shape.payload === 'history' ? channelHistory : chatMessage;
  if (shape.bytes) payload = Buffer.alloc(shape.bytes, 7);
  const cpu = await cpuTime(async () => {
    const done = clients.next();
    for (let round = 0; round < shape.rounds; round++) {
      // A new buffer each round, as an app sends new data.
      const fresh = typeof payload === 'string' ? payload : Buffer.from(payload);
      const data = prepared ? new library.PreparedFrame(fresh) : fresh;
      for (let index = 0; index < shape.perTurn; index++) {
        for (const socket of listening.sockets) socket.send(data);
      }

      await (shape.interval ? sleep(shape.interval) : nextTurn());
    }

    await done;
  });
  await clients.stop();
  close(listening);

  return { units: shape.connections * perConnection, cpu };
}

async function incoming() {
  const listening = await listen();
  const expected = shape.connections * shape.perConnection;
  let received = 0;
  const { promise: allIn, resolve } = Promise.withResolvers();
  listening.server.on('connection', (socket) => {
    socket.on('message', (data) => {
      JSON.parse(data);
      received += 1;
      if (received === expected) resolve();
    });
  });

  const message = chatMessage;
  const clients = startClients('send', listening.port, {
    perConnection: shape.perConnection,
    message,
  });
  await clients.next();

  const cpu = await cpuTime(async () => {
    clients.order('go');
    await allIn;
  });
  await clients.stop();
  close(listening);

  return { units: expected, cpu };
}

async function storm() {
  const listening = await listen();
  listening.server.on('connection', (socket) => socket.on('message', () => {}));
  const clients = startClients('storm', listening.port, { concurrency: 50 });
  await clients.next();

  const cpu = await cpuTime(async () => {
    clients.order('go');
    await clients.next();
  });
  await clients.stop();
  close(listening);

  return { units: shape.connections, cpu };
}

/** The heartbeat from ws's README: ping every client, and drop the ones that missed a pong. */
async function heartbeats() {
  const listening = await listen();
  let pongs = 0;
  let allBack;
  listening.server.on('connection', (socket) => {
    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
      pongs += 1;
      if (pongs === shape.connections) allBack();
    });
  });
  const clients = startClients('idle', listening.port);

  await clients.next();

  const cpu = await cpuTime(async () => {
    for (let round = 0; round < shape.rounds; round++) {
      pongs = 0;
      const { promise, resolve } = Promise.withResolvers();
      allBack = resolve;
      for (const socket of listening.sockets) {
        if (!socket.isAlive) {
          socket.terminate();
          continue;
        }

        socket.isAlive = false;
        socket.ping();
      }

      await promise;
    }
  });
  await clients.stop();
  close(listening);

  return { units: shape.connections * shape.rounds, cpu };
}

function settledMemory() {
  globalThis.gc();
  globalThis.gc();

  return process.memoryUsage();
}

/** Memory the process holds (`bytes`), and the part of it JavaScript objects use (`heapBytes`). */
async function idle() {
  const listening = await listen();
  const before = settledMemory();
  const clients = startClients('idle', listening.port);
  await clients.next();

  await sleep(500);
  const after = settledMemory();
  await clients.stop();
  close(listening);

  return {
    units: shape.connections,
    bytes: (after.rss - before.rss) / shape.connections,
    heapBytes: (after.heapUsed - before.heapUsed) / shape.connections,
  };
}

const KINDS = { broadcast, incoming, storm, heartbeats, idle };
console.log(JSON.stringify(await KINDS[shape.kind]()));
process.exit(0);
