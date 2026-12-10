// The app shapes the benchmark runs. Each one is something a real app does, and the docs show
// one row for each.

export const chatMessage = JSON.stringify({
  type: 'message.created',
  channelId: 'general',
  message: { id: 'msg_2041', authorId: 'user_17', text: 'Standup moved to 10:30.', sentAt: 0 },
});

/** The last 30 messages of a channel, as an app sends them when someone opens it: about 4 KB. */
export const channelHistory = JSON.stringify({
  type: 'channel.history',
  channelId: 'general',
  messages: Array.from({ length: 30 }, (_, index) => ({
    id: `msg_${2000 + index}`,
    authorId: `user_${index % 7}`,
    text: `Notes from the planning call, part ${index}: the release moves to Thursday.`,
    sentAt: 1_764_000_000_000 + index * 60_000,
  })),
});

export const SHAPES = [
  {
    key: 'group-chat',
    title: 'Group chat: one message to everyone in a 500-person room',
    kind: 'broadcast',
    unit: 'messages delivered',
    connections: 500,
    rounds: 400,
    perTurn: 1,
  },
  {
    key: 'busy-room',
    title: 'Busy group chat: a 500-person room gets a new message every millisecond',
    kind: 'broadcast',
    unit: 'messages delivered',
    connections: 500,
    rounds: 500,
    perTurn: 1,
    interval: 1,
  },
  {
    key: 'busy-clients',
    title: 'Busy clients: 20 updates at once to each of 50 clients',
    kind: 'broadcast',
    unit: 'messages delivered',
    connections: 50,
    rounds: 400,
    perTurn: 20,
  },
  {
    key: 'streaming',
    title: 'Streaming: 100 updates at a time to one client',
    kind: 'broadcast',
    unit: 'messages delivered',
    connections: 1,
    rounds: 2000,
    perTurn: 100,
  },
  {
    key: 'files',
    title: 'Files and images: a 64 KiB binary message to 50 clients',
    kind: 'broadcast',
    unit: 'messages delivered',
    connections: 50,
    rounds: 1000,
    perTurn: 1,
    bytes: 64 * 1024,
  },
  {
    key: 'compressed',
    title: 'Compressed updates: a 4 KB channel history to 200 clients, compression on',
    kind: 'broadcast',
    unit: 'messages delivered',
    connections: 200,
    rounds: 200,
    perTurn: 1,
    payload: 'history',
    deflate: true,
  },
  {
    key: 'incoming',
    title: 'Incoming chat: 500 clients send 200 messages each, and the server parses them',
    kind: 'incoming',
    unit: 'messages received',
    connections: 500,
    perConnection: 200,
  },
  {
    key: 'storm',
    title: 'Reconnect storm: 5,000 clients connect at once',
    kind: 'storm',
    unit: 'connections',
    connections: 5000,
  },
  {
    key: 'heartbeats',
    title: 'Heartbeats: check that 10,000 connected clients are still there',
    kind: 'heartbeats',
    unit: 'clients checked',
    connections: 10_000,
    rounds: 10,
  },
  {
    key: 'idle',
    title: 'Idle users: server memory for each of 10,000 connected clients',
    kind: 'idle',
    unit: 'memory per connection',
    connections: 10_000,
  },
];
