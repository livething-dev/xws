# xws

A faster [`ws`](https://github.com/websockets/ws) for Node.js WebSocket servers. Same API, events,
options and types: change `from 'ws'` to `from 'xws'` and keep your code.

On a busy server, `xws` sends up to 7× more messages per CPU core than `ws`. It writes the messages
a socket gets in one event loop turn in one go, builds a broadcast frame once, and compresses it
once.

```sh
npm i xws ws
```

`ws` stays installed: `xws` needs it as a peer dependency.

Website: [xws.livething.dev](https://xws.livething.dev)

## Switch over

```js
// Before
import { WebSocketServer } from 'ws';
// After
import { WebSocketServer } from 'xws';
```

Change every import and `require` of `ws`, type imports too. Then read
[Differences from `ws`](#differences-from-ws): you may need `flush()` in one or two places.

## Requirements

- Node.js 22.12 or newer
- `ws` 8.5 or newer
- TypeScript 5.6 or newer for the types, 5.8 for CommonJS projects

## Broadcast faster

```js
import { PreparedFrame, WebSocket, WebSocketServer } from 'xws';

// Hold each socket's messages for up to 5 ms, then write them together.
const wss = new WebSocketServer({ port: 8080, batchDelay: 5 });

function broadcast(message) {
  // Build the frame once, for every client.
  const frame = new PreparedFrame(JSON.stringify(message));
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(frame);
  }
}
```

Both are optional. The [broadcasting guide](https://xws.livething.dev/broadcast) explains when each
one helps.

## Benchmarks

Messages one CPU core of the server handles per second. More is better.

| App shape                                    | `ws`    | `xws`     | `xws` + both settings |
| -------------------------------------------- | ------- | --------- | --------------------- |
| 20 updates at once to each of 50 clients     | 257,000 | 1,830,000 | 2,620,000             |
| 100 updates at a time to one client          | 408,000 | 1,850,000 | 2,300,000             |
| A 4 KB message to 200 clients, compressed    | 16,700  | 121,000   | 333,000               |
| One message to everyone in a 500-person room | 225,000 | 236,000   | 1,520,000             |

Reading messages, new connections, heartbeats and big binary messages cost the same as in `ws`.
See [all the numbers, the method and how to run it](https://xws.livething.dev/benchmarks).

## What xws adds

- **`batchDelay`** (server option, ms): holds a socket's messages for a few ms, then writes them in
  one go. Each message arrives up to that much later.
- **`PreparedFrame`**: builds a message once, for many sockets.
- **`socket.beforeWrite`**: runs before a socket's messages go to the network. Return `false` to
  drop them; their callbacks get an error, and the socket stays open.
- **`socket.flush()`**: writes the messages a socket holds now.
- **`batchWrites: false`** (server option): turns batching off.

The rest is the API of `ws`, and [its docs](https://github.com/websockets/ws/blob/master/doc/ws.md)
cover it.

## Differences from ws

- **Messages go out when the turn ends.** `send()` holds a message and writes it with the others
  when the event loop turn ends, in the same order. If you exit the process right after `send()`,
  or write to the raw socket between sends, call `flush()` first.
- **Compressed bytes are not the same.** A message compressed once for many sockets has other bytes
  on the wire than `ws` would send. Clients read the same messages. `batchWrites: false` gives you
  the `ws` bytes back.
- **Big binary frames are not copied.** A `PreparedFrame` keeps a view of bytes of 1 KiB or more.
  Don't change the buffer until it is sent, the same rule as `send()` in `ws`.
- **A huge `maxPayload` stays a limit.** In `ws`, a `maxPayload` above 2³¹ − 1 silently turns the
  limit off. In `xws` it is still a limit.

## Status

`xws` is in alpha. Every change runs the test suite of `ws` against `xws`, on the lowest and the
newest `ws` it supports.

## License

MIT. Built on [`ws`](https://github.com/websockets/ws), by its authors.
