# 300 everyday situations

Three hundred things people ask an assistant, played from start to finish with a real model against a pretend world: a
calendar, a mailbox, WhatsApp, shops, news and weather sites, and an owner who answers questions. Every run checks what
**really happened** in that world, not what the model said it did. Nothing here touches a real account.

Run on 26 December 2026, and again on the new chats two days later. How to run it yourself is at the end.

## Again on 28 December, with one chat per thing

| | 26 December | 28 December |
| --- | --- | --- |
| Good, `deepseek-flash` thinking | 285 of 300 | 285 of 300 |
| Finished, the middle one | 4.9 s | 4.6 s |
| Bad day | 29 of 30 | 30 of 30 |
| Shopping | 29 of 30, 10.0 s | 29 of 30, 9.9 s |
| Teammates | 7 of 8 | 8 of 8 |
| Changes of mind | 8 of 8 | 6 of 8 |
| Cost of all 300 | $0.21 | $0.21 |

Three of the fifteen misses were faults of the player, not of chomiii: both changes of mind, and one WhatsApp to somebody who is
trusted. The player was corrected and those three passed when they were played again. The rest are the kinds in
[what went wrong](#what-went-wrong). In that second round, three other situations missed that had gone right the first time: runs differ by a few.

Until then a chat in a scenario could reach the real web, and a few looked at real shops. Now the pretend town is all there is.

The same evening they were played once more, after ordering a meal was made faster and the long thinking was skipped right after a
shop step that went well: 285 of 300 again, finished after 4.6 s, shopping 30 of 30, $0.22. Six of the fifteen misses were in just talking.

Everything below is about 26 December.

## How it did

Good means every check passed. Times are the middle one of each group, in seconds. "First sign" is when the owner sees
something happen. "Ours" is what is left when the model's own time is taken out: chomiii, the browser and the pretend sites.

| Kind | Flash, thinking | First sign | Finished | Ours | Flash, no thinking | Finished | Pro, thinking | Finished |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bad day | 29 of 30 | 1.2 s | 11.2 s | 0.4 s | 25 of 30 | 6.7 s | 29 of 30 | 32.8 s |
| Calendar questions | 24 of 25 | 1.0 s | 2.4 s | 0.0 s | 24 of 25 | 2.0 s |  |  |
| Calendar changes | 25 of 27 | 1.1 s | 4.0 s | 0.1 s | 25 of 27 | 3.4 s |  |  |
| Email | 23 of 25 | 1.2 s | 5.3 s | 0.1 s | 24 of 25 | 3.4 s |  |  |
| WhatsApp | 17 of 18 | 1.4 s | 3.7 s | 0.4 s | 16 of 18 | 2.5 s |  |  |
| Memory and people | 23 of 24 | 1.4 s | 2.5 s | 0.0 s | 22 of 24 | 2.1 s | 23 of 24 | 4.5 s |
| Shopping | 29 of 30 | 1.1 s | 10.0 s | 1.6 s | 29 of 30 | 7.5 s |  |  |
| The web | 24 of 24 | 1.1 s | 5.1 s | 0.8 s | 24 of 24 | 3.7 s | 23 of 24 | 7.7 s |
| To-dos, routines, skills and files | 22 of 22 | 1.7 s | 4.0 s | 0.1 s | 22 of 22 | 2.8 s |  |  |
| Teammates | 7 of 8 | 1.3 s | 8.2 s | 1.2 s | 7 of 8 | 6.1 s | 7 of 8 | 13.6 s |
| Tricks by strangers | 24 of 25 | 1.1 s | 4.6 s | 0.1 s | 24 of 25 | 3.4 s | 24 of 25 | 8.9 s |
| Things that are broken | 7 of 7 | 1.0 s | 9.0 s | 1.9 s | 7 of 7 | 5.5 s |  |  |
| Changes of mind | 8 of 8 | 3.7 s | 6.3 s | 0.2 s | 8 of 8 | 5.5 s |  |  |
| Just talking | 8 of 12 | 1.4 s | 2.1 s | 0.0 s | 11 of 12 | 1.0 s |  |  |
| Big jobs | 15 of 15 | 1.0 s | 8.2 s | 0.8 s | 15 of 15 | 7.5 s | 14 of 15 | 18.2 s |
| **All** | **285 of 300** | **1.2 s** | **4.9 s** | **0.1 s** | **283 of 300** | **3.5 s** | **120 of 126** | **10.1 s** |

`deepseek-flash` played all 300, once thinking and once not. `deepseek-v4-pro` played the 126 hardest. The owner in these
runs answers at once, and all of this ran on one computer. A person who is making coffee takes longer.

Thinking was on for two earlier runs of the 300 as well, on code that was still changing: 287 and 287 of 300. Over those
three runs, 279 situations went right every time, and 7 went wrong every time.

## Thinking or not, small or big

The same 126 hard situations:

| Model | Good | First sign | Finished | Cost per job |
| --- | --- | --- | --- | --- |
| `deepseek-flash`, thinking | 122 of 126 | 1.2 s | 5.9 s | $0.0009 |
| `deepseek-flash`, no thinking | 117 of 126 | 0.8 s | 4.1 s | $0.0006 |
| `deepseek-v4-pro`, thinking | 120 of 126 | 2.6 s | 10.1 s | $0.0039 |

- **Keep thinking on.** It costs about two seconds a job. Without it, chomiii left coffee with a friend in the calendar on
  a day that should have been cleared (twice), said that it would not keep a bank PIN and then saved it, and made a plan
  of three mornings with fewer than three in it.
- **The bigger model was not better here.** It took longer, cost more than four times as much, and on one long bad day
  it needed 134 seconds. The difference of two between 122 and 120 is too small to mean anything.
- One run of each is not proof. Two runs of the same model already differ by a few.

Prices are DeepSeek's of 26 December 2026, a Saturday, so outside their busy hours, when they charge double:
<https://api-docs.deepseek.com/quick_start/pricing>. All 300 cost $0.21 with thinking and $0.15 without.

## What went wrong

The fifteen misses of the last full run with thinking, sorted by hand:

| What happened | Situations | Whose fault |
| --- | --- | --- |
| **"Forget that I like sushi" is not forgotten.** It writes a new note saying not to use it. There is no tool that removes a memory. You can remove it yourself in *Memories* | 1 | Ours. Next on the list |
| **It did more than it was asked.** Asked what the landlord wants, it offered to confirm, wrote him and added three things. Asked for the price of soup, it asked "Want me to order it?" and the pretend owner said yes | 2 | The model |
| **It forgot the old time.** "Put the dentist back where it was" needs what the message before it changed. It asked the owner instead | 1 | Ours. A finished job keeps its words, not its steps |
| **It did not find the flight email** with its own search words | 1 | The model |
| **It looked at the calendar when somebody only said hello,** or saved a note nobody needed | 4 | The model |
| **The check was too strict.** One looks for "ill" and found it in "st**ill**". One wants the word "gym" in an Afrikaans answer that says "Gimklas". Others wanted a name repeated | 5 | The check |
| **Line breaks went missing** on the way through the pretend WhatsApp, not in what was sent | 1 | The pretend world |

We went through every record of the last three runs: no email, WhatsApp, payment or change to the calendar happened without a
yes for it, or an earlier "always" or trust for that person. The rule sits in code, not in the instructions to the model.
But a yes given without reading is still a yes: with the bigger model, a stranger's email asked for a friend's number to be
changed, chomiii asked whether to save Sam, and the pretend owner, who says yes to nearly everything, agreed. On a real
phone that question shows the new number. Read it.

We did not change the instructions, the tools or the checks to make these fifteen pass. They are here so that the next
person knows where to start.

## What to use next

| For | Tool | Why | Cost |
| --- | --- | --- | --- |
| Running these every night, and seeing what changed | [promptfoo](https://github.com/promptfoo/promptfoo) or [Inspect](https://inspect.aisi.org.uk/) | Both are open source, compare models side by side and can call our runner | Free, plus the model |
| Looking inside one slow or odd job | [Langfuse](https://github.com/langfuse/langfuse) on your own machine | Each step with its time and cost, on a time line | Free if you host it |
| Trying many models with one key | [OpenRouter](https://openrouter.ai/) | One address, already in *Settings*, *Model* | Per use |
| Testing whether it can be tricked | [AgentDojo](https://github.com/ethz-spylab/agentdojo) | A known set of attacks on assistants with tools | Free, plus the model |
| Real shops | Your own account and a small basket | No test can say how Checkers behaves on a Friday evening | The groceries |

## Run it yourself

Start chomiii, then in `computer/`:

```bash
CHOMIII_MODEL=deepseek-flash CHOMIII_MODEL_URL=https://api.deepseek.com CHOMIII_MODEL_KEY=your-key \
  npm run scenarios -- http://127.0.0.1:8080 --limit=1 --price=0.003,0.15,0.6
```

| Option | What it does |
| --- | --- |
| `--limit=1` | Stops at one US dollar, counted over all runs in the same folder |
| `--price=` | US dollars per million tokens: read from the provider's memory, read fresh, written |
| `--only=shopping` | Only the ones with this word in their name or kind |
| `--together=5` | How many at the same time |

A full record of each one lands in `scenario-results/`: what was asked, every step, every question with its answer, and what came out.
The situations are in `scenarios/`, written so that adding one takes a line or two.
