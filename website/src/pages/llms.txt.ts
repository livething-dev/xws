import type { APIContext } from 'astro';
import { npm, repo } from '../data/links';

export function GET(context: APIContext): Response {
  return new Response(`# xws

> A drop-in replacement for the ws WebSocket library for Node.js. Same API, events, options and types. On a busy server it sends up to 7x more messages per CPU core.

## Switch from ws

- Install xws and keep ws, which xws needs as a peer dependency: \`npm i xws ws\`.
- Change every import and require of 'ws' to 'xws'.
- Needs Node.js 22.12 or newer, ws 8.5 or newer, and TypeScript 5.6 or newer (5.8 for CommonJS).

## Differences from ws

- send() holds a message and writes it with the others when the event loop turn ends, in the same order. Call socket.flush() before process.exit() or before writing to the raw socket.
- With compression on, a message sent to many sockets in one turn is compressed once, so the bytes on the wire differ. batchWrites: false gives the ws bytes back.
- A PreparedFrame keeps a view of binary data of 1 KiB or more. Don't change the buffer until it is sent.
- A maxPayload above 2^31 - 1 stays a limit. In ws it turns the limit off.

## What xws adds

- batchDelay (server option, ms): hold a socket's messages for a few ms, then write them in one go.
- PreparedFrame: build a message once and send it to many sockets.
- socket.beforeWrite: return false to drop the messages about to be written.
- socket.flush(): write the held messages now.
- batchWrites: false (server option): turn batching off.

## Links

- [Website](${new URL('/', context.site)}): switching, the added API, differences from ws, and questions.
- [Benchmarks](${new URL('/benchmarks', context.site)}): every number, the method, and how to run it.
- [Broadcasting guide](${new URL('/broadcast', context.site)}): sending one message to many clients fast.
- [npm](${npm})
- [GitHub](${repo})
`);
}
