# xws

A faster [`ws`](https://github.com/websockets/ws) for Node.js WebSocket servers, with the same API.
Change `from 'ws'` to `from 'xws'` and keep your code.

- **Use it:** [the package README](xws/README.md), or the website,
  [xws.livething.dev](https://xws.livething.dev).
- **Install:** `npm i xws ws`

## This repository

| Folder     | What it is                                                                       |
| ---------- | -------------------------------------------------------------------------------- |
| `xws/`     | The `xws` package, its tests, and the benchmark against `ws` (`xws/bench`).      |
| `website/` | The site at xws.livething.dev, built with Astro. It deploys when `main` changes. |

Work happens on `develop`. To set it up, use Node.js 24 and pnpm:

```sh
pnpm install
pnpm test
pnpm --dir xws test:ws-suite   # the test suite of ws, run against xws
pnpm --dir xws bench           # xws vs ws
```

## License

MIT
