import WS from 'ws';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from './server.ts';
import type { ServerOptions } from './server.ts';
import type { WebSocket } from './websocket.ts';

export interface Pair {
  server: WebSocketServer;
  /** The server's socket of the connection. */
  socket: WebSocket;
  /** A plain `ws` client. */
  client: WS;
  /** The messages the client got, in order: text as strings, binary as hex. */
  received: string[];
  /** The raw socket under the server's socket. */
  tcp: Duplex;
}

const open: Pair[] = [];

/** A server and one connected client. Pass `perMessageDeflate` to negotiate compression. */
export async function connect(options: ServerOptions = {}): Promise<Pair> {
  const [pair] = await connectAll(1, options);

  return pair!;
}

/** A server and `count` connected clients, one after another. */
export async function connectAll(count: number, options: ServerOptions = {}): Promise<Pair[]> {
  const server = new WebSocketServer({ port: 0, ...options });
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const pairs: Pair[] = [];
  for (let index = 0; index < count; index++) {
    const accepted = new Promise<WebSocket>((resolve) => server.once('connection', resolve));
    const client = new WS(`ws://127.0.0.1:${port}`, {
      perMessageDeflate:
        options.perMessageDeflate !== undefined && options.perMessageDeflate !== false,
    });

    const received: string[] = [];
    client.on('message', (data, isBinary) => {
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      received.push(isBinary ? bytes.toString('hex') : bytes.toString());
    });
    const socket = await accepted;
    await new Promise((resolve) => client.once('open', resolve));
    const tcp = (socket as unknown as { _socket: Duplex })._socket;

    const pair = { server, socket, client, received, tcp };
    open.push(pair);
    pairs.push(pair);
  }

  return pairs;
}

/** Wait until `received` has `count` messages. */
export async function receive(pair: Pair, count: number): Promise<string[]> {
  while (pair.received.length < count) await new Promise((resolve) => setTimeout(resolve, 2));

  return pair.received;
}

export function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function closeAll(): Promise<void> {
  const pairs = open.splice(0);
  for (const pair of pairs) pair.client.terminate();

  // Pairs from `connectAll` share a server, and a second `close()` never calls back.
  for (const server of new Set(pairs.map((pair) => pair.server))) {
    await new Promise((resolve) => server.close(resolve));
  }
}
