// Type-checks the built .d.ts the way an app that uses ws does, with skipLibCheck off.
import WebSocket, { PreparedFrame, WebSocketServer } from 'xws';
import type { RawData, Server } from 'xws';

const server: Server = new WebSocketServer({ port: 0, batchWrites: false });
const options: WebSocket.ClientOptions = { handshakeTimeout: 1000 };
const fromClass: WebSocket.WebSocketServer = new WebSocket.Server({ noServer: true });

server.on('connection', (socket) => {
  socket.beforeWrite = () => socket.bufferedAmount < 1024;
  socket.on('message', (data: WebSocket.RawData, isBinary) => {
    const same: RawData = data;
    socket.send(same, { binary: isBinary });
  });
  socket.send(new PreparedFrame('ready'));
  // @ts-expect-error As with ws, a plain object is not data to send.
  socket.send({ text: 'ready' });
});

export { fromClass, options };
