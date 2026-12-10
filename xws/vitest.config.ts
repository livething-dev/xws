import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const lowestWs = fileURLToPath(new URL('node_modules/ws-lowest/wrapper.mjs', import.meta.url));

// Every spec runs on the newest `ws` and on the lowest one in the peer range.
export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: 'ws-newest', include: ['src/**/*.spec.ts'] } },
      {
        extends: true,
        test: {
          name: 'ws-lowest',
          include: ['src/**/*.spec.ts'],
          alias: { ws: lowestWs },
          server: { deps: { inline: [/ws-lowest/] } },
        },
      },
    ],
  },
});
