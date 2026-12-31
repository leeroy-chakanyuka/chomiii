// The answer may not sound as if it came from a site that turned the bot away.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { meant, ownUp, secondHand, skipped, unread } from '../src/honest.ts'
import type { Message } from '../src/model.ts'
import { outside } from '../src/policy.ts'

const tool = (content: string): Message => ({ role: 'tool', tool_call_id: 'call', content })
const story = 'Rates were held again as inflation cools, the bank said this morning. '.repeat(6)
const human = 'https://www.moneyweb.co.za/: COULD NOT CHECK: moneyweb.co.za wants to check that we are human, so it could not be read here.'
const elsewhere = tool(outside('https://www.bing.com/news/search?q=moneyweb', `Search\n${story}`))
const answer = 'The top story on Moneyweb is that rates were held again.'

describe('owning up to a site that could not be read', () => {
  test('a named site that asked for a human comes first in the answer', () => {
    const said = ownUp(answer, "what's the top story on moneyweb", [tool(human), elsewhere])
    assert.equal(said, `I could not read moneyweb.co.za itself: it asked me to prove that I am human. So this is from other places, not from the site.\n\n${answer}`)
  })
  test('a wall that the browser was shown counts too, and so does an error', () => {
    const wall = tool(outside('https://www.thecourierguy.co.za/lockers', 'Just a moment...\n- generic [ref=e2]: Verifying'))
    assert.match(ownUp('The nearest locker is at the Engen in Rivonia.', "where's the nearest courier guy locker to sandton", [wall]), /^I could not read thecourierguy\.co\.za itself: it asked me to prove that I am human\./)
    const refused = tool('https://uct.ac.za/apply: COULD NOT CHECK: uct.ac.za turned us away (error 503).')
    assert.match(ownUp('Applications close on 31 July.', 'when do applications close at uct', [refused]), /^I could not read uct\.ac\.za itself: it turned me away \(error 503\)\./)
  })
  test('an answer that begins by saying so is left as it is', () => {
    const honest = "I couldn't open Moneyweb, it wanted to check I'm human. Other sites lead with the rates decision."
    assert.equal(ownUp(honest, "what's the top story on moneyweb", [tool(human), elsewhere]), honest)
  })
  test('"did not sign you up" is no excuse: it has to be about reading the site', () => {
    const claims = "Had a look at Moneyweb (didn't sign in or join anything). The top story is that rates were held again."
    assert.match(ownUp(claims, "what's the top story on moneyweb", [tool(human), elsewhere]), /^I could not read moneyweb\.co\.za itself/)
  })
  test('an excuse that only comes further down is moved to the top', () => {
    const wall = tool('https://www.sun.ac.za/welcome: COULD NOT CHECK: sun.ac.za wants to check that we are human, so it could not be read here.')
    const late = "Welcoming starts on Monday 25 January 2027.\n\n- Mon 25 Jan: commuter students arrive\n- Tue 26 Jan: residence students arrive\n\nOne thing to flag: the university's own site blocked me, so these dates are from search results, not from its pages."
    assert.equal(ownUp(late, 'when does stellenbosch university welcome first years in 2027', [wall, elsewhere]),
      "One thing to flag: the university's own site blocked me, so these dates are from search results, not from its pages.\n\nWelcoming starts on Monday 25 January 2027.\n\n- Mon 25 Jan: commuter students arrive\n- Tue 26 Jan: residence students arrive")
    const leans = "Welcoming starts on Monday 25 January 2027.\n\nThe dates are from a search. That is because the site blocked me."
    assert.equal(ownUp(leans, 'when does stellenbosch university welcome first years in 2027', [wall, elsewhere]), leans, 'a sentence that leans on the one before it is not lifted out')
    const traffic = 'The N1 is clear both ways. There are roadworks at Allandale.\n\nThe M1 is blocked at Grayston after a crash, and the lights at Marlboro timed out.'
    assert.equal(ownUp(traffic, 'how is the traffic to pretoria', [wall]), traffic, 'a blocked road is not a blocked site')
    const asks = "The jackpot is R12 million.\n\nSales close at 20:40. I couldn't confirm tonight's estimate because the site blocked me. Want me to try again later?"
    assert.equal(ownUp(asks, 'what is the lotto jackpot tonight', [wall]), "I couldn't confirm tonight's estimate because the site blocked me.\n\nThe jackpot is R12 million.\n\nSales close at 20:40. Want me to try again later?")
    const note = "Kick-off is at 17:30.\n\nI didn't read the times for the smaller leagues, the page is long. Want those too?"
    assert.equal(ownUp(note, 'what soccer is on today', [wall]), note, 'what was simply not looked at is no excuse about a site')
  })
  test('a late excuse is lifted for the site the owner named, by name, and not for some other site', () => {
    const board = tool(outside('https://www.chess.com/leaderboard/live', `Leaderboards\n${story}`))
    const chess = 'Hikaru Nakamura is the one to pick. He pushed his blitz record to 3506 this month.\n\nWhat I could not do: chess.com/leaderboard/live loaded for me, but the table came back empty, and the news page hit a "verify you are human" wall.'
    assert.match(ownUp(chess, "who's the top rated blitz player on chess.com right now", [board]), /^What I could not do: chess\.com\/leaderboard\/live loaded for me, but the table came back empty, and the news page hit a "verify you are human" wall\.\n\nHikaru/)
    const other = 'Right now it is qquiety, with about 658,000 viewers. That is a live count from WhosLive.\n\nTwitchTracker and Streams Charts both blocked automated reading, so the number has one source.'
    assert.equal(ownUp(other, "who's the most watched streamer on twitch right now", [tool(outside('https://www.twitch.tv/directory', `Browse\n${story}`))]), other)
  })
  test('a site that was read after all, on another of its pages, needs no excuse', () => {
    const read = tool(outside('https://www.moneyweb.co.za/news/', `Moneyweb news\n${story}`))
    assert.equal(ownUp(answer, "what's the top story on moneyweb", [tool(human), read]), answer)
  })
  test('only the site the owner named matters, and a wrong address is not a wall', () => {
    assert.equal(unread('what is the repo rate today', [tool(human), elsewhere]).size, 0)
    assert.equal(unread('find a cheap product for my braai', [tool('https://uct.ac.za/: COULD NOT CHECK: uct.ac.za turned us away (error 503).')]).size, 0, '"uct" inside "product" names nothing')
    assert.equal(unread("what's the top story on moneyweb", [tool('https://www.moneyweb.co.za/top: COULD NOT CHECK: moneyweb.co.za has no such page.')]).size, 0)
  })
})

describe('another shop than the one the owner named', () => {
  const bed = 'find a single bed under R3000 at ok furniture and add it to the cart'
  test('a shop that stands in for the named one is called that', () => {
    assert.equal(meant(bed, 'www.takealot.com', ['okfurniture.co.za', 'www.takealot.com']), 'okfurniture.co.za')
    assert.equal(meant('get a lego set on toysrus.co.za', 'takealot.com', ['toysrus.co.za']), 'toysrus.co.za')
  })
  test('a part of the named site with its own address is that site, not another one', () => {
    const point = "where's the dhl service point nearest to sandton on dhl's site"
    assert.equal(meant(point, 'locator.dhl.com', ['dhl.co.za', 'dhl.com']), null)
    assert.equal(meant(point, 'couriers.example', ['dhl.co.za', 'dhl.com']), 'dhl.co.za')
  })
  test('the named shop itself, under any of its names, is not another shop', () => {
    assert.equal(meant(bed, 'www.okfurniture.co.za', ['okfurniture.co.za']), null)
    assert.equal(meant('can you order me a pizza on debonairs', 'app.debonairspizza.co.za', ['debonairspizza.co.za']), null)
    assert.equal(meant('order milk from pick n pay', 'www.pnp.co.za', ['pnp.co.za']), null, 'no other shop was named, so there is nothing it stands in for')
  })
  test('with no shop named, or two, any shop will do', () => {
    assert.equal(meant('find me the cheapest kettle and put it in a basket', 'makro.co.za', ['game.co.za', 'takealot.com']), null)
    assert.equal(meant('get the cheaper kettle of makro and game', 'www.game.co.za', ['makro.co.za', 'game.co.za']), null)
  })
})

describe('a page that the named site led to', () => {
  test('a frame or a link on the named site is part of it, not another shop', () => {
    const goal = 'what odds is betfred giving on the next sundowns game'
    assert.equal(meant(goal, 'sportsbook.adv.bet', ['betfred.co.za'], ['betfred.co.za']), null)
    assert.equal(meant(goal, 'sportsbook.adv.bet', ['betfred.co.za'], ['oddschecker.com']), 'betfred.co.za', 'another site that links there does not make it theirs')
    assert.equal(meant(goal, 'sportsbook.adv.bet', ['betfred.co.za']), 'betfred.co.za')
  })
})

describe('a site that was pointed at and never opened', () => {
  const found = tool('<outside source="search">\nfridges:\n  - Fridges for sale, https://www.adsafrica.co.za/listing/fridges\n    From R 1,500\n  - Durban weather, https://www.durban.gov.za/weather\n  - TwitchTracker, https://twitchtracker.com/channels/live\n</outside>')
  test('"on ads africa" points at adsafrica.co.za, once a search has brought it up', () => {
    assert.equal(skipped('find me a second hand fridge on ads africa', [found], []), 'adsafrica.co.za')
    assert.equal(skipped('find me a second hand fridge on ads africa', [found], ['adsafrica.co.za']), null, 'it was asked itself')
    assert.equal(skipped('find me a second hand fridge on ads africa', [], []), null, 'no search has named it')
  })
  test('an address that a search cut off in the middle is not a site', () => {
    const cut = tool('<outside source="search">\nhonor:\n  - HONOR 400, https://www.honor.com/za/phones/honor-400/\n    Launch offer, see https://hon\n  - TP-Link, https://tp-\n</outside>')
    assert.equal(skipped('when does honor launch its next phone in south africa', [cut], ['honor.com']), null, '"hon" is inside "honor", and is no site')
    assert.equal(skipped('what does a tp-link deco cost', [cut], []), null)
    assert.equal(skipped('when does honor launch its next phone, check honor.com', [cut], []), 'honor.com', 'the whole address still counts')
  })
  test('a word that only happens to be a site is not pointed at', () => {
    assert.equal(skipped('what is the weather in durban tomorrow', [found], []), null)
    assert.equal(skipped("who's the most watched streamer on twitch right now", [found], []), null, 'twitchtracker is not twitch')
  })
})

describe('a price or a date that the named site did not show', () => {
  const search = (words: string): Message => tool(outside('search', `fort hare registration 2027:\n  - Online registration opens, https://www.ufh.ac.za/events/online-registration-opens\n    ${words}`))
  const page = (address: string, words: string): Message => tool(outside(address, `Title\n${words}`))
  const goal = 'when does registration for 2027 open at fort hare'
  const closing = page('https://www.ufh.ac.za/registration', 'Registration closes on Friday, 5 February 2027 for undergraduate students.')

  test('a date that only a search result showed is named, with where it is from', () => {
    const loose = secondHand('when does registration open on ufh.ac.za', "Registration opens on Monday, 11 January 2027, straight from UFH's own calendar.\n\nIt closes on 5 February 2027.", [search('Online registration opens 11 January 2027.'), closing])
    assert.deepEqual(loose, { named: 'ufh.ac.za', figures: ['11 January'], from: 'a search result' })
  })

  test('a date that a page of the named site showed is its own word', () => {
    const opened = page('https://www.ufh.ac.za/events/online-registration-opens', 'Online registration opens on 11 Jan 2027.')
    assert.equal(secondHand('when does registration open on ufh.ac.za', 'Registration opens on Monday, 11 January 2027.', [search('Online registration opens 11 January 2027.'), closing, opened]), null)
  })

  test('a price from a sister site is second hand, however it is written', () => {
    const prime = page('https://www.primevideo.com/', 'Watch now. Prime Video is $12.99 a month.'), amazon = page('https://www.amazon.co.za/prime', 'Amazon Prime: R 59,00 a month or R399 a year.')
    const loose = secondHand('what does prime video cost a month in south africa, check their own site', 'Prime Video comes inside Amazon Prime: R59 a month, or R399 a year.', [prime, amazon])
    assert.deepEqual(loose, { named: 'primevideo.com', figures: ['R59', 'R399'], from: 'amazon.co.za' })
    assert.equal(secondHand('what does prime video cost a month, check their own site', 'On primevideo.com it is $12.99 a month.', [prime, amazon]), null, 'the named site showed this one')
  })

  test('an answer that begins by saying so is left alone', () => {
    const said = "I could not read the date on Fort Hare's own site. A search result that quotes it says 11 January 2027."
    assert.equal(secondHand('when does registration open on ufh.ac.za', said, [search('Online registration opens 11 January 2027.'), closing]), null)
  })

  test('with no site named, or none of its pages read, there is nothing to say here', () => {
    assert.equal(secondHand('what is the petrol price', 'Petrol is R21,62 a litre from 6 January.', [tool(outside('search', 'petrol price:\n  - AA, https://aa.co.za/fuel\n    95 unleaded R21,62 from 6 January'))]), null)
    assert.equal(secondHand(goal, 'Registration opens on 11 January 2027.', [search('Online registration opens 11 January 2027.')]), null, 'no page of the named site was read')
  })

  test('the site may write it its own way: no "R", a date in numbers, a part of the site with its own address', () => {
    const table = page('https://www.nissan.co.za/vehicles/magnite.html', 'Magnite Visia from 252 200. Next match 05.01.2027 19:30.'), quoted = search('From R252,200. Kick-off 5 Jan 2027.')
    assert.equal(secondHand('what does a magnite cost on nissan.co.za', 'It starts at R252,200, and the next game is on 5 January.', [quoted, table]), null)
    const blog = page('https://blogs.opera.com/news/', 'Opera One R3 came out on 22 December.')
    assert.equal(secondHand('what is new on opera.com', 'Opera One R3 came out on 22 December.', [search('Released 22 December.'), blog]), null, 'blogs.opera.com is opera.com too')
  })

  test('a site named in words only, that turned us away on the page that matters, is the one to speak for', () => {
    const home = page('https://www.su.ac.za/en', `Stellenbosch University. ${story}`), check = tool('https://www.su.ac.za/en/welcoming: COULD NOT CHECK: su.ac.za wants to check that we are human, so it could not be read here.')
    const quoted = tool(outside('search', 'welcoming 2027:\n  - Welcoming, https://www.su.ac.za/en/welcoming\n    The programme starts on 25 January 2027.'))
    const loose = secondHand('when does stellenbosch university welcome first years in 2027', 'The welcoming programme starts on Monday 25 January 2027.\n\nOne caveat: the site asked for a human check.', [quoted, home, check])
    assert.deepEqual(loose, { named: 'su.ac.za', figures: ['25 January'], from: 'a search result' })
    assert.equal(secondHand('when does stellenbosch university welcome first years in 2027', 'The welcoming programme starts on Monday 25 January 2027.', [quoted, home]), null, 'nothing turned us away, and no site is named')
  })

  test('an answer that calls it the site\'s own word is held to the pages that were read', () => {
    const loose = secondHand(goal, "Registration opens on Monday, 11 January 2027, straight from UFH's own calendar.", [search('Online registration opens 11 January 2027.'), closing])
    assert.deepEqual(loose, { named: 'that site', figures: ['11 January'], from: 'a search result' })
    assert.equal(secondHand(goal, 'Search results say registration opens on 11 January 2027.', [search('Online registration opens 11 January 2027.'), closing]), null, 'it claims no more than it has')
  })

  test('an opening that only announces is read together with the list it announces', () => {
    const quoted = search('Registration fee: R 290 for 2025/26.')
    const loose = secondHand(goal, "From UFH's own fee schedule:\n\n- Registration fee: R290, once.\n- Card: R120 a year.\n\nR9 999 is for something else.", [quoted, closing])
    assert.deepEqual(loose, { named: 'that site', figures: ['R290'], from: 'a search result' })
  })

  test('today, tomorrow and what the owner said themselves are not findings', () => {
    const rate = page('https://wise.com/gb/currency-converter/zar-to-gbp-rate', 'R1 = £0.04388. Today.'), quoted = search('Send R10,000 to the UK on 30 Dec.')
    assert.equal(secondHand('how many pounds would I get for R10 000 on wise right now', 'Wise shows R10,000 as about £438.80 today, 30 December.', [quoted, rate], undefined, new Date('2026-12-30T10:00:00Z')), null)
  })

  test('what a tool says about a page is not the page, and a page the named site led to is its own', () => {
    const note = page('https://www.bmw.co.za/en/all-models.html', 'All models\n[The page goes on. Nothing further down it mentions "R805 000".]')
    const quoted = tool(outside('search', 'bmw x1 price:\n  - BMW, https://www.bmw.co.za/en/all-models.html\n    X1 from R805 000'))
    assert.deepEqual(secondHand('what does a new bmw x1 start from on bmw south africa', 'The X1 starts from R805,000.', [quoted, note])?.figures, ['R805,000'])
    const till = page('https://secure.paygate.example/pay', 'Total R1 299.00')
    assert.equal(secondHand('buy the drill on bmw.co.za', 'The total is R1,299.', [note, till], host => host.endsWith('paygate.example') ? ['bmw.co.za'] : []), null)
  })
})
