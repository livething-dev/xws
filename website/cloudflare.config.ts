import { defineConfig } from 'cf/config';

// A Worker that only serves the built site, with no script. Deploy with `pnpm deploy:site`.
// The account comes from CLOUDFLARE_ACCOUNT_ID.
export default defineConfig({
  worker: {
    name: 'xws-website',
    compatibilityDate: '2026-12-09',
    domains: ['xws.livething.dev'],
    assets: { htmlHandling: 'drop-trailing-slash', notFoundHandling: '404-page' },
  },
});
