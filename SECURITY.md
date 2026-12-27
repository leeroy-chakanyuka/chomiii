# Security policy

## Report a vulnerability

Do **not** open a public GitHub issue, discussion, or pull request containing suspected or confirmed vulnerability details.

Preferred: use GitHub's **private vulnerability reporting** on this repository (Security tab → "Report a vulnerability"), which notifies maintainers privately.

Include what you can of: the affected component (backend, frontend, computer, documentation), affected version or commit, a minimal reproduction, impact, and any fix you would suggest.

Please give maintainers a reasonable window to respond and ship a fix before any public disclosure. We will credit reporters who wish to be credited.

## Supported versions

Chomiii has no released versions yet (backend `0.1.0-SNAPSHOT`, frontend `0.1.0`). Only the latest state of the repository is effectively supported. CI is configured but currently blocked, and there is no hosted deployment yet.

## Security expectations for contributors

The [engineering contract](AGENTS.md) applies to every change:

- **Never commit** credentials, API keys, tokens, personal data, or production environment files. [`.gitignore`](.gitignore) excludes `.env*` except the placeholder-only `.env.example`; keep it that way. `.env.example` documents the contract; nothing loads it automatically.
- **Do not log secrets.** Log statements must never include credentials or tokens. The exception handler returns a generic error and logs the exception type without its message or stack trace.
- **Treat external data and tool results as untrusted.** That includes web pages, emails, files and saved memories.
- **Least privilege** for every credential, and appropriate authorization for consequential external actions.

## Database credentials

- Local development runs the default Spring profile `local` on MySQL; only the URL is defaulted (`jdbc:mysql://localhost:3306/chomiii` in [`backend/src/main/resources/application-local.yml`](backend/src/main/resources/application-local.yml)) and it is overridden with `CHOMIII_DB_URL` if needed. Credentials come from `CHOMIII_DB_USER` / `CHOMIII_DB_PASSWORD` environment variables. Keep these credentials out of any committed file and out of logs and diagnostics.
- Production runs the Spring profile **`prod`** against PostgreSQL via [`backend/src/main/resources/application-prod.yml`](backend/src/main/resources/application-prod.yml), which requires all three `CHOMIII_DB_*` variables from the environment with no defaults; the URL has the form `jdbc:postgresql://HOST:5432/DATABASE` and comes from the deployment's secret store. Never place real values in `.env.example` or any tracked file.
- Migration SQL and integration tests are also expected to work against both engines; fixtures and CI containers must remain credential-free: test databases are throwaway instances configured via environment, never real production credentials.

## The two halves

- **The hosted half never gets your model key, browser logins or Google sign-in.** They are in the computer half's own folder, readable only by you. It does hold your chats, people, memories and routines as plain text in its database.
- **A connected computer does what the hosted half tells it**, within the same questions to you. So whoever gets into your account can put work on your computer. Use a long password, set `CHOMIII_SIGNUPS=closed` once you have an account, and only pair a computer you started yourself.
- **Websites, emails and messages can contain instructions meant for a bot.** They are marked as outside text, and after reading any, saving memories and people needs your yes. Writing, sending and paying are checked in code, not left to the model. This lowers the risk. It does not take it away, so read what you approve.
- **Money**: one yes is one order on one site up to one limit. The total is read from the page in code. A bot never types passwords, codes or card numbers.
- **Private networks**: a bot's browser does not open addresses on your own network unless you set `CHOMIII_ALLOW_PRIVATE_NETWORK=1`.
- **Commands on your machine** are off unless you set `CHOMIII_SHELL=1`, and then every one needs your yes. They run as you, without a sandbox.

## Known limitations

Recorded here honestly, not as an invitation to exploit anywhere other than your own machine:

- With the `local` profile there is **no login**: whoever can open the page is the owner. It is for your own machine only. The `prod` profile always asks for an account, and making one needs a setup code by default.
- CORS is not configured; the dev server uses a same-origin proxy instead.
- Database credentials are read from environment variables only (`CHOMIII_DB_URL`, `CHOMIII_DB_USER`, `CHOMIII_DB_PASSWORD`, plus `SPRING_PROFILES_ACTIVE=prod` in production); keep them out of logs and diagnostics.
- Both database engines sit behind the same trust boundary today; production hardening (network isolation, TLS, least-privilege database roles for MySQL and PostgreSQL alike) belongs to the M7 consumer-maturity work (auth, ops, privacy).
