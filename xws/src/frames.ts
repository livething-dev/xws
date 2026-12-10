export const OPCODE_TEXT = 1;
export const OPCODE_BINARY = 2;

/** Not a WebSocket opcode: the payload is a whole frame, header included. */
export const OPCODE_FRAMED = 0;

export type Payload = string | Uint8Array;

/**
 * Held frames smaller than this on average are copied into one buffer, which costs less than a
 * piece of a write each. Bigger ones go as corked writes, with no copy. Bytes this big are never
 * copied: a socket doesn't hold them, and a `PreparedFrame` keeps a view of them.
 */
export const COPY_BYTES = 1024;

export function payloadLength(payload: Payload): number {
  return typeof payload === 'string' ? Buffer.byteLength(payload) : payload.byteLength;
}

export function headerSize(length: number): number {
  if (length < 126) return 2;

  return length < 65_536 ? 4 : 10;
}

/** Writes unmasked frames, the kind a server sends, one after another into one buffer. */
export class FrameWriter {
  readonly target: Buffer;
  at = 0;

  constructor(target: Buffer) {
    this.target = target;
  }

  header(opcode: number, length: number): void {
    const { target, at } = this;
    target[at] = 0x80 | opcode;
    if (length < 126) {
      target[at + 1] = length;
      this.at += 2;
    } else if (length < 65_536) {
      target[at + 1] = 126;
      target.writeUInt16BE(length, at + 2);
      this.at += 4;
    } else {
      target[at + 1] = 127;
      target.writeUInt32BE(Math.floor(length / 2 ** 32), at + 2);
      target.writeUInt32BE(length >>> 0, at + 6);
      this.at += 10;
    }
  }

  payload(payload: Payload): void {
    if (typeof payload === 'string') {
      this.at += this.target.write(payload, this.at);
      return;
    }

    this.target.set(payload, this.at);
    this.at += payload.byteLength;
  }
}

export function headerBuffer(opcode: number, length: number): Buffer {
  const writer = new FrameWriter(Buffer.allocUnsafe(headerSize(length)));
  writer.header(opcode, length);

  return writer.target;
}

/** Options of a prepared frame. */
export interface PreparedFrameOptions {
  /** Send the data as a binary message. Default: `true` for bytes, `false` for a string. */
  binary?: boolean;
}

/**
 * One message built once to send to many sockets. On a socket that batches its writes, every
 * send copies the same finished frame, so the header and the UTF-8 bytes are made only once. On
 * any other socket, `send()` sends `data` as `ws` does. It helps text and small messages most: bytes
 * of 1 KiB or more go out as `ws` sends them. Bytes under 1 KiB are copied when the frame is made,
 * so the caller may reuse its buffer. Bigger bytes are not copied: as with `ws`'s `send()`, don't
 * change the buffer until every send of the frame has gone out.
 */
export class PreparedFrame {
  readonly data: Payload;
  readonly binary: boolean;
  #wire: Buffer | undefined;

  constructor(data: string | ArrayBuffer | ArrayBufferView, options: PreparedFrameOptions = {}) {
    this.binary = options.binary ?? typeof data !== 'string';
    if (typeof data === 'string') {
      this.data = data;
      return;
    }

    // Big bytes go out as `ws` sends them, never as the finished frame, so copying them would only
    // cost time.
    const bytes = toBytes(data);
    if (bytes.byteLength >= COPY_BYTES) {
      this.data = bytes;
      return;
    }

    // Small bytes are copied into the frame now, so it keeps them if the caller reuses its buffer,
    // and `data` is a view of that one copy.
    const wire = this.#build(bytes);
    this.data = wire.subarray(wire.byteLength - data.byteLength);
  }

  /** The whole frame, header included. Built on first use for a string or big bytes. */
  get wire(): Buffer {
    return this.#wire ?? this.#build(this.data);
  }

  #build(payload: Payload): Buffer {
    const length = payloadLength(payload);
    const writer = new FrameWriter(Buffer.allocUnsafe(headerSize(length) + length));
    writer.header(this.binary ? OPCODE_BINARY : OPCODE_TEXT, length);
    writer.payload(payload);
    this.#wire = writer.target;

    return this.#wire;
  }
}

/** A view of the bytes of `data`, with no copy. */
export function toBytes(data: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (data instanceof Uint8Array) return data;

  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }

  return new Uint8Array(data);
}
