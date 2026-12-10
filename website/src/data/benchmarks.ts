// From xws/bench/results.md. Messages handled per second by one CPU core of the server.

type SeriesKey = 'ws' | 'xws' | 'delay' | 'prepared' | 'both';

export interface Series {
  key: SeriesKey;
  name: string;
  note: string;
}

export interface Scenario {
  id: string;
  tab: string;
  title: string;
  values: Record<SeriesKey, number>;
}

export const series: Series[] = [
  { key: 'ws', name: 'ws', note: 'Where you start' },
  { key: 'xws', name: 'xws', note: 'Only the import changed' },
  { key: 'delay', name: 'xws + batchDelay', note: 'Groups messages for up to 5 ms' },
  { key: 'prepared', name: 'xws + PreparedFrame', note: 'Builds each message once' },
  { key: 'both', name: 'xws + both', note: 'Both settings on' },
];

export const scenarios: Scenario[] = [
  {
    id: 'busy-clients',
    tab: 'Busy clients',
    title: '20 updates at once to each of 50 clients',
    values: { ws: 257_000, xws: 1_830_000, delay: 2_340_000, prepared: 2_390_000, both: 2_620_000 },
  },
  {
    id: 'streaming',
    tab: 'Streaming',
    title: '100 updates at a time to one client',
    values: { ws: 408_000, xws: 1_850_000, delay: 1_860_000, prepared: 2_340_000, both: 2_300_000 },
  },
  {
    id: 'compressed',
    tab: 'Compressed',
    title: 'A 4 KB channel history to 200 clients, with compression on',
    values: { ws: 16_700, xws: 121_000, delay: 276_000, prepared: 140_000, both: 333_000 },
  },
  {
    id: 'group-chat',
    tab: 'Group chat',
    title: 'One message to everyone in a 500-person room',
    values: { ws: 225_000, xws: 236_000, delay: 1_330_000, prepared: 249_000, both: 1_520_000 },
  },
  {
    id: 'busy-room',
    tab: 'Busy room',
    title: 'A 500-person room that gets a new message every millisecond',
    values: { ws: 231_000, xws: 244_000, delay: 630_000, prepared: 244_000, both: 694_000 },
  },
  {
    id: 'files',
    tab: 'Files',
    title: 'A 64 KiB image or file to 50 clients',
    values: { ws: 45_800, xws: 45_800, delay: 45_200, prepared: 44_500, both: 45_400 },
  },
];

export interface SameRow {
  shape: string;
  unit: string;
  ws: string;
  xws: string;
  why: string;
}

export const sameAsWs: SameRow[] = [
  {
    shape: 'Incoming chat: 500 clients send 200 messages each',
    unit: 'messages read',
    ws: '191,000 /s',
    xws: '189,000 /s',
    why: 'Reading messages runs the same code.',
  },
  {
    shape: 'Reconnect storm: 5,000 clients connect at once',
    unit: 'connections',
    ws: '15,400 /s',
    xws: '15,200 /s',
    why: 'The handshake runs the same code.',
  },
  {
    shape: 'Heartbeats: check 10,000 clients are still there',
    unit: 'clients checked',
    ws: '80,200 /s',
    xws: '79,100 /s',
    why: 'Pings and pongs run the same code.',
  },
  {
    shape: 'Idle users: memory for each of 10,000 clients',
    unit: 'per connection',
    ws: '6.56 KB',
    xws: '6.82 KB',
    why: 'Inside the ±5% this test moves between runs.',
  },
];

/** Every row of results.md, as it reads there. `null` is a setting that does not apply. */
export interface FullRow {
  shape: string;
  unit: string;
  cells: (string | null)[];
}

export const fullColumns = [
  'ws',
  'ws + native add-ons',
  'xws',
  'xws + 5 ms batchDelay',
  'xws + PreparedFrame',
  'xws + PreparedFrame + 5 ms batchDelay',
];

export const fullRows: FullRow[] = [
  {
    shape: 'Group chat: one message to everyone in a 500-person room',
    unit: 'messages delivered',
    cells: ['225,000', '230,000', '236,000', '1,330,000', '249,000', '1,520,000'],
  },
  {
    shape: 'Busy group chat: a 500-person room gets a new message every millisecond',
    unit: 'messages delivered',
    cells: ['231,000', '237,000', '244,000', '630,000', '244,000', '694,000'],
  },
  {
    shape: 'Busy clients: 20 updates at once to each of 50 clients',
    unit: 'messages delivered',
    cells: ['257,000', '255,000', '1,830,000', '2,340,000', '2,390,000', '2,620,000'],
  },
  {
    shape: 'Streaming: 100 updates at a time to one client',
    unit: 'messages delivered',
    cells: ['408,000', '385,000', '1,850,000', '1,860,000', '2,340,000', '2,300,000'],
  },
  {
    shape: 'Files and images: a 64 KiB binary message to 50 clients',
    unit: 'messages delivered',
    cells: ['45,800', '45,800', '45,800', '45,200', '44,500', '45,400'],
  },
  {
    shape: 'Compressed updates: a 4 KB channel history to 200 clients, compression on',
    unit: 'messages delivered',
    cells: ['16,700', '16,600', '121,000', '276,000', '140,000', '333,000'],
  },
  {
    shape: 'Incoming chat: 500 clients send 200 messages each, and the server parses them',
    unit: 'messages received',
    cells: ['191,000', '191,000', '189,000', null, null, null],
  },
  {
    shape: 'Reconnect storm: 5,000 clients connect at once',
    unit: 'connections',
    cells: ['15,400', '15,500', '15,200', null, null, null],
  },
  {
    shape: 'Heartbeats: check that 10,000 connected clients are still there',
    unit: 'clients checked',
    cells: ['80,200', '79,000', '79,100', null, null, null],
  },
  {
    shape: 'Idle users: server memory for each of 10,000 connected clients',
    unit: 'memory per connection, less is better',
    cells: ['6.56 KB', '6.55 KB', '6.82 KB', null, null, null],
  },
];
