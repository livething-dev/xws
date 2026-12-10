// @ts-check

/** @type {import('prettier').Config} */
const config = {
  arrowParens: 'always',
  bracketSpacing: true,
  jsxSingleQuote: false,
  quoteProps: 'as-needed',
  singleQuote: true,
  semi: true,
  printWidth: 100,
  useTabs: false,
  tabWidth: 2,
  trailingComma: 'all',
  // The Tailwind plugin must come last.
  plugins: [
    '@ianvs/prettier-plugin-sort-imports',
    'prettier-plugin-astro',
    'prettier-plugin-svelte',
    'prettier-plugin-tailwindcss',
  ],
  tailwindStylesheet: './website/src/styles/global.css',
  importOrder: [
    '<THIRD_PARTY_MODULES>',
    '<TYPES><THIRD_PARTY_MODULES>',
    '<TYPES>',
    '^[.]',
    '<TYPES>^[.]',
    '',
  ],
};

export default config;
