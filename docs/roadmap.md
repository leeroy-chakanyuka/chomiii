# Roadmap

What works today is in [the computer](computer.md), and what was tested is in [verification.md](verification.md).
What comes after this list is in [the future](future.md). The milestones say what we want, not when: there are no dates.
Later ones can start before earlier ones are finished.

```mermaid
flowchart LR
    M0["M0 Foundation"] --> M1["M1 Chat"] --> M2["M2 Memory"] --> M3["M3 Actions"] --> M4["M4 Integrations"]
    M4 --> M5["M5 Working by itself"] --> M6["M6 South Africa"] --> M7["M7 Ready for everybody"] --> M9["M9 Education"]
```

## Where we are

Teammates and their computer were built in one go on 26 December 2026, and became ordinary chats on 28 December. "Built"
means that it works against stand-ins. Only searching and filling a basket on Takealot were seen on the real site. No real
account was used yet.

| Milestone | Built | Still open |
| --- | --- | --- |
| M0 Foundation | The two-part app, tests first, migrations on two databases | A CI run that is green: GitHub blocked it over billing |
| M1 Chat | One chat per thing, from any device, with any model. Chats share everything and can read each other | |
| M2 Memory | Saving facts by hand or in a chat, correcting and deleting them by hand | Forgetting one because you say so in a chat. Export |
| M3 Actions | Tools, questions before anything that matters, *always* answers that can be taken back, to-dos | |
| M4 Integrations | Calendar and Gmail through Google's own API, a real browser, shopping, MCP tools | A real Google account, Drive, paying in a real shop |
| M5 Durable autonomy | Routines, a diary that survives a power cut, stop, questions, limits, teammates, helpers | Triggers from calendar and mail, a visible plan, push messages |
| M6 South African workflows | Search addresses and terms of Checkers Sixty60 and Pick n Pay, rand, `Africa/Johannesburg` | A real order. See [ordering in South Africa](shops-south-africa.md) |
| M6.5 Voice | Speak a message, using what the browser offers | Hands-free, and languages other than English |
| M7 Consumer maturity | Accounts, setup code, delete everything, one image for a free host | A signed app, export, households |

The first version of M1 to M3 was a different chat page: it talked to Gemini with a key you typed in the browser, and had
its own memories, plans and tools on the server. It never went live, and was removed on 28 December 2026. The computer
half does that work now, with any model.

## M4: Integrations

Connect the computer half to external capabilities, using official APIs when available and permitted browser automation only after feasibility, terms and security checks. Integration names below are **targets, not claims of accessible APIs or completed features**. External read access can require explicit permissions, and payments must remain user-confirmed.

### M4 integration phases (proposed order)

| Phase | Scope | Intended outcome |
| --- | --- | --- |
| M4.1: Google I | Read-only Calendar, Gmail and Drive | Authenticated search/inspection with narrow OAuth scopes |
| M4.2: Google II | Calendar changes, email drafts/sending and permitted Drive writes | Approved actions with audit traces and safe retry behavior |
| M4.3: Google productivity | Google Tasks and feasibility of Keep | Internal to-dos and Google task data can be linked without duplicate execution |
| M4.4: Web search | Search provider adapter | Grounded external research with source links and bounded results |
| M4.5: Online shopping | Takealot, Bash, Makro, OneDayOnly | Discovery/price comparison where access is permitted; seller APIs are not assumed to support consumer carts |
| M4.6: Food discovery | Uber Eats and Mr D | Menus, availability and pricing where supported |
| M4.7: Food ordering | Basket preparation and checkout handoff | Verify exact contents and let users finish payment themselves |
| M4.8: Grocery discovery | Pick n Pay asap!, Woolies Dash, SPAR2U | Search, compare and check availability where supported |
| M4.9: Grocery basket handoff | Supported grocery providers | Build and verify baskets, preserving user-controlled checkout |
| M4.10: Checkers Sixty60 | Discovery, cart and handoff feasibility | Regional commerce workflow behind the same tool contracts |

**MCP servers** go through the same questions to the owner as every other tool.

**Acceptance:** Each connector has documented access feasibility, authenticated owner isolation where relevant, authorization, error and failure tests, cancellation/timeout behavior, redacted traces, and verified user-facing outcomes. Browser automation must not report cart success without confirming items/quantities and a viable checkout handoff. A blocked provider remains a research/backlog item, not a fake integration.

## M5: Durable autonomy

Long-running work the user can trust even when the server, network, or process fails.

- **Tasks**: user-declared goals tracked across restarts; **scheduling**, **retries** with backoff, and **cancellation** that actually stops work.
- **Recovery and idempotency** so retried work never double-executes consequential actions; **history** of what ran, what changed, and why.
- **Acceptance:** kill-and-recover tests prove tasks resume exactly once; cancellation and idempotency covered by tests; per-task history inspectable in the browser.

### M5 subphases: durable autonomy
- **M5.1:** persistent scheduled jobs and restart-safe execution.
- **M5.2:** recurring routines with explicit user-configured schedules and controls.
- **M5.3:** authorized event/webhook triggers, deduplication and revocation.
- **M5.4:** long-running goals, checkpoint/recovery, bounded retries and idempotency.
- **M5.5:** isolated headless agents/delegation and collaboration, only after security and lifecycle boundaries are sound.
- **M5.6:** proactive notifications, activity history, pause/resume and autonomy limits (M5.5 is for headless agents).

## M6: South African workflows

Regional, practical usefulness, researched first.

- **Budgeting in rand** (local spending habits), **shopping** (price-gathering across local retailers), and **transport** (Gautrain, e-hailing, minibus-taxi contexts) based on real local providers.
- **WhatsApp** integration **only after researching its APIs** (official Meta Business API) and their constraints; if the research shows it is not feasible for a self-serve product, WhatsApp stays out and the decision is recorded.
- **Multilingual / regional awareness** so the agent handles South African contexts, names, and languages in memory retrieval and responses.
- **Acceptance:** each workflow implemented against a documented provider or explicitly cut with recorded reasoning; correctness for rand values, regional content, and language covered by tests.

### M6 subphases: local workflows
- **M6.1 Localization:** rand, South African dates/addresses, regional context, public holidays, terminology and supported languages.
- **M6.2 Shopping and budgeting intelligence:** compare complete basket costs with delivery, substitutions, promotions and realistic household budgets using M4 integrations where available.
- **M6.3 Transport intelligence:** combine permitted public transport and e-hailing information, prices and personal routines without inventing live schedules.
- **M6.4 WhatsApp and local communication:** investigate official Meta WhatsApp Business Platform scope, eligibility and UX, then ship only supported workflows.
- **M6.5 Voice chat:** push-to-talk STT/TTS first, with streaming conversation, interruption and accessibility evaluated subsequently.

M6 combines existing tools into regional outcomes. It must not rebuild M4 connectors.

## M7: Consumer maturity

Make it something real people can rely on.

- **Onboarding** that works without an engineering background; **reliability** (uptime, error budgets, graceful degradation) and **privacy** (clear data flow, deletion honored everywhere) as product features, not paperwork.
- **Cost visibility and control** for your own model and any running tasks; **authentication** and **operations** runbook finalized.
- **Hosted** offering plus documented, working **self-hosting** (same contract, real deployment path).
- **Acceptance:** hosted and self-hosted paths both pass the full test battery incl. browser E2E; security review complete; roadmap and verification evidence reconciled.

### M7 subphases: consumer readiness
- **M7.1 Onboarding:** understandable account setup, consent, connected-service onboarding and memory controls.
- **M7.2 Security and privacy:** robust authentication, permission revocation, owner isolation, data export/deletion and security review.
- **M7.3 Reliability, cost and operations:** quotas, model spend visibility, monitoring, incident response, graceful degradation and performance.
- **M7.4 Production readiness:** supported hosted and self-hosted flows, mobile-friendly interaction and end-to-end release verification.

Voice and consumer usability may be prioritized earlier when they unblock meaningful testing; numbering is a planning aid, not a strict sequential dependency.

## M8: Optional infrastructure and deployment

Document reproducible deployment and operational checks. Evaluate containers, scaling and infrastructure complexity only when they serve demonstrated needs. No Docker requirement is introduced retroactively for earlier milestones.

## M9: Education companion (later milestone)

Build a student-centered experience after the general-purpose agent and core integrations are established. This is deliberately positioned **near the end**, not as an immediate M4 dependency.

- Connect to Blackboard where institutional authorization permits (evaluate LTI launches against REST API access; do not assume LTI alone grants complete course/grade/file access).
- Read course announcements, assignments, exams, deadlines and course attachments with owner-scoped consent.
- On login, incrementally synchronize changed coursework rather than reprocessing every file; use M5 scheduling for optional recurring refreshes.
- Prepare ready-to-start study plans and sessions, retrieve supporting course materials, and distinguish study assistance from completing assessed work for the student.
- Offer question practice and progress-aware adaptation, optionally using a future StarPath integration rather than duplicating a whole learning platform inside Chomiii.
- Test institution-level access restrictions, revocation, privacy, source attribution, changed deadlines, file parsing, duplicate sync, and offline/recovery behavior.

**Acceptance:** a synthetic student fixture can produce a trustworthy daily coursework overview and useful study session with correct source links, no fabricated deadlines, and no unsupported Blackboard access claims.

## Milestone management notes

- **No dates or delivery deadlines** are assigned by this roadmap. Personal estimates and model-rate-limit observations are not milestone commitments.
- Prioritization is driven by user impact, integration feasibility and available resources; stages may overlap once their technical dependencies are satisfied.
- A phase is complete only when its acceptance criteria have been verified. Keep evidence in [verification.md](verification.md).
