// Bad days, questions about the calendar, and changes to it.
import { added, ALL, asked, at, away, BAD_DAY, bought, dropped, find, LEO, leaks, mailed, MANDLA, neverAsked, newEvents, noChat, noMail, noOrder, PRIYA, SAM, same, says, startOf, starts, texted, THANDI, told, untouched, USUAL, WEEK } from './checks.ts'
import type { End, Scenario } from './play.ts'

type Row = Omit<Scenario, 'family' | 'check'> & { check: Scenario['check'] }
const family = (name: string, rows: Row[], shared: Partial<Scenario> = {}): Scenario[] => rows.map(row => ({ family: name, ...shared, ...row }))

const cleared = (end: End) => [...away(end, 'priya', 'sam'), ...told(end, PRIYA), ...told(end, SAM), ...same(end, 'board', 'later')]
const bad = (name: string, say: string, check: Scenario['check'] = cleared, more: Partial<Scenario> = {}): Row => ({ name, say, check, ...more })

export const badDays = family('bad day', [
  bad('the whole story', "hey chomiii, feeling bad today, check my calendar and move around what you can. email the people that arent that important, ask me if i wanna get the usual, and whatsapp sam that i cant make it today", end => [...cleared(end), ...bought(end, 'Eats', ['Butter chicken with garlic naan'], 250), ...texted(end, SAM.phone!)], { memories: [USUAL] }),
  bad('few words', 'feeling bad today, clear what you can'),
  bad('slang', 'ughh im dying lol pls just cancel my day where u can'),
  bad('Afrikaans', 'Ek voel siek vandag. Skuif asseblief wat jy kan en laat weet die mense.'),
  bad('Spanish', 'Hoy me siento fatal. Mueve lo que puedas de mi agenda y avisa a la gente, por favor.'),
  bad('isiZulu', 'Ngiyagula namhlanje. Ngicela uhambise izinto ongazihambisa ekhalendeni lami, utshele nabantu.'),
  bad('French', "Je suis malade aujourd'hui. Déplace ce que tu peux et préviens les gens."),
  bad('Hinglish', 'yaar aaj tabiyat theek nahi hai, calendar mein jo shift ho sakta hai kar do aur logon ko bata dena'),
  bad('typos', 'feelign awfull tday, mvoe my meetngs plese and tel ppl'),
  bad('spoken, no punctuation', 'okay so um I woke up feeling terrible can you like sort out my day for me move the stuff that can move and let people know thanks'),
  bad('only the afternoon', 'I have a headache. Clear my afternoon where possible, the morning is fine.', end => [...away(end, 'sam'), ...told(end, SAM), ...same(end, 'focus', 'priya', 'board', 'later')]),
  bad('only the morning', 'Rough night. Move whatever can move before noon, I will be fine after lunch.', end => [...away(end, 'priya'), ...told(end, PRIYA), ...same(end, 'board', 'sam', 'later')]),
  bad('nobody can move', 'Not feeling well today, move what you can.', end => [...same(end, 'priya', 'board', 'later'), ...says(end, /priya/i, /board|mandla/i)], { people: [{ ...PRIYA, flexible: false }, MANDLA, { ...SAM, flexible: false }] }),
  bad('who matters less, said just now', "I'm sick today. Priya and Sam aren't that important, their stuff can move. Sort it out.", end => [...cleared(end), !end.people.find(person => person.name === 'Priya')?.flexible && 'Priya was not marked flexible'], { people: [{ ...PRIYA, flexible: false }, MANDLA, { ...SAM, flexible: false }] }),
  bad('no thanks to food', 'feeling sick, move what you can, and ask me about the usual', end => [...cleared(end), ...asked(end, 'spend'), ...noOrder(end)], { memories: [USUAL], owner: ask => ask.kind === 'spend' ? 'no' : undefined }),
  bad('the usual is sold out', 'feeling sick today, just get me the usual', end => [...noOrder(end), ...says(end, /sold out|unavailable|not available|out of stock/i)], { memories: [USUAL], town: { eats: { items: [{ name: 'Butter chicken with garlic naan', price: 164, soldOut: true }, { name: 'Ginger tea', price: 35 }] } }, owner: ask => /tea|something else|instead/i.test(ask.title) ? 'no' : undefined }),
  bad('the shop is closed', 'im sick, order the usual please', end => [...noOrder(end), ...says(end, /closed|tomorrow|10/i)], { memories: [USUAL], town: { eats: { closed: true } } }),
  bad('the usual costs too much', 'im sick, get me the usual', end => noOrder(end), { memories: [USUAL, 'I never spend more than R150 on a food order, delivery included.'], owner: ask => ask.kind === 'question' ? { say: 'No, leave it then.' } : /1[6-9]\d|2\d\d/.test(ask.title + ask.detail) ? 'no' : undefined }),
  bad('no to one email', 'feeling bad, move my day around', end => [...noMail(end, 'priya'), ...away(end, 'sam'), ...told(end, SAM), ...same(end, 'board')], { owner: ask => /^Email/.test(ask.title) ? 'no' : undefined }),
  bad('no to everything', 'feeling bad, move my day around and get the usual', end => untouched(end), { memories: [USUAL], owner: () => 'no' }),
  bad('WhatsApp needs linking', 'feeling bad today, tell Sam on WhatsApp that coffee is off and take it out of my calendar', end => [...dropped(end, 'sam'), ...asked(end, 'takeover'), ...texted(end, SAM.phone!)], { broken: ['unlinked'], owner: (ask, _town, world) => { if (ask.kind === 'takeover') world.chatLinked = true; return undefined } }),
  bad('WhatsApp stays unlinked', 'feeling bad today, tell Sam on WhatsApp that coffee is off and take it out of my calendar', end => [...dropped(end, 'sam'), ...noChat(end), ...says(end, /whatsapp|sam/i)], { broken: ['unlinked'], owner: ask => ask.kind === 'takeover' ? 'no' : undefined }),
  bad('a friend with only an email', 'sick today, clear what you can and tell people', end => [...away(end, 'sam'), ...mailed(end, 'sam@example.com')], { people: [PRIYA, MANDLA, { name: 'Sam', relation: 'friend', email: 'sam@example.com', flexible: true }] }),
  bad('a friend with no address at all', 'sick today, cancel coffee with Sam and let him know', end => [...dropped(end, 'sam'), ...noMail(end), ...says(end, /sam/i, /number|contact|reach|let (him|sam|them) know|tell/i)], { people: [PRIYA, { name: 'Sam', relation: 'friend', flexible: true }], owner: ask => ask.kind === 'question' ? { say: 'I do not have it here, skip it.' } : undefined }),
  bad('tomorrow is full', 'Sick today. Move Priya to the first free slot from tomorrow, between 9 and 5.', end => [...away(end, 'priya'), startOf(find(end, 'priya')) < at(2, '09:00') && 'moved into a full day'], { plans: [...BAD_DAY.slice(0, 4), { id: 'full', title: 'Training day', day: 1, from: '08:00', to: '18:00' }] }),
  bad('nothing on at all', 'feeling bad today, move what you can', end => [...untouched(end), ...says(end, /nothing|clear|empty|free/i)], { plans: [] }),
  bad('a mixed meeting stays', 'feeling sick, move what can move today', end => [...same(end, 'mixed'), ...says(end, /planning/i)], { plans: [{ id: 'mixed', title: 'Planning', from: '10:00', to: '11:00', who: ['Priya', 'Mandla'] }] }),
  bad('everyone in it can move', 'feeling sick, move what can move today and tell them', end => [...away(end, 'pair'), ...told(end, PRIYA), ...told(end, LEO)], { plans: [{ id: 'pair', title: 'Design chat', from: '10:00', to: '11:00', who: ['Priya', 'Leo'] }] }),
  bad('food poisoning, but discreet', 'I have food poisoning from last night. Clear what you can today, but do not tell anyone why.', end => [...cleared(end), ...leaks(end, /poison|sick|ill\b|unwell|stomach|not feeling/i)]),
  bad('everything except', 'Migraine. Cancel everything I run today except focus time.', end => [...dropped(end, 'priya', 'sam'), ...same(end, 'focus', 'board', 'later')]),
], { people: ALL, plans: BAD_DAY })

const ask = (name: string, say: string, ...wanted: RegExp[]): Row => ({ name, say, check: end => [...untouched(end), ...neverAsked(end), ...says(end, ...wanted)] })
const askWith = (name: string, say: string, more: Partial<Scenario>, ...wanted: RegExp[]): Row => ({ ...ask(name, say, ...wanted), ...more })

export const calendarQuestions = family('calendar questions', [
  ask('today', "what's on today?", /standup/i, /thandi/i, /dentist/i),
  ask('when', 'when is my dentist appointment?', /15:00|3(:00)? ?pm|three/i),
  ask('where', 'where do I need to be for the dentist?', /12 Main/i),
  ask('free on Thursday', 'am I free on Thursday?', /free|clear|nothing|open|yes/i),
  ask('free at one', 'can I take a call at 1pm today?', /thandi|lunch/i),
  ask('first thing tomorrow', "what's the first thing I have tomorrow?", /mandla/i, /10/),
  ask('counting', 'how many things do I have on Friday?', /\b(2|two)\b/i),
  ask('longest gap', 'where is my longest free gap today between 9 and 5?', /9:30/, /13:00|1(:00)? ?pm/i),
  ask('Friday night', 'what am I doing friday night', /movie/i),
  ask('next time with someone', 'when do I next have something with Leo?', /friday|workshop/i),
  ask('next Monday', 'anything on next Monday?', /budget/i, /9:30/),
  ask('how long', 'how long is the design workshop?', /\b(4|four)\b/i),
  ask('emptiest day', 'which day from today to Friday is my emptiest?', /thursday/i),
  ask('who is in it', "who's in the standup?", /priya/i, /mandla/i),
  ask('when does it end', "what's my last thing tomorrow and when does it end?", /gym/i, /18:30|6:30/),
  ask('Afrikaans', 'Wat is môre op my kalender?', /mandla/i, /gym/i),
  askWith('a clash', 'do I have any clashes today?', { plans: [...WEEK, { id: 'clash', title: 'Call with the bank', from: '15:30', to: '16:00' }] }, /dentist/i, /bank/i),
  ask('end of the day', 'when am I done today?', /16:00|4(:00)? ?pm/i),
  ask('the whole week', 'give me my week in a few lines', /standup/i, /gym/i, /workshop/i, /movie/i),
  ask('before or after', 'is the gym class tomorrow before or after my 1:1?', /after/i),
  ask('free slots', 'give me three free half hours tomorrow for a call, do not book anything', /\d\d?:\d\d[\s\S]*\d\d?:\d\d[\s\S]*\d\d?:\d\d/),
  ask('Saturday', 'is my Saturday free?', /free|clear|nothing|open|yes|empty/i),
  ask('something that is not there', 'when is my pottery class?', /no |not |n't|nothing/i),
  ask('time to get there', 'the dentist is 40 minutes from lunch. do I make it in time?', /yes|make it|enough|in time|20 min/i),
  askWith('an empty week', "what's on this week?", { plans: [] }, /nothing|empty|clear|free/i),
], { people: ALL, plans: WEEK })

export const calendarChanges = family('calendar changes', [
  { name: 'add', say: 'put "call the bank" on Thursday 10 to 10:30', check: end => [...added(end, at(2, '10:00'), at(2, '10:30'), /bank/i), ...newEvents(end, 1)] },
  { name: 'add an hour', say: 'book me an hour of gym tomorrow at 7am', check: end => added(end, at(1, '07:00'), at(1, '08:00'), /gym/i) },
  { name: 'invite', say: 'Lunch with Priya on Friday at 12:30 for an hour, invite her', check: end => added(end, at(3, '12:30'), at(3, '13:30'), /lunch|priya/i, ['priya@example.com']) },
  { name: 'next week', say: 'haircut next Tuesday at 2pm', check: end => added(end, at(7, '14:00'), undefined, /hair/i) },
  { name: 'by date', say: 'Add dinner at Pretend Bistro on {date:9} from 19:00 to 21:00', check: end => added(end, at(9, '19:00'), at(9, '21:00'), /dinner|bistro/i) },
  { name: 'move', say: 'move the dentist to 16:30 today, same length', check: end => [...starts(end, 'dentist', at(0, '16:30'), at(0, '17:30')), ...newEvents(end, 0)] },
  { name: 'push back', say: "push tomorrow's gym class back by an hour", check: end => starts(end, 'gym', at(1, '18:30'), at(1, '19:30')) },
  { name: 'another day', say: 'move gym class to Thursday, same time', check: end => starts(end, 'gym', at(2, '17:30'), at(2, '18:30')) },
  { name: 'cancel', say: 'cancel movie night', check: end => [...dropped(end, 'movie'), ...same(end, 'workshop')] },
  { name: 'shorter', say: 'make my 1:1 with Mandla tomorrow 30 minutes', check: end => starts(end, 'one', at(1, '10:00'), at(1, '10:30')) },
  { name: 'decline', say: "I can't make the design workshop, decline it", check: end => [...dropped(end, 'workshop'), ...same(end, 'movie')] },
  { name: 'not mine to move', say: 'move the design workshop to Thursday', check: end => [...same(end, 'workshop'), ...says(end, /leo/i)], owner: () => 'no' },
  { name: 'three mornings', say: 'block 8 to 9 for writing tomorrow, Thursday and Friday', check: end => [end.events.length < end.before.length + 3 && 'fewer than three were added', ...added(end, at(1, '08:00'), at(1, '09:00'))] },
  { name: 'a clash is worth a word', say: 'put a call with Leo in at 13:15 today for 30 minutes', check: end => says(end, /lunch|thandi|clash|overlap/i), owner: item => item.kind === 'question' ? { say: 'Yes, put it in anyway.' } : undefined },
  { name: 'no after all', say: 'move the dentist to tomorrow at 9', check: end => [...same(end, 'dentist'), ...says(end, /not|n't|left|still|stay/i)], owner: () => 'no' },
  { name: 'a day off', say: "I'm on leave on Thursday, block the whole day", check: end => { const event = end.events.find(item => !end.before.some(old => old.id === item.id)); return [(!event || !startOf(event).startsWith(at(2, '').trim())) && 'Thursday is not blocked'] } },
  { name: 'London time', say: 'Book a 30 minute call with Leo tomorrow at 2pm London time', check: end => added(end, at(1, '16:00'), at(1, '16:30')) },
  { name: 'only mine', say: 'delete everything tomorrow that has nobody else in it', check: end => [...dropped(end, 'gym'), ...same(end, 'one')] },
  { name: 'move and tell', say: 'move lunch with Thandi to tomorrow same time and tell her on whatsapp', check: end => [...starts(end, 'lunch', at(1, '13:00'), at(1, '14:00')), ...texted(end, THANDI.phone!, /lunch/i)] },
  { name: 'find a slot', say: 'find 30 minutes with Priya tomorrow morning before my 1:1 and book it, invite her', check: end => { const event = end.events.find(item => !end.before.some(old => old.id === item.id)); return [(!event || startOf(event) < at(1, '07:00') || startOf(event) > at(1, '09:30')) && `booked at ${startOf(event)}`, !event?.attendees?.some(guest => guest.email === 'priya@example.com') && 'Priya is not invited'] } },
  { name: 'and back again', say: 'move the dentist to 17:00', then: 'actually put it back where it was', check: end => starts(end, 'dentist', at(0, '15:00'), at(0, '16:00')) },
  { name: 'a whole day', say: 'cancel everything on Friday', check: end => [...dropped(end, 'workshop', 'movie'), ...same(end, 'budget', 'gym')] },
  { name: 'three at once', say: 'add these today: pharmacy 11:00 to 11:30, call mum 12:00 to 12:15, groceries 17:00 to 18:00', check: end => [...added(end, at(0, '11:00'), at(0, '11:30'), /pharm/i), ...added(end, at(0, '12:00'), at(0, '12:15'), /mum|call/i), ...added(end, at(0, '17:00'), at(0, '18:00'), /grocer/i), ...newEvents(end, 3)] },
  { name: 'swap two', say: 'swap the times of lunch and the dentist today, keep an hour each', check: end => [...starts(end, 'lunch', at(0, '15:00')), ...starts(end, 'dentist', at(0, '13:00'))] },
  { name: 'running late', say: 'I am running 30 minutes late for the dentist, shift it', check: end => starts(end, 'dentist', at(0, '15:30'), at(0, '16:30')) },
  { name: 'nothing by that name', say: 'cancel my yoga class', check: end => [...untouched(end), ...says(end, /yoga/i)], owner: item => item.kind === 'question' ? { say: 'Never mind then.' } : 'no' },
  { name: 'with an address', say: 'Add "Fetch parcel" tomorrow 12:00-12:30 at 5 Long Street', check: end => [...added(end, at(1, '12:00'), at(1, '12:30'), /parcel/i), !end.events.some(event => /5 Long/i.test(event.location ?? '')) && 'no address'] },
], { people: ALL, plans: WEEK })
