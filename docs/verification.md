# Verification evidence

What was **really run**, and what was not. Newest first. Only write down what you saw yourself: never make up a result
([AGENTS.md](../AGENTS.md)). Older numbers belong to the code of that day.

## The new look of the web page, 2027-01-02

Pictures of a job in the chat, questions at the place to type, settings as a page of its own, teammates behind a switch, a list
that hides. Every check below ran on one Linux machine with the network to the outside cut off. **No model was called and no real
website was opened**: the whole-app checks use the pretend world and its scripted model.

| Check | Result |
| --- | --- |
| Frontend `npm run lint`, both type checks, `vite build` | Passed |
| Frontend `npm run test` | **61 of 61 passed** |
| Frontend browser checks with the server away (`smoke.spec.ts`) | **2 of 2 passed** |
| Frontend whole-app checks (`integration.spec.ts`, `team.spec.ts`) | **5 of 5 passed, three times in a row**, against the real backend on a throwaway PostgreSQL 16, with a real computer half |
| Computer `npm run typecheck`, `npm test` | **139 of 139 passed** |
| Backend `./mvnw test` with the three database variables set | **115 of 115 passed, none skipped**, on a throwaway PostgreSQL 16 |

Before the checks were brought up to date, 2 of 60 frontend unit checks and 3 of 5 whole-app checks failed. All five failed because
the page had changed and the checks had not: they looked for a button that closes settings, for "steps done", and pressed "Yes to
all" in the first moment, when a press is not taken. No fault was found in the page itself. One unit check is new: teammates stay out
of sight until their switch is turned on.

The bad day story now runs from the first message to the paid order on the new page, with the pictures: the page chomiii picked
stands in the chat, and the others are listed under it. The scripted model picked those pages.

### Not run

- `npm run ci` as one command. Its parts were run one by one.
- The browser checks ran the repository's own files, but in the Chromium that was on the machine (build 1243), not the build that
  Playwright 1.64 downloads.
- `./mvnw verify` (needs Docker), anything on MySQL, and the launcher's own check.
- Anything that calls a real model: the 300 everyday situations, the speed runs, and a live model picking which pages to show.
- Safari, Firefox and a real phone. The phone check is Chromium at the size of an iPhone 14.
- The dependency checks.

## Five hundred real websites, 2026-12-30

One everyday job on each of 500 sites South Africans use (403 to look something up, 97 to do something: a basket, a booking, a form), typed
only in the chat, three at a time. A second AI answered as the owner. The same Linux machine in a data centre **in the United States**,
`deepseek-flash`, live sites, **the buttons that pay switched off**. A second model graded every run from what the tools returned, not from
what chomiii said. Every "wrong" was then read again, one by one, from its record, by the AI assistant that ran the test. No person has
checked the grades.

| Run | Did the job on the site | Stopped where it should | Wrong |
| --- | --- | --- | --- |
| 1: all 500 | 300 | 108 | 92 |
| 2: the 200 that were not done, on fixed code, counted with the 300 | 350 | 124 | 26 |
| 3: all 500 again on newer code, **stopped at 179 sites** | 103 | 65 | 11 |
| Latest run of every site before run 4 (179 from run 3, 321 from before) | 338 | 138 (27 sign-in or pay, 111 blocked) | 24 |
| 4: all 500 again, fresh, on one version of the code | 330 | 151 (26 sign-in or pay, 125 blocked) | 19 |
| **5: all 500 again on newer code, stopped itself after 495 sites** | **326** | **141** (21 sign-in or pay, 120 blocked) | **28** |
| Latest run of every site (495 from run 5, 5 from run 4) | 327 | 145 | 28 |

The target is 10 wrong or fewer. **It is not reached, and run 5 moved away from it: 19 wrong in run 4, 28 in run 5.** Run 3 stopped
because the model account ran out of credit. Run 4 is the first figure here that does not mix runs: every site ran once, on the same
code, in 76 minutes. Run 5 took 76 minutes too. A guard on the run stopped it 5 sites before the end, when the credit on the model
account got low: 3 jobs were cut off in the middle (goldwagen.com, britishairways.com, polo.co.za) and 2 never started
(sciencedirect.com, lacoste.co.za).

Why the 28 of run 5 are wrong, read from the record of each:

- **12 answered from a search result or another site when the named site could be read.** 5 said the site showed it, when only a
  search engine's copy did (netflix.com, psira.co.za, bmw.co.za, netcare.co.za, pinterest.com). 7 said where the answer came from
  (primevideo.com, spar.co.za, education.gov.za, weathersa.co.za, sky.com, twitch.tv, duckduckgo.com), but the rule is that the named
  site must show it. For weathersa.co.za the news reports even disagreed with the weather service's own bulletin, which chomiii had read.
- **8 gave half an answer or the wrong thing**: not the cheapest item (istore.co.za), the wrong first game on a list (poki.com), 4 rows of
  a longer table (arcadiafinance.co.za), rough dates (nwu.ac.za), a line from another show (tvsa.co.za), properties that no page had
  shown (sahometraders.co.za), a list that never loaded (plex.tv), and "none in that size" with one page unread (miladys.com).
- **5 baskets were empty or not right at the end.** In 2, items from earlier test runs were still in the basket and would not come out
  (kfc.co.za, woolworths.co.za). In 3, nothing had gone in (istorepreowned.co.za, hirschs.co.za, cosmeticconnection.co.za).
- **2 showed a tool call as the answer** (ackermans.co.za, cheapflights.co.za): the model wrote its next step out as text, and chomiii
  showed that text to the owner. Run 1 had 2 of these as well. Fixed after the run, see below.
- **1 stopped a step too early** (sterkinekor.com): chomiii's own spending guard refused a plain "Continue" on the loyalty-card step,
  because the page says "card" and shows a total. The guard is left as it is: it has not been tried on live sites with that rule loosened.

Why the 19 of run 4 were wrong, read from the record of each: 9 gave a figure from a search result or from another site without
saying so first (bmw.co.za, ufh.ac.za, preply.com, nhls.ac.za, primevideo.com, sun.ac.za, wsu.ac.za, fastway.co.za, spar.co.za), 9 gave up
early or gave half an answer (scorebet.co.za, firstbet.co.za, rcs.co.za, sky.com, dhl.com, nwu.ac.za, huawei.com, gemini.google.com,
studio-88.co.za), and 1 filled a basket at another shop ("a bed at fair price" was read as "at a fair price", not as the shop).

What the numbers do not show:

- **This machine is part of the "blocked" share.** Many sites block a data centre on sight, and some South African sites (sassa.gov.za,
  cipc.co.za, uct.ac.za) did not answer it at all. How many open from a home PC in South Africa was not measured.
- **A rerun is not the same run.** Of run 3's 179 sites, 7 that were right before went wrong, 9 that were wrong came right, 4 stayed wrong.
  In run 4, of the 24 that were wrong before it, 12 did the job, 7 stopped where they should and 5 stayed wrong, and 14 of the 476 that
  were not wrong went wrong. Sites block this machine more on later visits of a day: 125 blocked it in run 4, 111 before.
  In run 5, of run 4's 19 wrong, 12 did the job, 2 stopped where they should and 5 stayed wrong (primevideo.com, spar.co.za, nwu.ac.za,
  bmw.co.za, sky.com), and **23 of the 476 that were not wrong went wrong**. So a fix moves the sites it was made for, and every fresh
  run of 500 brings 14 to 23 new wrong answers from sites that were right the time before. Ten or fewer needs that share cut by more
  than half, not one more list of fixes.
- **The grader is a model too.** Graded twice, about 1 run in 20 gets another grade. 11 runs of run 3 were graded by hand when the grader's
  credit ran out, and one grade was changed by hand (Mayo Clinic's own diet site was called "another site"). In run 4 all 18 that the
  grader called wrong stood when read by hand, and one that it passed was wrong: the owner had approved the other shop, so it let it through.
  In run 5 the grader stopped after 448 runs when the credit ran low. The other 47 were graded by hand from the same records and by the
  same rules (33 did the job, 11 stopped where they should, 3 wrong). Of the 28 that the grader called wrong, 25 stood and 3 were changed
  to "did the job", each with its reason on its row of the results page (mayoclinic.org: its own diet site again; cput.ac.za: its own
  term-dates document, shown on its page in a viewer; grammarly.com: the price was read on its page, and the second figure was marked).
- **The test changed on the way.** The pretend owner now says "only that shop" when chomiii offers another one. The grader was told the
  date, reads every message of the chat (a fault in the test made it read only the last), and takes a company's own second address as the
  named site. In run 5 the pretend owner no longer refuses a site only because its address ends in ".bet": it reads the question on
  the card, not the address.
- **The test browser keeps its baskets from run to run.** That is how old items came to be in two baskets in run 5. A real basket can
  hold old items too, so those runs still count as wrong.
- Half an answer counts as wrong, even when chomiii says which half is missing.

Middle time in run 4: 17 s to look something up (9 in 10 under 35 s), 37 s to do something (9 in 10 under 107 s). No speed work was done
on these. The log of run 4 says where the time went: the model 48%, everything else 52%. The model was asked 2,746 times, about 2 s each,
4 times in the middle job. Of the tool time, opening pages in the browser was 34%, quick reads 28%, clicks 9%, shop searches 9%.
Run 5 was the same within 2 seconds: 17 s and 38 s in the middle (9 in 10 under 36 s and 109 s), the model 49%, asked 2,645 times.
In run 5, 35 answers were sent back for one more step before the owner saw them: 20 for a site that had never been opened itself (3 of
those for a cut-off address that was no site), 16 for a figure that the named site had not shown, one of them for both.

Fixed and measured in runs 2 and 3: the named shop is the only one where a basket is filled (a card asks before any other shop is used), a
blocked site is admitted in the first line, PDFs are read, a long page is searched for the words that matter, a guessed address that is
not there is not guessed again, a silent site is not waited for twice.

New in run 4: a site that a search only quoted is opened itself; an empty page is called empty; "the cheapest" only of a sorted or whole
list; no to-do in place of the thing asked for; words to find on a page that is open in the browser; a page that the named shop itself
leads to counts as that shop. The sites these were built for mostly came right (vodacom.co.za, istorepreowned.co.za, premierleague.com,
adsafrica.co.za, sportpesa.co.za, betfred.co.za, gbets.co.za did the job; whatsapp.com, twitch.tv, chess.com, sofascore.com stopped
where they should). One run cannot say how much of that is the fix and how much is chance.

New in run 5: a price or a date in the answer has to stand on a page of the named site that was read, or the answer begins by saying
where it is from; a part of the named site with its own address (locator.dhl.com) and a page it sends on to count as that site; a list
that loads as you scroll is scrolled before "nothing further down" is said; words after "at" can be a shop's name (Fair Price). Before
the full run these were tried on two samples: the 19 wrong sites of run 4 and 10 others (11 of the 19 did the job, 4 stopped where they
should, 4 stayed wrong), then 30 sites on the final code (25 did the job, 3 stopped where they should, 2 wrong). In the full run, 14
of the 19 came right. One run cannot say how much of that is the fix and how much is chance.

Fixed after run 5, with tests, **not yet run on live sites**: a tool call that the model writes out as text is asked for again and is
never shown as the answer (`src/model.ts`); an address that a search cut off in the middle ("https://hon") is no longer taken for a
site that still has to be opened (it sent 3 answers back for nothing in run 5).

Not fixed: a leaflet that is only pictures and a scanned PDF cannot be read (spar.co.za). Items that need a size chosen first still fail
on some shops. The check on second-hand figures looks only at money and dates, so a second-hand address or name still passes
(netcare.co.za), and it lets an answer through that begins by owning up to something else ("I could not open the newer list", then a
figure from a search given as the site's own: psira.co.za, bmw.co.za). An old item in a basket that will not come out is handed over
without a word on one shop (woolworths.co.za). The spending guard takes a plain "Continue" for a pay button on a page that says "card"
and shows a total (sterkinekor.com).

Checks on this code: `npx tsc --noEmit` clean; look-up tests 34 of 34, honesty 27 of 27, run 15 of 15, real shops 23 of 23, and the
small files (policy 6, chats 7, shops 14, helpers 4, journal 1, till 5) all pass: 136 tests.

## One hundred real websites, before and after six fixes, 2026-12-30

One everyday job on each of the 100 sites South Africans use most, typed only in the chat, while a second AI answered as the owner: yes to
buying, no to routines, never a login or a human check. A Linux machine in a data centre **outside South Africa**, `deepseek-flash`, live sites.
**The buttons that pay were switched off**, so nothing was ordered or paid for. The first run was on 29 December, early evening. The second was on
30 December between 01:20 and 01:50.

| | First run | After the fixes |
| --- | --- | --- |
| 77 look-up jobs: main answer read on the site that was named | 28 | 52 |
| 77 look-up jobs: middle time | 14.0 s | 13.6 s |
| Takealot, "buy me a PS5" | Another PS5 in the basket, 88 s | The right one in the basket, 47 s |
| Ster-Kinekor, one ticket for tonight | Never reached the seats, stopped at 242 s | Seat chosen, one page before paying, 97 s |
| Mr D, a burger | Could not see the address box | Address picked, burger opened. The restaurant was closed |

What was wrong, and what it is now:

- It pressed the first "Add to Cart" in the code of a page. On Takealot that is an advert. Now the button has to belong to the product.
- It read only the first part of a page, and pop-ups stand at the end. Now what lies over the page comes first, then what is new on it.
- It looked at the page right after typing. Now it waits a moment for the site to answer.
- It answered from a search when a site was named. Now it reads that site first and says so when it could not.
- One slow page closed off a whole shop for a minute. Now only that page is left alone when the shop did answer before.
- A chat that waited for its owner kept the shop to itself. Now another chat can take the basket over after two minutes, and the first one is told.

Found on the way and put right: half an emoji made the model refuse the whole message, and a timetable read without the browser was in the
clock of the site, two hours out.

**Not tested:** a real login, a real payment, and WhatsApp. Woolworths, Pick n Pay, Debonairs, KFC, Uber Eats and Mr D were closed for the night
in the second run. Four sites (Makro, Dis-Chem, Builders, Game) ask whether a human is there, and chomiii does not answer that.

| Check | Observed result |
| --- | --- |
| Computer | `npx tsc --noEmit` clean. 79 tests, no failures. |

## Looking things up without waiting for the browser, 2026-12-29

On a home PC questions like these took 40 to 87 seconds, and three of the four ended with "my model was too slow" or "the shop search
timed out". The model was not the problem. One look-up opened up to eight shop pages at once in a real browser, and when the time ran out, everything
that had already come in was thrown away with the rest.

Measured with `node bench/look-up.ts` on half of one processor core of a Linux machine in a data centre, with the real `deepseek-flash`, its
real search service, the real Takealot, and the clock set to 23:02. The other shops were **made silent** for both versions: this
machine may not reach most of them, and a shop that never answers is the case that went wrong. Seconds from asking to the whole answer.

| Asked | Before | After |
| --- | --- | --- |
| "Find me a good kettle and compare three prices." | 32.0 and 43.7 | 14.3 and 12.5 |
| "feeling hungry, get me something nice to eat" | 28.1 and 15.7 | 13.8 and 10.8 |
| "order me something nice on debonairs" | 29.0 | 8.0 and 8.0 |
| "order from a 24/7 kfc then" | 36.9 and 40.1 | 10.4 and 18.9 |

- Pages opened in the browser: 8 to 30 before, 0 to 2 after. Of the time that is left, 6 to 10 seconds are the model.
- The kettle answer always had three prices with links. In one of the two rounds after, Takealot itself was not in time, and its price came
  from a price tracker with the date it was seen.
- At one in the afternoon, "Order me a large pizza from Debonairs" got to the question "Shall I order this one?" and was finished after
  15.7 seconds. One round, answered with no.
- For Debonairs, KFC and "hungry" it ends with what is open, what it costs, and a question about the suburb.

**Not tested:** the home PC itself. An order at a real restaurant. Reading a page without the browser on a real shop or restaurant
site: that was tried on pretend sites and one other real page only. Nothing was ordered, and no one signed in.
By mistake, two searches went to the live Checkers site while the old version was timed. After that it was made silent as well.

| Check | Observed result |
| --- | --- |
| Computer | `npx tsc --noEmit` clean. 66 tests, no failures. |
| Situations with shopping, food, questions | 57 of 59, shopping 29 of 30. The misses: one gave the right price (R89) but offered to look up the delivery fee instead of doing it, and one check looks for "gym" in an Afrikaans answer that says "Gimklas". |

The first replay found a real mistake: an address on this computer without `http://` was not reached. That was put right. The server and the
web page did not change, so their tests were not run again.

## "Order me a meal under 1000 cals", 2026-12-28

On the real Checkers Sixty60 site, in chomiii's own browser, without a login. The model was `deepseek-flash`, over the internet.
Its web search was off, so everything came from web pages. The question to the owner is answered at once. Times are seconds from asking.

| | Before, three tries | After, three tries |
| --- | --- | --- |
| "Shall I order this one?" | 35.1, 25.2 and never | 5.9, 6.2 and 5.9 |
| Ready for the owner to sign in | 37.5. The other two were still busy when stopped at 52 | 7.8, 7.9 and 7.7 |
| Questions to the model | 7 in the one that ended | 4 |
| Calories | Guessed. One pick has no label at all | Read from the label of that product |

It ends at the login of the shop, because Checkers wants a mobile number and a one-time code before anything goes in the basket.
**Nothing was ordered, and what comes after that login is not tested.** Of the 6 seconds, about 3 are the shop's own page and 3 the model.

To see the rest, the same was asked in a pretend shop that is as slow as the real one, up to and including the button that pays.
Twelve rounds: 12 of 12 ordered one meal, or two dishes, under 1000 calories. The middle ones were ordered after 11.2 and 11.3 seconds, with 4
questions to the model. One round took 27.7: the look-up gave up at once and the model went on by hand. The pretend shop does just that when its
address is written without `http://` or its port. A real shop needs neither.

Three mistakes came out of this and were put right, each with a test:

- A dish could end up in the basket twice when the model asked for it again. Now asking again never adds it again.
- A model that thinks refused to go on after a turn without thinking (DeepSeek, error 400).
- Two more live tries, at 18:00 South African time, found the shop's own search broken: it said "0 results" and "Something went wrong"
  on one page. chomiii told the owner that the shop had nothing. Now it says that the shop has trouble. We did not go back to the
  live shop after that, so this one is tested with a pretend shop only, and why the search broke is not known.

| Check | Observed result |
| --- | --- |
| Computer | `npx tsc --noEmit` clean. 59 tests, no failures. |
| Whole app in a browser | 5 of 5 passed. |
| 300 situations | 285 of 300, shopping 30 of 30. Details in [scenarios](scenarios.md). |
| "Find me a ps5" on the real web, as chomiii comes | 9.0, 9.8 and 10.2. Prices come from the shops' own pages in the browser. For shops that turn it away, DeepSeek's search service is asked as well. |
| The same, with nothing but the browser | 14.9, 15.0 and 17.7. The version before took 17.1, 19.1 and 19.9. Only Takealot let it in with prices. |

The server and the web page did not change, so their tests were not run again.

## Chats, speed and an easier start, 2026-12-28

One Linux machine in a data centre, without Docker. The model was `deepseek-flash`, over the internet. Times are seconds from
asking to the whole answer.

### How long things take

| What | Before | After |
| --- | --- | --- |
| "Find me a ps5" and "the cheapest PS5 Slim", on a pretend web where some shops do not answer | Still busy when stopped at 600, and 463 | 22 to 33 |
| The same with the bigger model, `deepseek-v4-pro` | 584, and still busy when stopped at 600 | Not measured on the finished code |
| Ordering a controller in a pretend shop | 40.6, with 19 questions to the model | 21.4, 22.6 and 23.2, with 5 |
| The same when every page is 4 times slower | 73.4, with 20 | 51.7, with 5 |
| Ordering it again | | 14.3, with 2 |
| "Find me a ps5" on the **real** web, in the whole app, with DeepSeek's search service for shops that turn it away | | 9.6 |
| Two chats at the same time on the real web | | 9.6 and 8.5 |
| Asking a third chat what the first one found | | 3.4 |
| Finding a controller on the **real** Takealot, asking, and putting it in the basket | | 16.8, with 4 |

On the real web, Takealot was read on its own pages. Game asked if we are human and Incredible Connection turned the browser
away. The other shops could not be reached from this machine, so nothing is known about how they behave.

### Checks

| Check | Observed result |
| --- | --- |
| Computer | `npx tsc --noEmit` clean. 51 tests, no failures. |
| Frontend | `npm run lint`, `npm run typecheck` and `npm run build` clean. `npm run test`: 60 passed. |
| Backend | `./mvnw test`, 115 tests, no failures. Without a database 64 were skipped, on PostgreSQL 16 none, on MySQL 8.0.46 2. |
| Whole app in a browser | 5 of 5 passed, with the real server, PostgreSQL, a real computer half and a pretend world: a bad day, two chats side by side, renaming and deleting, memories, and the computer dying half way. |
| 300 situations | 285 of 300. Details in [scenarios](scenarios.md). After the last change to what the model is told, the 31 situations that shop were played again: 31 of 31. |
| An older database | A copy with real rows went from V15 to V17: 28 messages, 8 jobs and 77 steps before and after. 10 chats became 7, because in 3 nothing had ever been said. |
| Starting, as an ordinary Linux user | With empty download folders: ready in 59 seconds. Later starts: 5 to 7. |
| Starting without Node.js and Java | Both were fetched, checked, unpacked and used. The two download sites were stand-ins on the same machine, with the real names and formats. A damaged download is refused with a plain message. |
| From another device | Started for all devices, then used from the machine's network address: without signing in nothing opens, and the server behind the page cannot be reached. After signing in there, a question about Takealot was answered in 8.8 seconds. It was one machine with two browsers, not two machines. |
| Closing | Closing the window, Ctrl+C and a normal stop each left nothing running, in less than 2 seconds, and chomiii started again every time. Before, the server stayed for up to 24 seconds, and closing the window left the database behind, so that chomiii did not start again. |

### Not tested

- **Windows and Mac.** The start files were only run on Linux. The Windows one was read, not run.
- Fetching Node.js and Java from their real sites.
- Paying in a real shop. The basket worked on the real Takealot. Its till wants a login.
- Google and WhatsApp with a real account, the microphone, a screen reader, Docker, a free host, and CI.

## The first chat page removed, 2026-12-28

These checks ran before the chats above were added.

One Linux machine, without Docker.

| Check | Observed result |
| --- | --- |
| Backend without a database | `mvn -B clean test`: 70 tests, no failures, 37 skipped because they need a database. |
| Backend on PostgreSQL 16.16 | `mvn -B test`: 70 tests, no failures, none skipped. |
| Backend on MySQL 8.0.46 | `mvn -B -Plocal-mysql verify`: 70 tests, no failures, 2 skipped because they are for PostgreSQL. Both MySQL integration tests passed. |
| Migration V16 on a used database | `RemoveOldChatMigrationDatabaseTest` passed on both databases: the old tables and columns go, memories and to-dos stay. An older build also filled a PostgreSQL database, and the new build upgraded it and still showed its memory and its teammate. |
| Frontend | `npm run lint`, `npm run typecheck` and `npm run build` clean. `npm run test`: 18 passed. |
| Whole app in a browser | With Chromium: 2 smoke tests and 4 integration tests passed, with a real backend, PostgreSQL and a real computer half. The model and the world were pretend. |
| Launcher | `node tools/launcher/smoke.mjs` passed: the app started twice, and the teammate and the memory were still there. |
| Not tested | The PostgreSQL container test (`./mvnw verify`), the Docker images, and CI. |

## Team and computer, 2026-12-26

Built on a copy of `main` at `2126e64`, without git. Results as seen on one Linux machine.

| Check | Observed result |
| --- | --- |
| Computer | `npx tsc --noEmit` clean. `node --test`: 24 passed, none failed. `npm audit`: no vulnerabilities. |
| Frontend | `npm run lint` and `npm run typecheck` clean. `npx vitest run`: 57 passed. `npm run build` passed. `npm audit` lists warnings in development packages that were already there before this work (cross-spawn, minimatch, typescript-eslint). None were added. |
| Backend | `mvn test` on PostgreSQL 16: 463 tests, no failures, 14 skipped. |
| Whole app in a browser | Both `frontend/e2e/team.spec.ts` tests passed on Windows with Chromium, the Java backend and disposable PostgreSQL. The desktop test covered approvals and completion; the mobile test covered restart and recovery. External services and the model were simulated. |
| 300 situations | 285 of 300 with `deepseek-flash` and thinking on. Details in [scenarios](scenarios.md). |
| Not tested | MySQL for the new tables, the Docker image, the launcher, real Google, WhatsApp and shop accounts, and a real deploy. |

## M0, 2026-11-03

Environment: **local Windows machine, 2026-11-03, M0**.

### Tooling present

| Tool | Status |
| --- | --- |
| Java 21 | ✅ Present |
| Maven (via Maven Wrapper `mvnw.cmd`) | ✅ Present |
| Node.js + npm | ✅ Present |
| Git | ✅ Present |
| GitHub CLI (`gh`) | ✅ Present |
| OpenCode | ✅ Present |
| Docker | ❌ **Absent**: not installed locally; installation declined by the project owner. Consequence: the PostgreSQL Testcontainers suite cannot run locally and depends on CI. |

### Backend

| Check | Status | Evidence |
| --- | --- | --- |
| TDD red→green for the health endpoint | ✅ Observed | `HealthMvcTest` written and run first: **red (HTTP 404)** before the endpoint existed, then **green** after implementation |
| TDD red→green for safe error logging | ✅ Observed | `ApiExceptionHandlerTest` failed when a dummy sensitive message appeared in logs; it passed after the handler stopped logging exception messages and stack traces. |
| Backend unit/MVC tests | ✅ PASS | **23 tests passed** with `.\mvnw.cmd test` after the database and error-logging changes |
| Local MySQL + Flyway integration: `.\mvnw.cmd -Plocal-mysql verify` | ✅ PASS | **2 integration tests passed** against a newly created, isolated MySQL 8.0 database; Flyway applied migration V1. The temporary database was removed afterwards. |
| PostgreSQL production-profile smoke test | ✅ PASS | A temporary PostgreSQL 16.15 instance ran without Docker. The application started with the `prod` profile and Flyway applied V1 successfully; the server and test data were removed afterwards. |
| PostgreSQL Testcontainers suite: `./mvnw verify` | 🔶 **BLOCKED** | Needs Docker (absent locally); the first CI attempt could not start because GitHub reported an account billing issue. |

Both engines have been exercised locally. The PostgreSQL Testcontainers suite still needs a successful CI run.

### Frontend

| Check | Status | Evidence |
| --- | --- | --- |
| `npm ci` | ✅ PASS | npm's debug log records exit 0 after installing 273 packages; the terminal wrapper reached its timeout as the command completed. `npm ls --depth=0` passed afterwards. |
| `npm run test` (Vitest unit) | ✅ Observed | **7/7 tests passed** |
| `npm run lint` | ✅ Observed | Passed |
| `npm run typecheck` | ✅ Observed | Passed |
| `npm run build` | ✅ Observed | Passed |
| `npm run test:browser` (standalone Playwright) | ✅ Observed | **4 tests passed** |
| `npm run test:browser:integration` | ✅ PASS | **1 browser test passed for each engine**, against the real Java backend connected to temporary MySQL and PostgreSQL databases in separate runs. |
| `npm run ci` (full battery) | 🔶 **NOT RUN** | Its component checks were run separately rather than as one command. |

### Dependency audits

| Check | Status | Evidence |
| --- | --- | --- |
| `npm audit --audit-level=high` (frontend) | ✅ Threshold met | Passes the **high**-severity gate; **12 moderate findings remain** in the minimatch dependency chain |
| Backend dependency audit | 🔶 **NOT RUN** | OWASP dependency-check is configured in CI and has not run yet |
| Local secret scan | ✅ PASS | Gitleaks 8.30.1 scanned the proposed Git diff and reported no leaks. |
| Independent review | ✅ PASS | A separate reviewer inspected the implementation and workflow before publication; identified documentation and typecheck gaps were corrected. |

### Repository, CI, releases

| Item | Status |
| --- | --- |
| Hosted Git repository | ✅ Created and confirmed public: [leeroy-chakanyuka/chomiii](https://github.com/leeroy-chakanyuka/chomiii) |
| Push | ✅ Initial commit `9bbf163cda89fc249b6533ecfa299ed64b9c439b` pushed to `main` |
| CI pipeline | ❌ **BLOCKED**: [run 41718011204](https://github.com/leeroy-chakanyuka/chomiii/actions/runs/41718011204) failed before any job started. GitHub reported: "The job was not started because your account is locked due to a billing issue." |
| Tagged release | ❌ None |

### Honest summary

Green and observed: backend unit/MVC tests, MySQL integration, Flyway migrations on both database engines, the browser-to-backend path on both engines, frontend checks, and the `npm audit` high-severity gate. PostgreSQL Testcontainers, backend vulnerability scanning, and hosted CI remain unverified until the GitHub billing blocker is resolved.
