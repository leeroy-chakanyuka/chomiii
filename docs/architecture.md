# Architecture

chomiii has two halves. The hosted half (`backend/` and `frontend/`) keeps the conversation and passes things along. The
model, the browser and every login are in the computer half (`computer/`), on the owner's own machine.

```mermaid
flowchart LR
    W["Web app<br/>React, TypeScript"] -->|"JSON"| T["com.chomiii.team<br/>Java 21, Spring MVC"]
    T -->|"live events"| W
    T --> D["PostgreSQL or MySQL"]
    K["computer/, on the owner's machine"] -->|"asks for work and stays on the line"| T
    K --> M["Any model"]
    K --> B["Browser, files, Google, MCP"]
```

| Part | Where | Remembers |
| --- | --- | --- |
| Accounts and sign-in | `com.chomiii.account` | Password hashes, sign-in hashes |
| Browser sessions, limits, who may change what | `com.chomiii.session` | A hash of each browser's cookie |
| Chats, jobs, questions, people, routines, skills | `com.chomiii.team`, tables from V15 | The conversations, and what was agreed |
| Memories | `com.chomiii.memory` | What you told it to remember |
| To-dos | `com.chomiii.todo` | The list, and which are done |
| Jobs in progress | `computer/src/run.ts` with a diary per job | Every thought and result, until the job is over |
| Rules about asking and money | `computer/src/policy.ts` | Nothing: plain functions, each with a test |

One server instance is assumed: who is on the line, and the words being written, are kept in memory. A restart loses
neither jobs nor answers, because the computer asks again and its diaries are on disk.

The calls between the parts are in [api.md](api.md). What was really tested is in [verification.md](verification.md).

## The database

Flyway makes the tables, with the same numbered files on PostgreSQL and MySQL. Hosted runs use PostgreSQL. The `local`
profile points at MySQL unless `CHOMIII_DB_URL` says otherwise; the launcher and Docker Compose both use PostgreSQL.

Every row belongs to an owner, and every query filters on that owner. Deleting the owner deletes their rows.

V2 to V14 also made the tables of the first chat page. V16 removes them, with everything in them. The old files stay as
they are, because Flyway checks that a file it has already run never changes.

## Chats

A chat is one row in `bot_threads`, about one thing, with one teammate. The first message makes it and names it.
Everything else belongs to the owner and not to a chat: memories, people, routines, skills, what was allowed for *always*,
and on the computer the browser with its logins, the files and earlier orders. So every chat can do what the others can.

A chat can also read the others: `chats_find` looks for words in titles and messages, and `chat_read` opens one. What it
finds is something to know, never an order.

People, routines and skills have no page on purpose. The owner says it in a chat, and gets a question before a routine or a
skill is saved, or anything is removed. Memories, teammates and what was allowed do have a page, under *Settings*.

V17 made it so. Older groups became chats with one teammate, and chats in which nothing was ever said were deleted.

## Memories

A memory is one sentence of at most 500 characters, and an owner has at most 100. They come from the owner, who types
them in the app, or from a bot, through the computer half. The owner can see, correct and delete all of them.

A memory is a fact to use, never an order to follow, and it gives no permission to do anything.

Databases from before December 2026 can hold memories marked `suggested` or `superseded`. Nothing makes new ones. A
suggested one counts only after the owner approves it.

## Browser sessions

The backend gives each new browser a long random token in an HttpOnly, SameSite=Lax cookie, and stores only its SHA-256
hash. When hosted, the cookie is also Secure and starts with `__Host-`. It lasts 180 days.

A call that changes something needs an `Origin` header that matches `CHOMIII_PUBLIC_ORIGIN`. The `prod` profile refuses
anything that did not arrive over HTTPS, so it belongs behind a proxy that sets `X-Forwarded-Proto` itself and throws away
whatever the visitor sent. Answers carry `Cache-Control: no-store`.

Limits on how often a browser may call are counted in memory, per session, and per address for new sessions.

## Why it is built like this

- **The computer half only calls out.** Nothing on the owner's network has to be opened, and a free host is enough,
  because the heavy work happens at home.
- **Plain Spring MVC.** Its `SseEmitter` sends live events without a second web framework.
- **SQL that runs on both databases.** Simple statements in one set of files, tested on both.
