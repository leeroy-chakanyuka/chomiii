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

## Pictures in the chat

chomiii picks the pages worth your own eyes (the thing it found, the basket with its total, the page that says the
order went through) and shows each one in the chat, full size, with a few words on what it shows. It does that with
the `show_page` tool, once or twice a job.

It also keeps a picture after each step that changes its page (open, click, type, scroll, basket, till). "All N
pictures" under the job opens every one, with Back and Next. When chomiii picked none, the chat shows the newest.

- The pictures are files on your own computer, in `shots` in the folder under "Where things are". The server stores
  none: your page asks for each one and it is passed straight through, like the live screen.
- A picture is deleted three days after its job (`KEEP` in `shots.ts`). While the computer is off, the chat shows none.
- No picture is taken while a card number, a password or a one-time code is typed in on the page.
- A picture holds a job up for a second and a half at most. How much time the pictures add in all is not measured yet.

## What always needs your yes

| Thing | Rule |
| --- | --- |
| Writing to somebody, changing your calendar | Asked, unless you tapped *Always* for that person |
| Clicking and typing on a new site | Asked once per site |
| Another shop than the one you named | Asked every time, by name: "Use takealot.com instead of okfurniture.co.za?". *Always* is not offered. A page that the named site links to, shows inside itself or sends you on to is part of that site, and is asked for plainly. So is a part of it with its own address: locator.dhl.com for "dhl" |
| Sending or submitting something on a site | Asked, or *Always* for that site. The card says what the button is for |
| Saying where an order goes ("Confirm address") | Not asked: nothing is ordered yet. On the page that takes the money, the same button counts as money |
| A tick-box or a filter, whatever it is called | Not asked. "Buy now" as a filter is not the button that buys |
| **Money** | Always asked, never remembered. One yes is one order, on one site, up to one limit |
| Passwords, codes, card numbers | Never typed by a bot. It hands you the screen |
| Your delivery address | Asked once in the chat, then typed by chomiii. The screen is never handed over for an address |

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
   A PDF is read as well, a few pages at a time: fees and timetables are often only in one.
   A long page is cut short. Told what to look for ("monthly fee"), `web_read` also brings back the lines further down that mention it.
   The same goes for a long page that is open in the browser: `browser_read` with words to find gives their lines, with the
   numbers to click, so a league table or a long list needs no scrolling.
5. When you name a site, the answer has to come from that site. If it does not let chomiii in, the answer says so in its first
   line. When the model leaves that line out, the code adds it (`src/honest.ts`). "I didn't sign you up" does not count as
   saying so. When the answer admits a blocked site only further down, that one sentence is moved to the top.
   A site you pointed at ("on X", "according to X") that a search only quoted is opened itself before the answer, once.
   An address that the search cut off in the middle ("https://hon") is not a site, and is left alone.
   A price or a date in the first lines of the answer has to be on a page of that site that was read. If only a search result or
   another site showed it, chomiii takes one more step: it reads the page on the named site, or it begins the answer by saying
   that the site itself did not show it and where it is from (`secondHand` in `src/honest.ts`). The same holds for a site named
   only in words ("Stellenbosch University") that turned chomiii away, and for an answer that says "from its own calendar".
   The site may write the figure its own way: no "R", a date in numbers, a part of the site with its own address.
   This check is for look-ups. What a job did in a shop is on that shop's pages, and the cards guard which shop.
   A list that loads its next rows only when it is scrolled is scrolled on, up to four times, before chomiii says that nothing
   further down the page mentions the words it was told to find.
   A page that comes back with no words on it is called empty, not passed off as read.
   "The cheapest" is said only of a list that was sorted by price or seen whole. Otherwise it is "the cheapest of the 12 I saw".
6. When you name a shop, that is the only place where a basket is filled. If it cannot be done there, chomiii says why and asks first.
7. A guessed address that is not there is not guessed again. The site's own menu is read, and the pages that come closest are
   named. This also works when a site says "page not found" on an ordinary page, which most do.

A price from a search is marked "about". The real one is read from the shop's own page before anything is bought.

The common jobs are one step each, done in code:

| Step | What it does by itself |
| --- | --- |
| `shop_find` | Searches several shops, or the menu of a restaurant chain, for several things at the same time and brings back names, prices and links. With a number of calories it reads the label on every product page, and never guesses |
| `web_search`, `web_read` | Several searches, or several pages, at the same time. `web_read` takes words to find, and reads PDFs |
| `basket_add` | Puts everything in the basket and opens it. Told your choices for the till, it goes straight on to the button that pays. It never presses the button of another product on the page, and stops when the basket shows something else |
| `checkout` | Walks through the whole till with your choices, says no to offers, and stops at the button that pays |
| `buy_again` | Repeats an earlier order from its noted steps |

The model clicks for itself only where a page is not clear.

Nothing may wait for ever:

| What | Limit | Then |
| --- | --- | --- |
| One page | 8 seconds of silence, 4 for the quick read without the browser | That page is left alone for a minute, and the answer says so. A page that was too slow for the quick read may still be opened in the browser. The whole site is only left alone when a second page of it stayed silent too. A site that has just worked gets 8 seconds for the quick read and 16 in the browser. A PDF gets 8 seconds |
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

The log of the computer says after every job how long it took, and how much of that was the model. It also names the tools the
rest went to, slowest first: `Tools: browser_open 5.0 s, web_search 1.6 s in 2.` Tools can run side by side, so these can add up to more than
the job took. When an answer was sent back for one more step, the line ends with why:
`Answer sent back: R249,900 not on pretend-cars.localhost.`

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

Now and then a model writes its next tool call out as text instead of making it (DeepSeek marks these with `DSML`). Nothing was
done, so that text is no answer: chomiii does not show it, and asks the model again, up to three times (`src/model.ts`).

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
key and the Google sign-in are in there, readable only by you. So are the pictures of the last three days, in `shots`.
Delete the folder and it has forgotten everything.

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
