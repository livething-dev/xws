import * as ws from 'ws';
import { PreparedFrame } from './frames.ts';
import { WebSocketServer } from './server.ts';
import { WebSocket } from './websocket.ts';

// `require('xws')` returns the WebSocket class, as `require('ws')` does, so every other export
// hangs off the class too: `ws`'s own (`Sender`, `createWebSocketStream`...) and xws's.
for (const [name, value] of Object.entries(ws)) {
  if (name !== 'default') Object.assign(WebSocket, { [name]: value });
}

WebSocket.WebSocket = WebSocket;
WebSocket.WebSocketServer = WebSocketServer;
WebSocket.Server = WebSocketServer;

// Named, not `export * from 'ws'`: TypeScript refuses `export *` of `@types/ws`, an `export =`
// module, under `moduleResolution: node10`, and drops every name with it.
export const { createWebSocketStream } = ws;
// `ws` exports these with no types in `@types/ws`. `ws` 8.5.0 has only `Receiver` and `Sender`.
export const { extension, PerMessageDeflate, Receiver, Sender, subprotocol } =
  ws as unknown as Record<string, unknown>;
export { PreparedFrame, WebSocket, WebSocketServer };
export { WebSocket as 'module.exports' };
export default WebSocket;
// A type only: `ws`'s ESM exports have no `Server` either.
export type { WebSocketServer as Server };
export type {
  AddressInfo,
  CertMeta,
  ClientOptions,
  CloseEvent,
  Data,
  ErrorEvent,
  Event,
  EventListenerOptions,
  FinishRequestCallback,
  MessageEvent,
  PerMessageDeflateOptions,
  RawData,
  VerifyClientCallbackAsync,
  VerifyClientCallbackSync,
} from 'ws';
export type { PreparedFrameOptions } from './frames.ts';
export type { ServerOptions } from './server.ts';
export type { SendOptions } from './websocket.ts';
