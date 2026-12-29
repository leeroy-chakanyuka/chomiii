# chomiii

**Tell it what you need, one chat per thing. It has a computer of its own and gets it done. Open source, and yours.**

> *"Hey chomiii, feeling bad today, check my calendar and move around what you can."*

It checks your calendar, sees who you said can wait, and asks you everything in one go: move Priya to tomorrow and
email her? Cancel coffee and WhatsApp Sam? Want the usual? You tap yes, and it is done, dinner included.

| | |
| --- | --- |
| **Just chats** | One chat for the boots, one for the trip to Durban. They all share the same logins, files, memories and calendar, and can look things up in each other |
| **Half you run yourself** | `computer/`: a real browser, files, logins, Google sign-in and your model key. They never leave your machine |
| **Half hosted for free** | `backend/` + `frontend/`: the web app you open from any phone. Fits the free plans of Render and Neon. Or run this half yourself too |
| **Any model** | DeepSeek, Gemini, OpenAI, Claude, Grok, OpenRouter, or Ollama for free. Pick it in *Settings* |
| **You decide** | Writing to people, changing plans and new websites are asked first. Money is always asked, up to a limit, once |
| **Teammates, if you like** | The same chomiii with a job of its own, such as shopping. Pick one when you start a chat, or never |

```mermaid
flowchart LR
    You["You, on any device"] -->|"https"| Room["Your chats<br/>web app + Java + Postgres"]
    Mine["Your computer half<br/>browser, files, logins"] -->|"asks for work"| Room
    Mine --> Model["Your model"]
    Mine --> World["Calendar, email,<br/>WhatsApp Web, shops"]
```

| Read | For |
| --- | --- |
| [Hosting](docs/hosting.md) | Start it: all on your machine, or half on a free host |
| [The computer](docs/computer.md) | What it can do, what needs your yes, models, speed |
| [Scenarios](docs/scenarios.md) | 300 everyday situations played with a real model, and how it did |
| [Ordering in South Africa](docs/shops-south-africa.md) | Takealot, Checkers Sixty60 and Pick n Pay: what works and what is not tried yet |
| [The future](docs/future.md) | From personal agent to one that gets things done by itself |
| [Verification](docs/verification.md) | What was tested, and what was not |

**Not proven yet:** starting on Windows and on a Mac, paying for a real order in a real shop, WhatsApp Web and Google with a real
account, a deploy on Render, and the Docker image. All of these were built, but only tested against stand-ins or not at all.

## Start it

| Your computer | Do this |
| --- | --- |
| Windows | Double-click `start-chomiii.bat` |
| Mac | Double-click `start-chomiii.command` |
| Linux | Run `./start-chomiii.command` |

You do not have to install anything first. What is missing is fetched for you, and the first start takes a few minutes.
Then a page opens by itself. Click **Connect this computer**, pick a model, and ask for something.

Keep the window open while you use chomiii. Close it to stop. Your chats are kept outside this folder, so they are still
there next time. More in [hosting](docs/hosting.md), also for when something goes wrong.

**Is your laptop slow?** Run chomiii on your best computer with `start-chomiii-for-my-devices` instead, and use it from your laptop or
phone at home. [How that works](docs/hosting.md#on-your-best-computer-used-from-the-others).

## Try it without any keys

Start the app, then run a computer that lives in a pretend world with a scripted model:

```bash
cd computer && npm ci && npm run demo -- http://127.0.0.1:8080
```

## Run the web half with Docker

This starts PostgreSQL, the Java server and the web app. Your computer half stays outside Docker.

```powershell
$env:CHOMIII_DB_PASSWORD = '<choose-a-password>'
docker compose up --build -d
```

Open <http://localhost:5173>. `docker compose down` stops it and keeps your data. `docker compose down -v` deletes your
data too. Nobody has run this yet: see [verification](docs/verification.md).

## Run the backend and frontend separately

The backend needs Java 21 and a PostgreSQL or MySQL database. From `backend/`:

```powershell
$env:CHOMIII_DB_URL = 'jdbc:postgresql://localhost:5432/chomiii'
$env:CHOMIII_DB_USER = '<your-local-db-user>'
$env:CHOMIII_DB_PASSWORD = '<your-local-db-password>'
.\mvnw.cmd spring-boot:run
```

Without `CHOMIII_DB_URL` it uses MySQL at `jdbc:mysql://localhost:3306/chomiii`. Make that database first.

In another terminal, from `frontend/`:

```powershell
npm ci
npm run dev
```

Open <http://localhost:5173>. The page sends `/api` to `http://localhost:8080`. Set `BACKEND_URL` first if your backend
is somewhere else. [`.env.example`](.env.example) lists every setting. Never commit a filled-in copy.

## For developers

| Read | For |
| --- | --- |
| [Architecture](docs/architecture.md) | How the parts fit together, and why |
| [API](docs/api.md) | Every call between them |
| [Testing](docs/testing.md) | The commands, and what each one proves |
| [Contributing](CONTRIBUTING.md) and the [engineering contract](AGENTS.md) | How we work |
| [Product vision](docs/product-vision.md), [user stories](docs/user-stories.md), [roadmap](docs/roadmap.md) | Who it is for, and where it is going |
| [Security](SECURITY.md) | What is protected, what is not, and how to report a problem |

chomiii is licensed under [MIT](LICENSE).
