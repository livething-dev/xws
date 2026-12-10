import zlib from 'node:zlib';
import {
  FrameWriter,
  headerSize,
  OPCODE_BINARY,
  OPCODE_TEXT,
  payloadLength,
  PreparedFrame,
} from './frames.ts';
import type { Payload } from './frames.ts';

/** The part of `ws`'s permessage-deflate extension xws reads. The same from `ws` 8.5.0 on. */
export interface DeflateExtension {
  params: { server_no_context_takeover?: boolean; server_max_window_bits?: number | boolean };
  _threshold: number;
  _options: { zlibDeflateOptions?: zlib.ZlibOptions };
  _deflate: { reset(): void } | null;
  _maxPayload: number;
}

/** A message bigger than this is left to `ws`, which compresses it on the thread pool. */
const SHARED_BYTES = 64 * 1024;

/** RSV1, the bit that marks a compressed message. */
const COMPRESSED = 0x40;

/** Strings sent this turn, and their compressed frames by kind. `null`: sent to one socket so far. */
const thisTurn = new Map<string, Map<number, Buffer> | null>();

const preparedFrames = new WeakMap<PreparedFrame, Map<number, Buffer>>();

/**
 * Compresses with a fresh window, as RFC 7692 lets a sender do even when the client keeps its own:
 * the frame refers to nothing sent before it, so every client can read the same bytes.
 */
function compress(payload: Payload, binary: boolean, options: zlib.ZlibOptions): Buffer {
  const compressed = zlib.deflateRawSync(payload, {
    ...options,
    finishFlush: zlib.constants.Z_SYNC_FLUSH,
  });
  // A message leaves out the 00 00 ff ff that ends a sync flush, as RFC 7692 says.
  const length = compressed.byteLength - 4;
  const writer = new FrameWriter(Buffer.allocUnsafe(headerSize(length) + length));
  writer.header(binary ? OPCODE_BINARY : OPCODE_TEXT, length);
  writer.target[0]! |= COMPRESSED;
  writer.payload(compressed.subarray(0, length));

  return writer.target;
}

/**
 * Whether this message is worth compressing once to share: a `PreparedFrame`, or a string sent
 * before in this turn. So a message for one socket keeps `ws`'s compression. Bytes are not shared,
 * since the caller may change them between sends. Call it on every send of a string, busy socket
 * or not, so the first socket that gets it is the only one left to `ws`.
 */
export function shareable(data: unknown): boolean {
  if (data instanceof PreparedFrame) return true;

  if (typeof data !== 'string') return false;

  if (thisTurn.has(data)) return true;

  if (thisTurn.size === 0) setImmediate(() => thisTurn.clear());

  thisTurn.set(data, null);

  return false;
}

/**
 * The compressed frame of a shareable message, built once and shared by every socket that gets
 * it, or `undefined` to let `ws` compress it for this socket alone.
 */
export function sharedFrame(
  extension: DeflateExtension,
  data: string | PreparedFrame,
  binary: boolean,
): Buffer | undefined {
  const prepared = data instanceof PreparedFrame;
  const payload = prepared ? data.data : data;
  const length = payloadLength(payload);
  if (length > SHARED_BYTES) return undefined;

  if (extension.params.server_no_context_takeover && length < extension._threshold) {
    return undefined;
  }

  const bits = extension.params.server_max_window_bits;
  const windowBits = typeof bits === 'number' ? bits : zlib.constants.Z_DEFAULT_WINDOWBITS;
  // zlib can't make a raw deflate stream with an 8-bit window.
  if (windowBits < 9) return undefined;

  let frames = prepared ? preparedFrames.get(data) : thisTurn.get(data);
  if (!frames) {
    frames = new Map();
    if (prepared) preparedFrames.set(data, frames);
    else thisTurn.set(data, frames);
  }

  const kind = (binary ? 16 : 0) + windowBits;
  let frame = frames.get(kind);
  if (!frame) {
    frame = compress(payload, binary, { ...extension._options.zlibDeflateOptions, windowBits });
    frames.set(kind, frame);
  }

  return frame;
}
