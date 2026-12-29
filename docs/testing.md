# Testing

chomiii is built test-first. Write a test for what a person or another program can see, watch it fail for the right
reason, then make it pass. [verification.md](verification.md) records what was really run.

```mermaid
flowchart LR
    T["Write a failing test"] --> I["Smallest correct change"] --> R["Run it, and the tests around it"] --> E["Write down what you ran"]
```

## Backend (`cd backend`)

The Maven Wrapper is included: `mvnw.cmd` on Windows, `./mvnw` elsewhere.

| Command | What it proves | Needs |
| --- | --- | --- |
| `./mvnw test` | Everything that works without a database. The database tests are skipped | Java 21 |
| `./mvnw test` with `CHOMIII_DB_URL`, `CHOMIII_DB_USER` and `CHOMIII_DB_PASSWORD` set | The same, plus the API, ownership, sessions and jobs on a real PostgreSQL or MySQL | An empty database you can throw away |
| `./mvnw -Plocal-mysql verify` | The same, plus connecting to MySQL and running every migration there | A throwaway MySQL in the same three variables |
| `./mvnw verify` | Every migration on PostgreSQL 16 in a container | Docker |

`HostedSecurityTest` and `RateLimitTest` run on PostgreSQL only, because the hosted version does.

**Migrations.** The same files run on both databases, so one that changes data is tested on both.
`RemoveOldChatMigrationDatabaseTest` shows how to test one on a database that already has rows: it makes a schema of its
own, stops one version early, adds the old rows, migrates, and looks at what is left.

## Frontend (`cd frontend`)

Run `npm ci` first.

| Command | What it proves |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run build` | The code is clean, typed, and builds |
| `npm run test` | The pages, one by one, with a pretend server |
| `npm run test:browser` | What a person sees in Chromium when the server is away, and that the page opens by itself once it is back |
| `npm run test:browser:integration` | The whole app: a real backend, a real computer half, and a pretend world with a scripted model. No keys, no cost |

The last one needs `npm ci` in `computer/`, and a running backend that was started with
`CHOMIII_PUBLIC_ORIGIN=http://127.0.0.1:5175`. Set `BACKEND_URL` if it is not on port 8080.

## Computer (`cd computer`)

`npm run typecheck` and `npm test`. The 300 everyday situations use a real model and cost money: see
[the computer](computer.md) and [the scenarios](scenarios.md).

## Launcher

`npm ci` in `tools/launcher`, `frontend` and, if you want the computer half too, `computer`. Then
`node tools/launcher/smoke.mjs` starts the whole app with a throwaway database, makes a teammate and a memory, closes it
the way closing the window does, checks that nothing is left running, starts it again, and checks that both are still there.
Then it starts chomiii for other devices, and signs in from this computer's address on the network. It never touches your own
chomiii. PostgreSQL refuses to run as root, so use an ordinary user.

## Docker

```bash
docker compose config && docker compose up --build -d && docker compose ps
```

Open `http://localhost:5173`. Nobody has run this yet: see [verification.md](verification.md).

## Dependency checks

`npm audit --audit-level=high` in `frontend/` and `computer/`. CI also runs the OWASP check on the backend, and fails on a
score of 7 or higher.
