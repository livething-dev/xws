// The benchmark's clients: plain ws, in their own process, here or on another machine over SSH.
// They report to the server in lines on stdout, take orders in lines on stdin, and exit when
// stdin closes.
//   node bench/client.mjs <role> <host> <port> <connections> [options as JSON]
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import WS from 'ws';

const [role, host, port, connectionCount, optionsJson] = process.argv.slice(2);
const connections = Number(connectionCount);
const options = JSON.parse(optionsJson ?? '{}');
const orders = createInterface({ input: process.stdin });
orders.on('close', () => process.exit(0));

function report(line) {
  process.stdout.write(`${line}\n`);
}

function nextOrder() {
  return once(orders, 'line');
}

/** Opens `count` connections, `concurrency` at a time, so the server's accept queue keeps up. */
async function open(count, concurrency = 100) {
  const sockets = [];
  for (let opened = 0; opened < count; opened += concurrency) {
    const group = Array.from({ length: Math.min(concurrency, count - opened) }, () => {
      const socket = new WS(`ws://${host}:${port}`, {
        perMessageDeflate: options.deflate === true,
      });
      // The server closes the connections only after this process exits, so a close or an error
      // before that is a failure: say so and exit, so the run stops instead of waiting forever.
      socket.on('error', (error) => console.error(`Client error: ${error.message}`));
      socket.on('close', (code, reason) => {
        console.error(`A connection closed early, with code ${code} ${String(reason)}.`);
        process.exit(1);
      });

      return socket;
    });
    await Promise.all(group.map((socket) => once(socket, 'open')));
    sockets.push(...group);
  }

  return sockets;
}

/** Receives what the server sends, and reports once `options.expected` messages arrived. */
async function sink() {
  const expected = connections * options.perConnection;
  let received = 0;
  const sockets = await open(connections);
  for (const socket of sockets) {
    socket.on('message', () => {
      received += 1;
      if (received === expected) report('done');
    });
  }

  report('ready');
}

/** Sends `options.perConnection` messages on every connection when told to go. */
async function send() {
  const sockets = await open(connections);
  report('ready');
  await nextOrder();

  for (let index = 0; index < options.perConnection; index++) {
    for (const socket of sockets) socket.send(options.message);
  }
}

/** Opens the connections and keeps them open. Pings get their pong from ws itself. */
async function idle() {
  await open(connections);
  report('ready');
}

/** Opens the connections as fast as the server takes them when told to go. */
async function storm() {
  report('ready');
  await nextOrder();
  await open(connections, options.concurrency);
  report('done');
}

const ROLES = { sink, send, idle, storm };
await ROLES[role]();
