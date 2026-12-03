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

export * from 'ws';
export { PreparedFrame, WebSocket, WebSocketServer };
export { WebSocket as 'module.exports' };
export default WebSocket;
export type { PreparedFrameOptions } from './frames.ts';
export type { ServerOptions } from './server.ts';
export type { SendOptions } from './websocket.ts';
