// Type-checks the built .d.ts as an older CommonJS app does, with `moduleResolution: node10`.
import WebSocket, { createWebSocketStream, PreparedFrame, WebSocketServer } from 'xws';
import type { RawData, ServerOptions } from 'xws';

const options: ServerOptions = { port: 0, batchWrites: false };
const server = new WebSocketServer(options);

server.on('connection', (socket) => {
  socket.on('message', (data: RawData, isBinary) => socket.send(data, { binary: isBinary }));
  socket.send(new PreparedFrame('ready'));
  createWebSocketStream(socket).end();
});

export const OPEN: number = WebSocket.OPEN;
