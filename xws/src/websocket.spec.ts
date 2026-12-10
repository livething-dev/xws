import { randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as wsModule from 'ws';
import WS, { WebSocketServer as WsServer } from 'ws';
import type { AddressInfo } from 'node:net';
import { PreparedFrame } from './frames.ts';
import { closeAll, connect, connectAll, nextTurn, receive } from './test-utils.ts';
import { WebSocket } from './websocket.ts';

afterEach(async () => {
  vi.restoreAllMocks();
  await closeAll();
});

describe('write batching', () => {
  it('writes every frame sent in one turn with one write, in order', async () => {
    const pair = await connect();
    const write = vi.spyOn(pair.tcp, 'write');
    pair.socket.send('one');
    pair.socket.send(Buffer.from([1, 2]));
    pair.socket.send('three', { binary: true });

    expect(write).not.toHaveBeenCalled();

    await nextTurn();
    expect(write).toHaveBeenCalledTimes(1);
    expect(await receive(pair, 3)).toEqual(['one', '0102', Buffer.from('three').toString('hex')]);
  });

  // Socket.IO sends a room broadcast as a frame built once, straight to `ws`'s sender.
  it('keeps the order when a frame goes straight to the sender', async () => {
    const pair = await connect();
    // `ws` exports `Sender`, and @types/ws does not declare it.
    const { Sender } = wsModule as unknown as {
      Sender: { frame(data: Buffer, options: object): Buffer[] };
    };
    const internals = pair.socket as unknown as {
      _sender: { sendFrame(list: Buffer[], done?: () => void): void };
    };
    const options = { fin: true, opcode: 1, mask: false, readOnly: false, rsv1: false };

    pair.socket.send('one');
    internals._sender.sendFrame(Sender.frame(Buffer.from('two'), options));
    pair.socket.send('three');

    expect(await receive(pair, 3)).toEqual(['one', 'two', 'three']);
  });

  it('delivers frames of every header size, text and binary, in order', async () => {
    const pair = await connect();
    const sizes = [0, 125, 126, 65_535, 65_536, 70_000];
    const expected: string[] = [];
    for (const size of sizes) {
      pair.socket.send('a'.repeat(size));
      pair.socket.send(new Uint8Array(size).fill(7));
      expected.push('a'.repeat(size), '07'.repeat(size));
    }

    expect(await receive(pair, expected.length)).toEqual(expected);
  });

  it('sends { binary: undefined } as text, as ws does', async () => {
    const pair = await connect();
    pair.socket.send(Buffer.from('hi'), { binary: undefined });
    expect(await receive(pair, 1)).toEqual(['hi']);
  });

  it('sends the bytes a buffer holds when send() is called, as ws does', async () => {
    const pair = await connect();
    for (const size of [1, 2048]) {
      const scratch = Buffer.alloc(size);
      for (const byte of [1, 2]) {
        scratch.fill(byte);
        pair.socket.send(scratch);
      }
    }

    expect(await receive(pair, 4)).toEqual(['01', '02', '01'.repeat(2048), '02'.repeat(2048)]);
  });

  it('counts held frames in bufferedAmount until they are written', async () => {
    const pair = await connect();
    pair.socket.send('hello');
    expect(pair.socket.bufferedAmount).toBe(7);

    await nextTurn();
    expect(pair.socket.bufferedAmount).toBe(0);
  });

  it('writes what a socket holds past 64 KiB at once', async () => {
    const pair = await connect();
    const write = vi.spyOn(pair.tcp, 'write');
    const line = 'a'.repeat(1000);
    // Each frame is 1,002 bytes, so the 66th takes what the socket holds past 64 KiB.
    for (let index = 0; index < 65; index++) pair.socket.send(line);
    expect(write).not.toHaveBeenCalled();

    pair.socket.send(line);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await receive(pair, 66)).toEqual(Array.from({ length: 66 }, () => line));
  });

  it('sends as ws does from a client socket, whose frames must be masked', async () => {
    const server = new WsServer({ port: 0 });
    await new Promise((resolve) => server.once('listening', resolve));
    const received: string[] = [];
    server.on('connection', (socket) => socket.on('message', (data) => received.push(`${data}`)));
    const client = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`);

    await new Promise((resolve) => client.once('open', resolve));
    client.send('one');
    client.send('two');
    expect(client.bufferedAmount).toBe(0);

    while (received.length < 2) await new Promise((resolve) => setTimeout(resolve, 2));
    expect(received).toEqual(['one', 'two']);
    client.terminate();
    await new Promise((resolve) => server.close(resolve));
  });

  it('sends the held frames before a ping and a close frame', async () => {
    const pair = await connect();
    const pinged = new Promise((resolve) => pair.client.once('ping', resolve));
    const closed = new Promise((resolve) => pair.client.once('close', resolve));
    pair.socket.send('before ping');
    pair.socket.ping();

    await pinged;
    expect(pair.received).toEqual(['before ping']);

    pair.socket.send('before close');
    pair.socket.close(1000);
    await closed;
    expect(pair.received).toEqual(['before ping', 'before close']);
  });

  it('writes the held frames before terminate()', async () => {
    const pair = await connect();
    const write = vi.spyOn(pair.tcp, 'write');
    pair.socket.send('last');
    pair.socket.terminate();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('calls each send callback once the frames are written', async () => {
    const pair = await connect();
    const done = vi.fn();
    pair.socket.send('one', done);
    pair.socket.send('two', {}, done);
    await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(2));

    expect(done.mock.calls.every(([error]) => error === undefined)).toBe(true);
  });

  it('fails the callbacks of frames held for a socket that is gone', async () => {
    const pair = await connect();
    const done = vi.fn();
    pair.socket.send('lost', done);
    pair.tcp.destroy();
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith(expect.any(Error)));
  });

  it('writes in send() when batchWrites is false', async () => {
    const pair = await connect();
    pair.socket.send('held');
    const write = vi.spyOn(pair.tcp, 'write');
    pair.socket.batchWrites = false;
    expect(write).toHaveBeenCalledTimes(1);

    pair.socket.send('now');
    expect(write.mock.calls.length).toBeGreaterThan(1);
    expect(await receive(pair, 2)).toEqual(['held', 'now']);
  });

  it('gives every socket of a server with batchWrites: false no batching', async () => {
    const pair = await connect({ batchWrites: false });
    expect(pair.socket.batchWrites).toBe(false);
  });

  it('holds frames for batchDelay ms, across turns, then writes them in one write', async () => {
    const pair = await connect({ batchDelay: 30 });
    expect(pair.socket.batchDelay).toBe(30);
    const write = vi.spyOn(pair.tcp, 'write');
    pair.socket.send('one');
    await nextTurn();

    pair.socket.send('two');
    await nextTurn();

    expect(write).not.toHaveBeenCalled();
    expect(await receive(pair, 2)).toEqual(['one', 'two']);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('writes what batchDelay holds before a close frame', async () => {
    const pair = await connect({ batchDelay: 1000 });
    const closed = new Promise((resolve) => pair.client.once('close', resolve));
    pair.socket.send('last');
    pair.socket.close(1000);

    await closed;
    expect(pair.received).toEqual(['last']);
  });

  it('sends as ws does on a compressed socket', async () => {
    const pair = await connect({ perMessageDeflate: { threshold: 0 } });
    expect(pair.socket.extensions).toContain('permessage-deflate');
    pair.socket.send('a'.repeat(100));
    pair.socket.send('b');
    expect(await receive(pair, 2)).toEqual(['a'.repeat(100), 'b']);
  });

  it('keeps the order around a fragmented message', async () => {
    const pair = await connect();
    pair.socket.send('one');
    pair.socket.send('frag', { fin: false });
    pair.socket.send('ment', { fin: true });
    pair.socket.send('two');

    expect(await receive(pair, 3)).toEqual(['one', 'fragment', 'two']);
  });

  it('keeps the order around a Blob, which ws sends from 8.18', async () => {
    const pair = await connect();
    // `_state` came with Blob support in ws 8.18.
    if ((pair.socket as unknown as { _sender: { _state?: number } })._sender._state === undefined) {
      return;
    }

    pair.socket.send('one');
    pair.socket.send(new Blob(['blob']));
    pair.socket.send('two');
    expect(await receive(pair, 3)).toEqual(['one', Buffer.from('blob').toString('hex'), 'two']);
  });

  it('batches the sockets of a plain ws server given the xws class', async () => {
    const server = new WsServer({ port: 0, WebSocket });
    await new Promise((resolve) => server.once('listening', resolve));
    const accepted = new Promise<WebSocket>((resolve) => server.once('connection', resolve));
    const client = new WS(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`);
    const socket = await accepted;

    await new Promise((resolve) => client.once('open', resolve));
    expect(socket).toBeInstanceOf(WebSocket);

    socket.send('held');
    expect(socket.bufferedAmount).toBe(6);
    client.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
});

describe('PreparedFrame', () => {
  it('sends the same frame to every socket', async () => {
    const pairs = [await connect(), await connect()];
    const frame = new PreparedFrame('news');
    const bytes = new PreparedFrame(Buffer.from([9]));
    for (const pair of pairs) {
      pair.socket.send(frame);
      pair.socket.send(bytes);
    }

    for (const pair of pairs) expect(await receive(pair, 2)).toEqual(['news', '09']);
  });

  it('keeps the bytes a small source held when it was made', async () => {
    const pair = await connect();
    const source = Buffer.from([1]);
    const frame = new PreparedFrame(source);
    source[0] = 2;

    pair.socket.send(frame);
    expect(await receive(pair, 1)).toEqual(['01']);
  });

  it('does not copy big bytes, as a plain send() does not', async () => {
    const pair = await connect();
    const source = Buffer.alloc(2048, 1);
    const frame = new PreparedFrame(source);
    source[0] = 2;

    expect(frame.data).toBe(source);
    pair.socket.send(frame);
    expect(await receive(pair, 1)).toEqual([`02${'01'.repeat(2047)}`]);
  });

  it('writes big bytes at once, as plain big bytes go', async () => {
    const pair = await connect();
    const write = vi.spyOn(pair.tcp, 'write');
    pair.socket.send(new PreparedFrame(new Uint8Array(2048).fill(3)));
    expect(write).toHaveBeenCalled();

    expect(await receive(pair, 1)).toEqual(['03'.repeat(2048)]);
  });

  it('sends its data as ws does on a socket that does not batch', async () => {
    const pair = await connect({ perMessageDeflate: true });
    pair.socket.send(new PreparedFrame('text'));
    pair.socket.send(new PreparedFrame('bytes', { binary: true }));
    expect(await receive(pair, 2)).toEqual(['text', Buffer.from('bytes').toString('hex')]);
  });
});

describe('beforeWrite', () => {
  it('runs before held frames are written, and drops them when it returns false', async () => {
    const pair = await connect();
    const done = vi.fn();
    const beforeWrite = vi.fn(() => false);
    pair.socket.beforeWrite = beforeWrite;
    pair.socket.send('dropped', done);

    expect(beforeWrite).not.toHaveBeenCalled();

    await nextTurn();
    expect(beforeWrite).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith(expect.any(Error)));

    pair.socket.beforeWrite = () => true;
    pair.socket.send('kept');
    expect(await receive(pair, 1)).toEqual(['kept']);
    expect(pair.socket.readyState).toBe(WebSocket.OPEN);
  });

  it('runs in send() on a socket that does not batch', async () => {
    const pair = await connect({ batchWrites: false });
    pair.socket.beforeWrite = () => false;
    const write = vi.spyOn(pair.tcp, 'write');
    pair.socket.send('dropped');
    expect(write).not.toHaveBeenCalled();
  });

  it('fails the held callbacks with its error when it throws, and still closes', async () => {
    const pair = await connect();
    const done = vi.fn();
    const error = new Error('hook failed');
    pair.socket.beforeWrite = () => {
      throw error;
    };
    pair.socket.send('dropped', done);

    expect(() => pair.socket.close(1000)).toThrow(error);
    expect(pair.socket.readyState).toBe(WebSocket.CLOSING);
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith(error));
  });

  it('may close the socket without writing the dropped frames', async () => {
    const pair = await connect();
    const closed = new Promise<number>((resolve) => pair.client.once('close', resolve));
    pair.socket.beforeWrite = () => {
      pair.socket.close(1011);
      return false;
    };
    pair.socket.send('dropped');
    expect(await closed).toBe(1011);

    expect(pair.received).toEqual([]);
  });
});

describe('compression', () => {
  const history = JSON.stringify(
    Array.from({ length: 20 }, (_, index) => ({ id: `msg_${index}`, text: 'Standup at 10:30.' })),
  );

  it('compresses a message sent to many sockets in one turn once, after the first', async () => {
    const pairs = await connectAll(4, { perMessageDeflate: true });
    const deflate = vi.spyOn(zlib, 'deflateRawSync');
    for (const pair of pairs) pair.socket.send(history);

    expect(deflate).toHaveBeenCalledTimes(1);
    for (const pair of pairs) expect(await receive(pair, 1)).toEqual([history]);
  });

  it('leaves a message sent to one socket to ws', async () => {
    const pair = await connect({ perMessageDeflate: true });
    const deflate = vi.spyOn(zlib, 'deflateRawSync');
    pair.socket.send(history);

    expect(deflate).not.toHaveBeenCalled();
    expect(await receive(pair, 1)).toEqual([history]);
  });

  it('compresses a PreparedFrame once for every socket', async () => {
    const pairs = await connectAll(3, { perMessageDeflate: true });
    const deflate = vi.spyOn(zlib, 'deflateRawSync');
    const frame = new PreparedFrame(history);
    for (const pair of pairs) pair.socket.send(frame);

    await nextTurn();
    for (const pair of pairs) pair.socket.send(frame);

    expect(deflate).toHaveBeenCalledTimes(1);
    for (const pair of pairs) expect(await receive(pair, 2)).toEqual([history, history]);
  });

  it('leaves a message over 64 KiB to ws', async () => {
    const pairs = await connectAll(2, { perMessageDeflate: true });
    const deflate = vi.spyOn(zlib, 'deflateRawSync');
    const big = 'a'.repeat(70_000);
    for (const pair of pairs) pair.socket.send(big);

    expect(deflate).not.toHaveBeenCalled();
    for (const pair of pairs) expect(await receive(pair, 1)).toEqual([big]);
  });

  for (const serverNoContextTakeover of [false, true]) {
    it(`keeps every client decoding shared and own messages, serverNoContextTakeover: ${serverNoContextTakeover}`, async () => {
      const perMessageDeflate = { serverNoContextTakeover, threshold: 0 };
      const pairs = await connectAll(3, { perMessageDeflate });
      const expected: string[][] = pairs.map(() => []);
      // Random text, so a frame that wrongly refers back past a shared one decodes wrong.
      const names = pairs.map(() => randomBytes(64).toString('hex'));
      const deflate = vi.spyOn(zlib, 'deflateRawSync');
      for (let turn = 0; turn < 4; turn++) {
        const shared = randomBytes(150).toString('hex');
        for (const [index, pair] of pairs.entries()) {
          pair.socket.send(shared);
          const own = `${names[index]} turn ${turn}`;
          pair.socket.send(own);
          expected[index]!.push(shared, own);
        }

        // ws compresses its own messages off the main thread, and a socket only shares once
        // that is done.
        for (const [index, pair] of pairs.entries()) {
          await receive(pair, expected[index]!.length);
        }
      }

      expect(deflate).toHaveBeenCalledTimes(4);
      for (const [index, pair] of pairs.entries()) expect(pair.received).toEqual(expected[index]);
    });
  }
});

describe('maxPayload', () => {
  it('keeps a limit above 2^31 - 1, which ws would cut to 32 bits', async () => {
    // ws stores `maxPayload | 0`: this one would become a limit of 5 bytes.
    const pair = await connect({ maxPayload: 2 ** 32 + 5 });
    const echoed = new Promise((resolve) => pair.socket.once('message', resolve));
    pair.client.send('more than five bytes');
    await expect(echoed).resolves.toBeDefined();
  });
});

describe('ws compatibility', () => {
  it('is an instance of the ws classes', async () => {
    const pair = await connect();
    expect(pair.socket).toBeInstanceOf(WS);
    expect(pair.server).toBeInstanceOf(WsServer);
  });

  it('hangs the other exports off the class, as require("ws") does', async () => {
    const xws = await import('./index.ts');
    expect(xws.default).toBe(WebSocket);
    expect(WebSocket.WebSocketServer).toBe(xws.WebSocketServer);
    expect(WebSocket.Server).toBe(xws.WebSocketServer);
    expect(WebSocket.WebSocket).toBe(WebSocket);

    expect(WebSocket.PreparedFrame).toBe(PreparedFrame);
    // @types/ws does not declare `Sender`, which ws exports.
    const { Sender } = xws as unknown as Record<string, unknown>;
    expect(Sender).toBeTypeOf('function');
    expect((WebSocket as unknown as Record<string, unknown>)['Sender']).toBe(Sender);
    expect(xws['module.exports']).toBe(WebSocket);
  });
});
