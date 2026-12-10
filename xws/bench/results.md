# Benchmark results

Run on 2026-12-10 with `pnpm bench` at commit 9e8b804. Server: AWS `c7i.xlarge` (4 vCPUs). Clients:
a second `c7i.2xlarge` in the same zone, over the private network. Ubuntu 24.04, Node 24.12.0, ws
8.23.1. Median of 5 runs after one warm-up; each run starts a new server process.

Numbers are what one CPU core of the server handles per second (more is better), from
`process.cpuUsage()`, except idle memory (less is better). "ws + native add-ons" is ws with
`bufferutil` and `utf-8-validate` installed.

| App shape                                                                                         | ws         | ws + native add-ons | xws          | xws + 5 ms batchDelay | xws + PreparedFrame | xws + PreparedFrame + 5 ms batchDelay |
| ------------------------------------------------------------------------------------------------- | ---------- | ------------------- | ------------ | --------------------- | ------------------- | ------------------------------------- |
| Group chat: one message to everyone in a 500-person room (messages delivered)                     | 225,000 /s | 230,000 /s          | 236,000 /s   | 1,330,000 /s          | 249,000 /s          | 1,520,000 /s                          |
| Busy group chat: a 500-person room gets a new message every millisecond (messages delivered)      | 231,000 /s | 237,000 /s          | 244,000 /s   | 630,000 /s            | 244,000 /s          | 694,000 /s                            |
| Busy clients: 20 updates at once to each of 50 clients (messages delivered)                       | 257,000 /s | 255,000 /s          | 1,830,000 /s | 2,340,000 /s          | 2,390,000 /s        | 2,620,000 /s                          |
| Streaming: 100 updates at a time to one client (messages delivered)                               | 408,000 /s | 385,000 /s          | 1,850,000 /s | 1,860,000 /s          | 2,340,000 /s        | 2,300,000 /s                          |
| Files and images: a 64 KiB binary message to 50 clients (messages delivered)                      | 45,800 /s  | 45,800 /s           | 45,800 /s    | 45,200 /s             | 44,500 /s           | 45,400 /s                             |
| Compressed updates: a 4 KB channel history to 200 clients, compression on (messages delivered)    | 16,700 /s  | 16,600 /s           | 121,000 /s   | 276,000 /s            | 140,000 /s          | 333,000 /s                            |
| Incoming chat: 500 clients send 200 messages each, and the server parses them (messages received) | 191,000 /s | 191,000 /s          | 189,000 /s   | —                     | —                   | —                                     |
| Reconnect storm: 5,000 clients connect at once (connections)                                      | 15,400 /s  | 15,500 /s           | 15,200 /s    | —                     | —                   | —                                     |
| Heartbeats: check that 10,000 connected clients are still there (clients checked)                 | 80,200 /s  | 79,000 /s           | 79,100 /s    | —                     | —                   | —                                     |
| Idle users: server memory for each of 10,000 connected clients (memory per connection)            | 6.56 KB    | 6.55 KB             | 6.82 KB      | —                     | —                   | —                                     |

`batchDelay` and `PreparedFrame` change only how the server sends, so the rows that send nothing
were not run with them.

## Noise

Running ws against itself on the files shape (15 runs each, alternating) gave medians within 0.5%
of each other. Between full runs, the incoming, storm and heartbeat rows move by about ±3%, and
idle memory, which is measured as the whole process's memory, by about ±5%.
