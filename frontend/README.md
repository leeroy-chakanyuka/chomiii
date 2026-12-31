# chomiii web app

The React and TypeScript page you open on your phone or laptop. It talks to the Java server in `../backend` through
`/api`, and listens to a stream of live events, so answers and steps appear as they happen. It holds no model key.

```bash
npm ci
npm run dev
```

Open <http://localhost:5173>. The page sends `/api` to `BACKEND_URL`, which is `http://localhost:8080` unless you set it. The
[main README](../README.md) says how to start the server.

| Command | What it does |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build` | The quick checks |
| `npm run test:browser` | The page in a real browser, without a server |
| `npm run test:browser:integration` | The whole app. [Testing](../docs/testing.md) says what must be running |

Answers are shown as Markdown. Raw HTML and pictures from other sites are not shown. The calls are in the
[API reference](../docs/api.md).

## The demo: the whole page with no server

```bash
npm run demo
```

Every screen works on made-up data: no server, no computer, no model. Start a new chat, say anything, and one job
plays from start to finish, waiting for your yes where the real one does. What it says was kept from a real run of
the pretend demo in `computer/demo`. Add `?demo=states`, `empty`, `offline`, `unpaired` or `signin` to the address
to see the other situations. It lives in `src/demo`.
