import sitemap from '@astrojs/sitemap';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, fontProviders } from 'astro/config';

const files = './node_modules/@fontsource';

export default defineConfig({
  // The canonical URL, the Open Graph URLs and the sitemap need the site's origin. Set SITE_URL
  // to test a build on another host.
  site: process.env.SITE_URL ?? 'https://xws.livething.dev',
  trailingSlash: 'never',
  prefetch: { prefetchAll: true },
  integrations: [svelte(), sitemap()],
  build: { inlineStylesheets: 'always', format: 'file' },
  vite: { plugins: [tailwindcss()] },
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Instrument Sans',
      cssVariable: '--font-instrument',
      fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif'],
      options: {
        variants: [
          {
            weight: '400 700',
            style: 'normal',
            src: [
              `${files}-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2`,
            ],
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'DM Mono',
      cssVariable: '--font-dm-mono',
      fallbacks: ['ui-monospace', 'monospace'],
      options: {
        variants: [400, 500].map((weight) => ({
          weight,
          style: 'normal',
          src: [`${files}/dm-mono/files/dm-mono-latin-${weight}-normal.woff2`],
        })),
      },
    },
  ],
});
