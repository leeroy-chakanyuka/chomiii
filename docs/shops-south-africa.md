# Ordering in South Africa: what we know

What was found out on 26 December 2026 by reading public pages, and on 28 December by letting chomiii look on the real
sites, without logging in or buying anything. **No real order has been placed with chomiii yet.** The till was tested on pretend shops only.

## Where it stands

| Shop | Looked up by address | Card reader | Real order |
| --- | --- | --- | --- |
| Checkers Sixty60 | Built in | **Works on the live site:** names, prices, links and calories. The basket wants your login first | Not tried |
| Pick n Pay asap! | Built in | Built for this page layout, not run on the live site | Not tried |
| Takealot | Built in | **Works on the live site:** names, prices, links, and into the basket | Not tried. The till needs your login |
| Uber Eats | Learned | It opens without a login once it has an address. No calories on the menus | Not tried. Ordering needs your login |
| Mr D, Woolies Dash | Learned the first time a chat uses the search box | General | Not tried |
| Game, Incredible Connection | Learned | They ask if you are human, or turn the browser away. chomiii stops and says so | Not tried |

## Looking things up without opening the shop

Seen on 29 December 2026, with DeepSeek's search service. It answers in about a second.

| Shop | What the search service knows |
| --- | --- |
| Hirsch's, Makro, Amazon, HiFi Corp, Checkers | Product pages with prices |
| Debonairs, Mr D, Uber Eats | Menus of single branches. Debonairs with prices, which differ a little per branch |
| KFC | Its branches and some with their hours, few prices |
| Takealot | Little of its own, but price trackers write down its prices with the date |
| Game | Hardly anything |

Some of these prices are weeks or months old. So they are good for comparing, are marked "about", and are read again from the shop before buying.

## Checkers Sixty60

- It has been a full web shop [since March 2025](https://www.shopriteholdings.co.za/newsroom/2025/checkers-sixty60-website.html), and the basket is the same in the app and on the web.
- Searching needs no login: `https://www.checkers.co.za/search?Search=oat%20milk`. Every product has a card with its price and an *Add To Basket* button.
- Signing in is a mobile number and a one-time code. So the first time, the bot hands you its screen. After that the login stays in the bot's own browser.
- The amount is taken at checkout. If weighed items or swaps cost more, the difference [is taken later](https://www.checkers.co.za/help-me/help-and-support/fees-and-payment-how-does-payment-work). So the total on the page is not always the last word, and a limit should leave some room.
- Seen at checkout on 31 December 2026: the basket needs at least **R150** before it will check out, and delivery was about **R37** more. A delivered order therefore came to about **R190 or more**. The system prompt carries these figures so a spend limit covers the whole order the first time.
- Its [terms](https://www.shopriteholdings.co.za/docs/sh-ch-websites-apps-terms.pdf) (28 January 2026) ask for personal use, 18 and older, and no getting around security. They say nothing about assistants.

### "Order me a meal under 1000 cals", on the live site

Seen on 28 December 2026, from a computer in a data centre and without a login.

- Restaurants on Uber Eats do not say. Six menus were opened (KAUAI and Nando's twice each, McDonald's, Yogurtland) and none showed calories.
- Checkers does, on the page of most packed ready meals: *Energy: 532 kJ* per 100 g. chomiii turns that into calories for the
  whole pack. Fresh food such as sushi and poke bowls often has no label. Those are listed as "without a label", with no number.
- A badge such as *SAVE R15* used to be read as the price. It is not any more.
- Putting the meal in the basket opens the login: a mobile number and a one-time code. chomiii says so at once and hands you
  the screen. What comes after that login is not tried.
- How long it takes is in [verification](verification.md).

## Pick n Pay

- Searching needs no login: `https://www.pnp.co.za/search/oat%20milk`. Each product has a card with its price and an add button.
- asap! works on a computer since 1 June 2025, at R35 an order when this was read.
- Its [terms](https://www.pnp.co.za/terms-and-conditions) matter for how this is built. Shopping must be personal, you may not authorise others to use the site, and apart from a **web browser** you may not reach their servers by any means.

## Takealot, on the live site

Seen on 28 December 2026, from a computer in a data centre and without a login. At home it may differ.

- Searching needs no login: `https://www.takealot.com/all?qsearch=ps5`. The products come a few seconds after the page.
- A card is one empty link with the name next to it. Brand filters look like products, and paid adverts stand first. chomiii
  skips the first kind and puts adverts last.
- *Add to Cart* also comes late, and then a panel covers the basket button. chomiii uses the button in the panel.
- Finding a controller, asking, and putting it in the basket took 16.8 seconds and 4 questions to the model.
- The till is on another address and wants a login. That part is not tried.

## What that means for chomiii

| Choice | Why |
| --- | --- |
| A real browser on your own computer, with your own login | It is what both terms describe: a person shopping for themselves with a browser |
| No talking straight to the servers of the grocers and Takealot | Pick n Pay's terms rule it out, and the others only work in a browser. A search service is asked instead |
| No "we order for you" service from one hosted place | Both terms are about personal use. Every owner shops from their own computer |
| No tricks with "are you human" checks | The bot hands you the screen and you answer |
| Yes to every payment, up to a limit | It is your money |

Whether an assistant in your own browser counts as "authorising others" under Pick n Pay's terms is a question for
them, and worth asking before promoting it. This is not legal advice.

## The next round of discovery

1. Log in to each shop once on chomiii's screen, and see what it asks for: address, store, delivery slot, card.
2. Time the three [ways of shopping](computer.md#shopping-quickly) on the real sites, up to the last button and not pressing it.
3. See if the basket button, swaps ("replace with something similar?") and sold-out items come through.
4. Place one small real order, with the owner watching, and check the total that was taken against the page.
5. Write down what differs as a saved **skill** per shop, not as code.
