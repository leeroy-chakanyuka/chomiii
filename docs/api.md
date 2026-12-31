# API reference

The browser calls `/api` on its own address. Answers are JSON. Errors are `application/problem+json` (RFC 7807).
`GET /api/health` returns `{"status":"UP","service":"chomiii"}` and needs no session.

## Sessions

The first call a browser makes, for example `GET /api/account`, gives it a random `chomiii_session` cookie. Hosted over
HTTPS it is called `__Host-chomiii_session` and is Secure. Both are HttpOnly with `SameSite=Lax` and `Path=/`. Only a hash
of the token is stored. Every read and write checks the owner, so somebody else's ID looks like one that does not exist.

Calls that change something need an `Origin` header that matches `CHOMIII_PUBLIC_ORIGIN`. On your own machine
`localhost` and `127.0.0.1` count as the same on the same port. The hosted version needs HTTPS and a proxy that replaces
any forwarding headers the visitor sent. Answers carry `Cache-Control: no-store`.

| Status | When |
| --- | --- |
| `400` | Something in the call is missing or wrong, or a hosted call did not come over HTTPS |
| `401` | A change without a session, or the call needs a signed-in account |
| `403` | The wrong `Origin`, or none |
| `404` | It does not exist, or it belongs to somebody else |
| `410` | It was deleted while a job was still busy with it |
| `409` | It clashes with what is there, such as a full list of memories |
| `429` | Too many calls. Wait for the seconds in `Retry-After` |

## Memories

| Call | Body | What it does |
| --- | --- | --- |
| `GET /api/memories` | | All of them, at most 100 |
| `POST /api/memories` | `{ content }` | Saves one. `201` |
| `PUT /api/memories/{id}` | `{ content }` | Corrects one |
| `DELETE /api/memories/{id}` | | Deletes one. `204` |
| `DELETE /api/memories` | | Deletes all of them. `204` |
| `POST /api/memories/{id}/approve` | | Makes a suggested memory count |
| `POST /api/memories/{id}/approve-replacement` | `{ supersededMemoryId }` | The same, and marks the one it replaces as `superseded` |

A memory has `id`, `content`, `source`, `status` (`active`, `suggested` or `superseded`), `confidence`, `supersededBy`,
`createdAt` and `updatedAt`. `content` is 1 to 500 characters after trimming. Nothing makes new suggestions; the two
approve calls are for ones already in the database.

## Accounts, teammates and the computer

The rules above about cookies, `Origin` and owners apply here too. In the `prod` profile
every call below needs a signed-in account, except the account calls themselves and the two that pair a computer.

### Your account

| Call | Body | What it does |
| --- | --- | --- |
| `GET /api/account` | | Who is signed in, and whether accounts are needed here |
| `POST /api/account` | `{ email, password, code }` | Makes an account and signs in. `code` is `CHOMIII_SETUP_CODE` |
| `POST /api/account/login` | `{ email, password }` | Signs in |
| `POST /api/account/logout` | | Signs out |
| `DELETE /api/account` | | Deletes the account and everything in it |

### Chats, for the web app

In these addresses a chat is called a `thread`, a job is a `run`, and a teammate is a `bot`.

| Call | Body | What it does |
| --- | --- | --- |
| `POST /api/team/begin` | | Makes chomiii itself, the first teammate, if it is not there. Safe to repeat |
| `GET /api/team/state` | | Teammates, the 50 newest chats, open questions, and whether the computer is connected. Older chats that are busy or wait for you are in it too. `more` says that there are more |
| `GET /api/team/live?thread=ID` | | A stream of events: `view` with everything on the page, sent again when it changes, and `words` with an answer as it is written |
| `GET /api/team/threads?before=TIME` | | Older chats. `before` is `last.at` of the 50th chat in the state, and after that of the last one you got |
| `POST /api/team/threads` | `{ id, botId, text }` | Starts a chat with its first message. The page makes up `id`, a UUID, so a repeat does not start it twice. Without `botId` it goes to chomiii |
| `GET /api/team/threads/{id}?before=SEQ` | | One chat, newest messages first |
| `PUT /api/team/threads/{id}` | `{ title }` | Gives it another name |
| `DELETE /api/team/threads/{id}` | | Deletes it and stops its jobs. Routines that wrote in it start a new chat |
| `POST /api/team/threads/{id}/messages` | `{ key, text }` | Says something. `key` is a UUID, so a repeat does not say it twice |
| `POST /api/team/asks` | `{ askIds, decision, answer }` | Answers questions together. `decision` is `once`, `always`, `denied` or `answered`. Spending can never be `always` |
| `POST /api/team/runs/{id}/cancel` | | Stops a job |
| `POST`, `PUT`, `DELETE /api/team/bots[/{id}]` | `{ name, job, colour, model }` | Teammates. The chats of one you remove go to chomiii |
| `GET /api/team/rules`, `DELETE /api/team/rules/{id}` | | What you said *always* to, and taking it back |
| `POST /api/team/computer/pair` | `{ code }` | Accepts a computer by the code on its screen |
| `DELETE /api/team/computer` | | Disconnects it. Its key stops working |
| `POST /api/team/computer/ask` | `{ method, params }` | Passed straight to the computer and back: its screen, the pictures of a job's steps (`shots`, `shot`), files, model settings, Google sign-in. Not stored or logged. Unknown methods are refused |

People, routines and skills have no calls of their own. A chat looks after them, with the tools below.

### The computer's side

A call for a job whose chat was deleted gets `410`. While the server is closing, waiting calls get `503`, and the computer asks again.

The computer only calls out. Every call but the first two carries `Authorization: Bearer <its own key>`; only a hash of
that key is stored. All of them can be repeated safely.

| Call | Body | What it does |
| --- | --- | --- |
| `POST /api/computer/pair` | `{ name }` | Gives a code for the owner and a secret for the computer. Both last 10 minutes |
| `POST /api/computer/pair/claim` | `{ secret }` | Returns the key once the owner has accepted |
| `POST /api/computer/poll` | what it is busy with, what it waits for, room for more jobs | Stays open until there is something: new jobs, answers, notes, stops |
| `POST /api/computer/calls/{id}` | `{ result }` or `{ error }` | Answers a `computer/ask` |
| `POST /api/computer/runs/{id}/steps` | `{ steps: [{ seq, tool, label, state }] }` | How far each step is |
| `POST /api/computer/runs/{id}/words` | `{ part, text }` | The answer so far. Goes to open pages only, and is not stored |
| `POST /api/computer/runs/{id}/messages` | a key and the text | Says something in between |
| `POST /api/computer/runs/{id}/asks` | `{ asks: [...] }` | Questions for the owner, all at once. The reply says which are settled already by an *always* |
| `POST /api/computer/runs/{id}/children` | `{ callId, botId, task }` | Gives a teammate a job |
| `POST /api/computer/runs/{id}/tools` | a call id, a tool and its arguments | Memories, people, to-dos, routines, skills and your other chats, which live in the database |
| `POST /api/computer/runs/{id}/finish` | `{ status, text, seenSeq, steps }` | The end of a job. If the owner said something newer than `seenSeq`, a new job starts for it |
