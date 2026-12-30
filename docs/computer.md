# The computer: your half of chomiii

`computer/` is a small Node.js program. It gives chomiii a real browser with its own logins, a folder, your
calendar, email and WhatsApp, and any model you like. It has three dependencies: a browser driver, a tool standard
(MCP) and an HTTP client.

## A day in its life

You write: *"feeling bad today, check my calendar and move around what you can"*. Then:

1. It reads your calendar for today and the days after, and who you once said is **flexible**.
2. In one go it asks: move Priya? email her? cancel coffee? WhatsApp Sam? want the usual?
3. You tap **Yes to all**, or answer one by one.
4. Everything that has nothing to do with each other happens side by side. The order was already made ready while you were reading.
5. It tells you what it did, what it left alone and why.

## Chats

Every chat can use everything: the same browser and logins, files, calendar, email, WhatsApp, memories and earlier
orders. What you agreed to with *Always* counts in all of them, and a chat can look things up in your other chats.

- Each chat keeps its own page open, so two chats can work side by side.
- A basket belongs to your login, so only one chat at a time fills it at a shop. The other one says so. A chat that has waited
  for you for two minutes gives the basket up. When it goes on, it has to look at the basket again before it can pay.
- **Teammates** are optional: the same chomiii with a job, and if you like a model, of its own. You pick one when you start
  a chat. chomiii can also hand a teammate a task by itself.
- **People, routines and skills** have no screens. Say it in a chat: "Sam is flexible", "every weekday at 7 tell me what is on",
  "forget how to do the wrap-up".
- **Helpers** are for one job. A bigger question goes to a helper with a fresh mind and a background tab, several at the
  same time. They can only read, and only their answer comes back. `CHOMIII_HELPER_MODEL` gives them a model of their own.

## What always needs your yes

| Thing | Rule |
| --- | --- |
| Writing to somebody, changing your calendar | Asked, unless you tapped *Always* for that person |
| Clicking and typing on a new site | Asked once per site |
| Sending or submitting something on a site | Asked, or *Always* for that site |
| **Money** | Always asked, never remembered. One yes is one order, on one site, up to one limit |
| Passwords, codes, card numbers | Never typed by a bot. It hands you the screen |

The total is read from the page in code, not taken from the model's word. A price that went up, a changed button or
a different shop stops the payment. Text from websites and other people is marked as information, not orders; once a
job has read any, saving memories needs your yes too.

If the power goes, unfinished jobs carry on from a diary. Something that may or may not have happened is never
quietly done twice: the bot checks, or tells you.

## Looking things up quickly

A browser is for doing things: signing in, filling a basket, paying. It is a slow way to find something out, most of all on
an ordinary laptop. So looking things up goes in this order:

1. The **search service** that comes with the model is asked about every shop at once. DeepSeek has one, and it answers in a second.
2. Meanwhile the browser looks at **live prices**, only in shops it can search by address (Takealot, Checkers, Pick n Pay and
   any shop it has learned). When you name one shop, that shop is always asked itself, however slow it is.
3. After 5 seconds you get what is there by then. One slow shop never costs you the others, and its page is closed.
4. A page that has to be read is fetched like a link preview, without a browser. Only a page that builds itself with a script opens a tab.
5. When you name a site, the answer has to come from that site. If it does not let chomiii in, the answer says so first.

A price from a search is marked "about". The real one is read from the shop's own page before anything is bought.

The common jobs are one step each, done in code:

| Step | What it does by itself |
| --- | --- |
| `shop_find` | Searches several shops, or the menu of a restaurant chain, for several things at the same time and brings back names, prices and links. With a number of calories it reads the label on every product page, and never guesses |
| `web_search`, `web_read` | Several searches, or several pages, at the same time |
| `basket_add` | Puts everything in the basket and opens it. Told your choices for the till, it goes straight on to the button that pays. It never presses the button of another product on the page, and stops when the basket shows something else |
| `checkout` | Walks through the whole till with your choices, says no to offers, and stops at the button that pays |
| `buy_again` | Repeats an earlier order from its noted steps |

The model clicks for itself only where a page is not clear.

Nothing may wait for ever:

| What | Limit | Then |
| --- | --- | --- |
| One page | 8 seconds of silence, 4 without the browser | That site is left alone for a minute, and the answer says so. A site that has just worked gets 16 seconds, and only the page that did not come is left alone |
| A meal under a number of calories | The first shop that has one | The slower shops are not waited for |
| All shops together | 5 seconds, or 12 when nothing at all has come in | You get what is there, and what could not be checked is named |
| A job that only looks things up | 30 seconds | It answers with what it has. `CHOMIII_LOOK_SECONDS` changes this |
| Any other job | 8 minutes of its own work | It says what is done and what is left. `CHOMIII_WORK_MINUTES` changes this |
| A model that does not answer | The same limits | You keep the half answer you were reading. Without one, chomiii lists what it found, and where the time went |

Your own time to answer does not count, and a model on your own machine gets five times as long.
A price that could not be checked on the shop's own page is always marked as such.

DeepSeek has a [web search](https://api-docs.deepseek.com/) that chomiii uses with the same key. **With other models there is no
step 1**, so chomiii searches in the browser, and that is slower. Search engines often turn programs away, and then only the shops
themselves are asked.

The log of the computer says after every job how long it took, and how much of that was the model.

A repeat order checks that every button still has the same words around it and that the total is exactly the same as
last time. If anything is different, chomiii takes over from there, reading.

Measure it with `node bench/look-up.ts` (add `--buy` for a whole order), and `node bench/shop.ts` for a list of groceries.
`node bench/meal.ts` orders a meal under 1000 calories, up to and including the last button of a pretend shop.
What was measured, and what was not, is in [verification](verification.md).

## The model

Any provider with an OpenAI-style address works: DeepSeek, Gemini, OpenAI, Claude, Grok, Groq, OpenRouter, or Ollama
on your own machine. Set it in *Settings*, *Model*. DeepSeek thinks before it answers by default here, because a
to-do done wrong costs more than the second it saves. It skips the thinking in one case: right after a step that went
well and speaks for itself, such as a list of meals with their calories. `CHOMIII_MODEL_OPTIONS` changes the default.

A **backup model** takes over when the first one is down, out of credit or refuses the key: set `CHOMIII_BACKUP_MODEL`,
`CHOMIII_BACKUP_MODEL_URL` and `CHOMIII_BACKUP_MODEL_KEY` before you start the computer.

The numbers behind the advice to start with `deepseek-flash` are in [the scenarios](scenarios.md).

## WhatsApp

It opens WhatsApp Web in the bot's own browser with WhatsApp's own
[click to chat](https://faq.whatsapp.com/5913398998672934/) link, so the person and the words are already filled in,
and presses send after your yes. You link it once with your phone, like any laptop.

## More tools

Put an `mcp.json` in the computer's folder, in the format other apps use, and its tools join in. Tools that only read
are used freely. The rest ask first. With `CHOMIII_SHELL=1` bots can also run commands on your machine, each one after your yes.

## Where things are

Everything is in one folder: `~/.chomiii/computer`, or `%LOCALAPPDATA%\chomiii\computer` on Windows. Logins, the model
key and the Google sign-in are in there, readable only by you. Delete the folder and it has forgotten everything.

## Working on it

```bash
npm run demo -- http://127.0.0.1:8080
```

This runs the whole thing against a pretend calendar, mailbox, shop and chat app with a scripted model. No keys, no cost.

| Command | What it does |
| --- | --- |
| `npm test` | Tests with a real browser and a pretend world |
| `npm run bench` | How much time chomiii itself adds |
| `node bench/look-up.ts` | How long "find me the cheapest" takes on a pretend web, and with `--buy` a whole order. Uses a real model |
| `node bench/shop.ts` | The three ways of shopping for groceries. Uses a real model |
| `node bench/meal.ts` | A meal under 1000 calories, ordered from start to finish in a pretend shop. `SHOW=1` prints every step. Uses a real model |
| `npm run scenarios` | 300 everyday situations with a real model. See [scenarios](scenarios.md) |
