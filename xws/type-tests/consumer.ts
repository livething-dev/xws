// Type-checks the built .d.ts the way an app that uses ws does, with skipLibCheck off.
import WebSocket, { PreparedFrame, WebSocketServer } from 'xws';
import type { RawData } from 'xws';

const server = new WebSocketServer({ port: 0, batchWrites: false });
const options: WebSocket.ClientOptions = { handshakeTimeout: 1000 };
const fromClass: WebSocket.WebSocketServer = new WebSocket.Server({ noServer: true });

server.on('connection', (socket) => {
  socket.beforeWrite = () => socket.bufferedAmount < 1024;
  socket.on('message', (data: WebSocket.RawData, isBinary) => {
    const same: RawData = data;
    socket.send(same, { binary: isBinary });
  });
  socket.send(new PreparedFrame('ready'));
});

export { fromClass, options };
