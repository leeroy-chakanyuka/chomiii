# From a personal agent to one that gets things done by itself

This is a direction, not a promise. What works today is in [the computer](computer.md); what was measured is in
[the scenarios](scenarios.md) and [verification](verification.md).

## The idea in one paragraph

Today chomiii handles your communications: it reads your calendar, moves what can move, writes to the people involved,
and orders your usual. That is already most of what a full assistant needs, because it has the four hard parts: its own
computer that never sleeps, your trust rules, a diary that survives a power cut, and a way to do things on any website
that has no API. So the step from "answers your messages" to "runs a part of your life" is mostly giving it longer jobs
and more room, bit by bit. First it takes over errands that repeat: the weekly shop at Checkers or Pick n Pay, prepaid
electricity before it runs out, the medical aid claim after every pharmacy slip, the car licence that expires in March.
Then it watches instead of waiting: it notices that the flight moved and has the new airport ride, the changed dinner
and the message to your sister ready for one tap. Then it takes on goals instead of tasks: "get three quotes for the
geyser and book the best one", "find us a place in Cape Town for under R9,000", "chase everybody who owes me an invoice",
where it makes a plan, puts several teammates on it at once, checks their work, and only comes to you for money, for
promises and for taste. In the end it can run a small business's back office from a phone: orders, stock, suppliers,
bookings and follow-ups. What keeps that safe is that freedom is earned per kind of thing: a yes becomes an "always" for
that person or that shop, with a limit per week, and it can be taken back in Permissions at any moment.

## Four steps of trust

| Step | It may | It asks about | What must be true first |
| --- | --- | --- | --- |
| 1. **Assistant** (today) | Look, plan, prepare | Every message, change, form and payment, until you say *always* | |
| 2. **Errands** | Repeat things you have approved before | New people, new shops, anything over a limit | Weekly limits, receipts it can check, a daily summary |
| 3. **Watcher** | Start by itself when something happens | Whatever it wants to do about it | Events from calendar and mail, quiet hours, "why did you do this?" on every step |
| 4. **Goals** | Work for days on one goal, with teammates | Money, promises to others, and choices of taste | A plan you can see and change, a checker with fresh eyes, a budget per goal |

## Everything on the list

**Better at the job**

| Idea | Why | Size |
| --- | --- | --- |
| A visible plan for long jobs, ticked off as it goes | You see what is left and can change it half way | Small |
| A checker that reads the result against what you asked, for jobs that send or spend | Catches forgotten parts | Small |
| "Forget this", and memories with a date | Facts go stale | Small |
| Watch mail and calendar, and suggest | Step 3 above | Medium |
| Undo for what can be undone | Move the meeting back, take out of the basket | Medium |
| Phone calls, for places without a website | Most of South Africa's plumbers | Large |

**South Africa first**

| Idea | Why | Size |
| --- | --- | --- |
| Checkers Sixty60 and Pick n Pay, tested for real | See [what we know](shops-south-africa.md) | Small, needs an account |
| Woolies Dash, Dis-Chem, Clicks, Takealot, Mr D, Uber Eats | The same way of working | Small each |
| Prepaid electricity, airtime and data | A monthly errand for nearly everybody | Medium |
| Bolt and Uber rides, FlySafair | Travel days | Medium |
| Load-shedding and water outages next to your calendar | Plans depend on it | Small |
| isiZulu, isiXhosa, Afrikaans and Sesotho, spoken and written | Talk the way you talk | Small to test, the model does most |
| Low data: words first, pictures when you ask | Data is expensive | Small |

**Around it**

| Idea | Why | Size |
| --- | --- | --- |
| Push messages to your phone | A question should reach you | Medium |
| A signed app for Windows and Mac, no terminal | Everyday people | Medium |
| Talking to it hands-free | In the car, when ill | Medium |
| Households: shared people, lists and limits | Two people, one fridge | Medium |
| A shelf of skills people share | Nobody teaches the same thing twice | Medium |

## Models that help each other

What works today:

| Who | What for | Which model |
| --- | --- | --- |
| **Teammates** | A named bot with its own job, folder and browser. One bot can put several to work side by side | Its own, if you like. So a quick, cheap one can ask a strong one |
| **Helpers** | Several things to look up for one job, at the same time, each with a fresh mind. They only read | `CHOMIII_HELPER_MODEL`, or the bot's |
| **Backup** | The first model is down, or its credit is gone | `CHOMIII_BACKUP_MODEL` |

Worth borrowing from others:

| From | What | Here |
| --- | --- | --- |
| Claude Code | Helpers with a clean slate, that return only their answer, so the main chat stays short and fast | Works: teammates and helpers |
| Claude Code | A visible to-do list for long work | Next |
| Claude Code | A reviewer that did not do the work | Next, for jobs that send or spend |
| [T3 Code](https://github.com/pingdotgg/t3code) | One server, many screens on the same threads; approve from your phone | Works |
| T3 Code | Change the model half way through | Works per bot, not yet half way |
| T3 Code | Do not add machinery because it looks impressive | The rule for this list |

The rule here: a second model is for work that can really happen **at the same time**, or for a **second look**. It is not
for passing the same question along, because every hand-over is at least one more model call, and loses detail.

## Which model

**Start with `deepseek-flash`, with thinking on.** On 26 December 2026 it did 285 of our [300 everyday situations](scenarios.md)
right, finished half of them within 5 seconds, and cost about $0.0007 a job, so a thousand jobs cost less than a dollar.
On the 126 hardest, the bigger `deepseek-v4-pro` did no better, took nearly twice as long and cost more than four times as much.

| If you want | Then |
| --- | --- |
| Good and cheap, and your words may go to DeepSeek's servers | `deepseek-flash`, thinking on. The default advice |
| A second look at hard, long jobs | Give one teammate a bigger model. Every teammate can have its own |
| To keep working when one provider is down | Another provider as `CHOMIII_BACKUP_MODEL` |
| Nothing to leave your house | Ollama on your own machine. We have not measured how well a small local model does |

We only measured DeepSeek. Claude, GPT, Gemini and Grok models may well do better, at their own price: the same command
plays the 300 on any of them.
