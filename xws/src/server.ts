import { WebSocketServer as WsServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { ServerOptions as WsServerOptions } from 'ws';
import { WebSocket } from './websocket.ts';

/** The options of a `WebSocketServer`. */
export interface ServerOptions<
  T extends typeof WebSocket = typeof WebSocket,
  U extends typeof IncomingMessage = typeof IncomingMessage,
> extends WsServerOptions<T, U> {
  /** The `batchWrites` of the sockets this server accepts. Default: `true`. */
  batchWrites?: boolean;
}

type UpgradeArgs<T extends typeof WebSocket, U extends typeof IncomingMessage> = [
  request: InstanceType<U>,
  socket: Duplex,
  upgradeHead: Buffer,
  callback: (client: InstanceType<T>, request: InstanceType<U>) => void,
];

/** A `ws` WebSocketServer whose sockets are xws sockets, unless `options.WebSocket` says else. */
export class WebSocketServer<
  T extends typeof WebSocket = typeof WebSocket,
  U extends typeof IncomingMessage = typeof IncomingMessage,
> extends WsServer<T, U> {
  declare options: ServerOptions<T, U>;

  constructor(options?: ServerOptions<T, U>, callback?: () => void) {
    super(
      { ...options, WebSocket: options?.WebSocket ?? WebSocket } as ServerOptions<T, U>,
      callback,
    );
  }

  // Rest parameters, since this keeps ws's signature of four.
  override handleUpgrade(...args: UpgradeArgs<T, U>): void {
    if (this.options.batchWrites !== false) {
      super.handleUpgrade(...args);
      return;
    }

    const [request, socket, upgradeHead, callback] = args;
    super.handleUpgrade(request, socket, upgradeHead, (client, upgradeRequest) => {
      client.batchWrites = false;
      callback(client, upgradeRequest);
    });
  }
}
