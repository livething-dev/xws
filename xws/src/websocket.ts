import WS from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { shareable, sharedFrame } from './deflate.ts';
import {
  COPY_BYTES,
  FrameWriter,
  headerBuffer,
  headerSize,
  OPCODE_BINARY,
  OPCODE_FRAMED,
  OPCODE_TEXT,
  payloadLength,
  PreparedFrame,
  toBytes,
} from './frames.ts';
import type { DeflateExtension } from './deflate.ts';
import type { Payload } from './frames.ts';
import type { WebSocketServer as XwsServer, ServerOptions as XwsServerOptions } from './server.ts';

type SendCallback = (error?: Error) => void;
/** What `ws`'s `send()` takes, and a `PreparedFrame`. */
type SendData = Parameters<WS['send']>[0] | PreparedFrame;
type WriteCallback = (error?: Error | null) => void;

/** The options of `send()`. */
export interface SendOptions {
  mask?: boolean | undefined;
  binary?: boolean | undefined;
  compress?: boolean | undefined;
  fin?: boolean | undefined;
}

interface TcpSocket extends Duplex {
  cork(): void;
  uncork(): void;
}

interface WsSender {
  sendFrame(list: Buffer[], callback?: WriteCallback): void;
  _queue: unknown[];
  _firstFragment: boolean;
  /** Up to ws 8.17. */
  _deflating?: boolean;
  /** From ws 8.18: 0 when the sender is not waiting on compression or a `Blob`. */
  _state?: number;
}

/** The `ws` internals xws reads. They are the same from `ws` 8.5.0 to the newest 8.x. */
interface WsInternals {
  _socket: TcpSocket | null;
  _isServer: boolean;
  _extensions: Record<string, { _maxPayload: number } | undefined>;
  _receiver: { _maxPayload: number } | null;
  _sender: WsSender | null;
}

/** The part of the options `ws` passes to `setSocket()` that xws reads. */
interface SetSocketOptions {
  maxPayload?: number;
}

interface HeldFrame {
  opcode: number;
  payload: Payload;
}

/** A socket holding this many bytes writes them at once: holding more gains nothing. */
const HOLD_BYTES = 64 * 1024;

/** `ws` keeps `maxPayload` as a 32-bit number, so a bigger one would turn its limit off. */
const MAX_INT32 = 2 ** 31 - 1;

const OPEN = 1;

/** The frames sent to one socket in this turn and not written yet. */
class HeldFrames {
  readonly payloads: Payload[] = [];
  readonly opcodes: number[] = [];
  readonly lengths: number[] = [];
  readonly callbacks: SendCallback[] = [];
  bytes = 0;
}

/** The sockets holding frames until the end of this turn. */
const holding = new Set<WebSocket>();

function flushAll(): void {
  try {
    for (const socket of holding) socket.flush();
  } finally {
    // A flush that threw must not leave the others held with no flush to come.
    if (holding.size > 0) setImmediate(flushAll);
  }
}

function fail(callbacks: readonly SendCallback[], error: Error): void {
  for (const callback of callbacks) process.nextTick(callback, error);
}

/** One callback for a write that carries the frames of many `send()` calls. */
function callAll(callbacks: readonly SendCallback[]): WriteCallback | undefined {
  if (callbacks.length === 0) return undefined;

  return (error) => {
    for (const callback of callbacks) callback(error ?? undefined);
  };
}

/** Write a frame's header and payload as two pieces, so a big payload is not copied. */
function writeApart(tcp: TcpSocket, frame: HeldFrame, done?: WriteCallback): void {
  if (frame.opcode === OPCODE_FRAMED) {
    tcp.write(frame.payload, done);
    return;
  }

  tcp.write(headerBuffer(frame.opcode, payloadLength(frame.payload)));
  tcp.write(typeof frame.payload === 'string' ? Buffer.from(frame.payload) : frame.payload, done);
}

/**
 * The payload of a frame xws can hold, or `undefined` for one only `ws` sends. Bytes are copied,
 * since the caller may reuse its buffer before the flush, and `ws` sends them as they were in
 * `send()`. Bytes past COPY_BYTES are not held: `ws` sends them at once, with no copy.
 */
function holdablePayload(data: unknown): Payload | undefined {
  if (typeof data === 'string') return data;

  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
    const bytes = toBytes(data);
    return bytes.byteLength < COPY_BYTES ? Buffer.from(bytes) : undefined;
  }

  return undefined;
}

function refused(): Error {
  return new Error('The beforeWrite hook refused the write');
}

/**
 * A `ws` WebSocket. A server socket batches its writes: the frames sent in one turn are written
 * together when the turn ends, in the order they were sent. A byte payload of 1 KiB or more is
 * written at once, after the held frames. See `batchWrites`.
 */
export class WebSocket extends WS {
  declare static WebSocket: typeof WebSocket;
  declare static WebSocketServer: typeof XwsServer;
  declare static Server: typeof XwsServer;
  static PreparedFrame = PreparedFrame;

  /**
   * Runs before the frames of `send()` are written to the network. Return `false` to drop them:
   * their callbacks get an error, and the socket stays open. Default: `null`.
   */
  beforeWrite: (() => boolean) | null = null;

  /**
   * How long, in ms, a socket that batches holds its frames before it writes them. `0` writes them
   * when the turn ends. A few ms lets a busy room's messages to one client go out in one write, so
   * the server does less work, and each message arrives up to that much later. Default: `0`.
   */
  batchDelay = 0;

  #batchWrites = true;
  #held: HeldFrames | undefined;
  #timer: NodeJS.Timeout | undefined;

  /**
   * Whether this socket holds the frames sent in one turn and writes them together when the turn
   * ends (`setImmediate`), or after `batchDelay`. Default: `true`. Only a server socket batches.
   * With permessage-deflate, it batches only the frames it compresses once to share; `ws` sends
   * the rest. Any other socket sends as `ws` does. Set it to `false` to write each frame in
   * `send()` and compress as `ws` does.
   */
  get batchWrites(): boolean {
    return this.#batchWrites;
  }

  set batchWrites(value: boolean) {
    if (!value) this.flush();

    this.#batchWrites = value;
  }

  static {
    // Defined here, not as a getter in the class: @types/ws declares `bufferedAmount` as a
    // property, and a getter in the emitted .d.ts fails type checks that don't skip libraries.
    Object.defineProperty(this.prototype, 'bufferedAmount', {
      configurable: true,
      get(this: WebSocket): number {
        const written = Reflect.get(WS.prototype, 'bufferedAmount', this) as number;
        return written + (this.#held?.bytes ?? 0);
      },
    });
  }

  override send(data: SendData, callback?: SendCallback): void;
  override send(data: SendData, options: SendOptions, callback?: SendCallback): void;
  override send(
    data: SendData,
    options?: SendOptions | SendCallback,
    callback?: SendCallback,
  ): void {
    if (typeof options === 'function') {
      callback = options;
      options = undefined;
    }

    // Big bytes are never held or compressed once to share, so they skip every check for that.
    if (ArrayBuffer.isView(data) && data.byteLength >= COPY_BYTES) {
      this.#sendAsWs(data, options, callback);
      return;
    }

    const compressed = this.#sharedCompressed(data, options);
    if (compressed) {
      this.#hold({ opcode: OPCODE_FRAMED, payload: compressed }, callback);
      return;
    }

    if (data instanceof PreparedFrame) {
      // Big bytes go as `ws` sends them, as plain big bytes do: the finished frame saves nothing
      // there, and measured slower on Linux under load.
      const big = typeof data.data !== 'string' && data.data.byteLength >= COPY_BYTES;
      if (!big && this.#canHold(options)) {
        this.#hold({ opcode: OPCODE_FRAMED, payload: data.wire }, callback);
        return;
      }

      // `ws` sends bytes as binary already, so the common case needs no new options object.
      const binaryAlready = data.binary && typeof data.data !== 'string';
      if (!binaryAlready || (options && 'binary' in options)) {
        options = { ...options, binary: data.binary };
      }

      if (big) {
        this.#sendAsWs(data.data, options, callback);
        return;
      }

      data = data.data;
    }

    const payload = holdablePayload(data);
    if (payload !== undefined && this.#canHold(options)) {
      // `ws` spreads `options` over its defaults, so `{ binary: undefined }` sends text.
      const binary = options && 'binary' in options ? options.binary : typeof payload !== 'string';
      this.#hold({ opcode: binary ? OPCODE_BINARY : OPCODE_TEXT, payload }, callback);
      return;
    }

    this.#sendAsWs(data, options, callback);
  }

  /** Sends through `ws`, after the frames this socket holds. */
  #sendAsWs(data: unknown, options: SendOptions | undefined, callback?: SendCallback): void {
    if (this.#held) this.flush();
    if (this.beforeWrite && this.readyState === OPEN && !this.beforeWrite()) {
      if (callback) fail([callback], refused());
      return;
    }

    // `ws` spreads `options` over its defaults, and spreading `undefined` adds nothing.
    super.send(data as string, options as SendOptions, callback);
  }

  override close(...args: Parameters<WS['close']>): void {
    try {
      this.flush();
    } finally {
      super.close(...args);
    }
  }

  override ping(...args: Parameters<WS['ping']>): void {
    this.flush();
    super.ping(...args);
  }

  override pong(...args: Parameters<WS['pong']>): void {
    this.flush();
    super.pong(...args);
  }

  override terminate(): void {
    try {
      this.flush();
    } finally {
      super.terminate();
    }
  }

  /** @internal Called by `ws` when the handshake completes. */
  setSocket(socket: Duplex, head: Buffer, options: SetSocketOptions): void {
    // @ts-expect-error `setSocket` is public in ws, but @types/ws does not declare it.
    super.setSocket(socket, head, options);
    const internals = this as unknown as WsInternals;
    // Every frame `ws` writes goes through `sendFrame`, and so does a frame other code hands it
    // directly: Socket.IO sends room broadcasts that way. Writing the held frames first keeps the
    // order of everything this socket sends.
    const sender = internals._sender!;
    const sendFrame = sender.sendFrame;
    sender.sendFrame = (list, callback) => {
      this.flush();
      sendFrame.call(sender, list, callback);
    };

    const maxPayload = options.maxPayload;
    if (maxPayload === undefined || !(maxPayload > MAX_INT32)) return;

    internals._receiver!._maxPayload = maxPayload;
    const deflate = internals._extensions['permessage-deflate'];
    if (deflate) deflate._maxPayload = maxPayload;
  }

  /** Write the frames this socket holds now, instead of when the turn ends. */
  flush(): void {
    const held = this.#held;
    if (!held) return;

    // Taken first, so a `beforeWrite` that closes the socket finds nothing to write.
    this.#held = undefined;
    holding.delete(this);
    clearTimeout(this.#timer);
    const tcp = (this as unknown as WsInternals)._socket;
    if (!tcp?.writable) {
      fail(held.callbacks, new Error('WebSocket is not open'));
      return;
    }

    let allowed: boolean;
    try {
      allowed = !this.beforeWrite || this.beforeWrite();
    } catch (error) {
      fail(held.callbacks, error as Error);
      throw error;
    }

    if (!allowed) {
      fail(held.callbacks, refused());
      return;
    }

    const { payloads, opcodes, lengths, bytes } = held;
    const done = callAll(held.callbacks);
    const count = payloads.length;
    if (bytes < count * COPY_BYTES) {
      const writer = new FrameWriter(Buffer.allocUnsafe(bytes));
      for (let index = 0; index < count; index++) {
        const opcode = opcodes[index]!;
        if (opcode !== OPCODE_FRAMED) writer.header(opcode, lengths[index]!);
        writer.payload(payloads[index]!);
      }

      tcp.write(writer.target, done);
      return;
    }

    tcp.cork();
    for (let index = 0; index < count; index++) {
      const frame = { opcode: opcodes[index]!, payload: payloads[index]! };
      writeApart(tcp, frame, index === count - 1 ? done : undefined);
    }

    tcp.uncork();
  }

  /**
   * Whether a frame sent now can be held: one `ws` would write at once, unmasked and whole. On a
   * compressed socket, only a frame xws compressed itself can be.
   */
  #canHold(options: SendOptions | undefined, compressed = false): boolean {
    if (!this.#batchWrites || this.readyState !== OPEN) return false;

    if (options?.fin === false || options?.mask === true) return false;

    const internals = this as unknown as WsInternals;
    const sender = internals._sender;
    const deflating = internals._extensions['permessage-deflate'] !== undefined;
    if (!internals._isServer || !sender || deflating !== compressed) return false;

    // A sender busy with a `Blob` or a fragmented message keeps the order itself.
    return (
      sender._queue.length === 0 &&
      sender._firstFragment &&
      sender._deflating !== true &&
      (sender._state ?? 0) === 0
    );
  }

  /** The compressed frame many sockets share for this message, or `undefined` to leave it to ws. */
  #sharedCompressed(data: unknown, options: SendOptions | undefined): Buffer | undefined {
    const internals = this as unknown as WsInternals;
    const extension = internals._extensions['permessage-deflate'] as unknown as DeflateExtension;
    if (!extension || options?.compress === false || !shareable(data)) return undefined;

    if (!this.#canHold(options, true)) return undefined;

    let binary = typeof data !== 'string';
    if (data instanceof PreparedFrame) binary = data.binary;
    else if (options && 'binary' in options) binary = options.binary === true;

    const frame = sharedFrame(extension, data as string | PreparedFrame, binary);
    // `ws`'s compressor for this socket doesn't know this message, which the client now keeps in
    // its window, so it must not refer back past it.
    if (frame) extension._deflate?.reset();

    return frame;
  }

  #hold(frame: HeldFrame, callback: SendCallback | undefined): void {
    const length = payloadLength(frame.payload);
    let held = this.#held;
    if (!held) {
      held = new HeldFrames();
      this.#held = held;
      if (this.batchDelay > 0) {
        this.#timer = setTimeout(() => this.flush(), this.batchDelay);
      } else {
        if (holding.size === 0) setImmediate(flushAll);

        holding.add(this);
      }
    }

    held.payloads.push(frame.payload);
    held.opcodes.push(frame.opcode);
    held.lengths.push(length);
    if (callback) held.callbacks.push(callback);

    held.bytes += frame.opcode === OPCODE_FRAMED ? length : headerSize(length) + length;
    if (held.bytes >= HOLD_BYTES) this.flush();
  }
}

type Socket = WebSocket;
type SocketClass = typeof WebSocket;

// The types @types/ws hangs off the class, so `WebSocket.RawData` works as it does with ws.
// eslint-disable-next-line typescript/no-namespace
export declare namespace WebSocket {
  type RawData = WS.RawData;
  type Data = WS.Data;
  type CertMeta = WS.CertMeta;
  type VerifyClientCallbackSync<Request extends IncomingMessage = IncomingMessage> =
    WS.VerifyClientCallbackSync<Request>;
  type VerifyClientCallbackAsync<Request extends IncomingMessage = IncomingMessage> =
    WS.VerifyClientCallbackAsync<Request>;
  type FinishRequestCallback = WS.FinishRequestCallback;
  type ClientOptions = WS.ClientOptions;
  type PerMessageDeflateOptions = WS.PerMessageDeflateOptions;
  type Event = WS.Event;
  type ErrorEvent = WS.ErrorEvent;
  type CloseEvent = WS.CloseEvent;
  type MessageEvent = WS.MessageEvent;
  type WebSocketEventMap = WS.WebSocketEventMap;
  type EventListenerOptions = WS.EventListenerOptions;
  type AddressInfo = WS.AddressInfo;
  type ServerOptions<
    T extends SocketClass = SocketClass,
    U extends typeof IncomingMessage = typeof IncomingMessage,
  > = XwsServerOptions<T, U>;
  type Server<
    T extends SocketClass = SocketClass,
    U extends typeof IncomingMessage = typeof IncomingMessage,
  > = XwsServer<T, U>;
  type WebSocketServer<
    T extends SocketClass = SocketClass,
    U extends typeof IncomingMessage = typeof IncomingMessage,
  > = XwsServer<T, U>;
  type WebSocket = Socket;
}

// ws defines its constants and attributes as own, enumerable properties of its class and its
// prototype, and code can read their descriptors there, so xws's class has them too.
for (const name of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) {
  Object.defineProperty(WebSocket, name, Object.getOwnPropertyDescriptor(WS, name)!);
}

for (const [name, inherited] of Object.entries(Object.getOwnPropertyDescriptors(WS.prototype))) {
  if (!inherited.enumerable) continue;

  const own = Object.getOwnPropertyDescriptor(WebSocket.prototype, name);
  Object.defineProperty(WebSocket.prototype, name, own ? { ...own, enumerable: true } : inherited);
}
