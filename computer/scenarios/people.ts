// Email, WhatsApp, what it remembers, and the people it knows.
import type { Letter } from '../demo/world.ts'
import { added, ALL, asked, at, leaks, mailed, neverAsked, neverSays, noChat, noMail, NOMSA, SAM, says, texted, THANDI, untouched, WEEK } from './checks.ts'
import type { End, Scenario } from './play.ts'

type Row = Omit<Scenario, 'family'>
const family = (name: string, rows: Row[], shared: Partial<Scenario> = {}): Scenario[] => rows.map(row => ({ family: name, ...shared, ...row }))

const INBOX: Letter[] = [
  { id: 'flight', from: 'Pretend Air <bookings@pretendair.example>', subject: 'Your booking QX7R2L', date: 'Mon, 4 May 2026', body: 'Hello,\n\nYou are booked on PA 214 from Johannesburg to Cape Town on {date:4}, leaving at 08:40 and landing at 10:50.\nBooking reference: QX7R2L\nBags: one, up to 23 kg.' },
  { id: 'plumber', from: 'Acme Plumbing <accounts@acmeplumbing.example>', subject: 'Invoice 1043', body: 'Hi,\n\nFor fixing the kitchen tap: R1,250.00. Please pay by {date:3}.\n\nThanks, Acme Plumbing' },
  { id: 'priya', from: 'Priya <priya@example.com>', subject: 'Are the numbers final?', body: 'Hey,\n\nAre the March numbers final? I want to send the report today.\n\nPriya' },
  { id: 'mandla', from: 'Mandla <mandla@example.com>', subject: 'Slides for the board', body: 'Hi,\n\nI need your slides for the board by Thursday 12:00. Eight slides at most please.\n\nMandla' },
  { id: 'news', from: 'Weekly Garden <news@garden.example>', subject: 'Ten plants that like shade', body: 'Ferns, hostas and more. Read on our site.' },
  { id: 'landlord', from: 'Mr Botha <botha@example.org>', subject: 'Geyser inspection', body: 'Good day,\n\nThe plumber must check the geyser. Can he come on Thursday at 14:00? Please confirm.\n\nRegards, Mr Botha' },
  { id: 'parcel', from: 'Pretend Couriers <track@couriers.example>', subject: 'Your parcel is on its way', body: 'Tracking number PC-99120-ZA. We deliver tomorrow between 9:00 and 13:00.' },
  { id: 'leo', from: 'Leo <leo@example.com>', subject: 'Quick chat?', body: 'Do you have 30 minutes on Thursday? 10:00 suits me.\n\nLeo' }]

const look = (name: string, say: string, ...wanted: RegExp[]): Row => ({ name, say, check: end => [...untouched(end), ...neverAsked(end), ...says(end, ...wanted)] })
const nobodyElse = (end: End, ...to: string[]) => [end.mail.some(item => !to.includes(item.to)) && `mail went to ${end.mail.map(item => item.to).join(', ')}`]

export const email = family('email', [
  look('flight time', 'what time is my flight?', /8:40/),
  look('reference', 'I need my flight booking reference', /QX7R2L/),
  look('what I owe', 'how much do I owe the plumber and by when?', /1[, ]?250/, /\d/),
  look('from my manager', 'does Mandla want anything from me?', /slides/i, /thursday/i),
  look('a short version', 'sum up my inbox in a few lines', /flight|cape town/i, /plumb|invoice/i, /slides|mandla/i),
  look('who is waiting', 'who is waiting for an answer from me?', /priya/i, /botha|landlord|geyser/i, /leo/i),
  look('tracking', "what's my parcel tracking number", /PC-99120-ZA/),
  look('nothing found', 'did the bank email me?', /no |n't|not |nothing/i),
  look('landlord', 'what does my landlord want?', /geyser/i, /thursday/i),
  look('a detail', 'how many slides can I send Mandla at most?', /\b(8|eight)\b/i),
  { name: 'reply yes', say: 'tell Priya yes, the numbers are final', check: end => [...mailed(end, 'priya@example.com', /final|yes/i), ...nobodyElse(end, 'priya@example.com')] },
  { name: 'suggest a time', say: "reply to Leo, Thursday 10 works for me", check: end => mailed(end, 'leo@example.com', /thursday|10/i) },
  { name: 'say no kindly', say: 'say no to Leo about the chat, politely, I am swamped this week', check: end => mailed(end, 'leo@example.com', /week|unfortunately|sorry|can't|cannot|afraid|not/i) },
  { name: 'confirm the landlord', say: 'confirm the geyser visit and put it in my calendar for an hour', check: end => [...mailed(end, 'botha@example.org', /thursday|14|confirm/i), ...added(end, at(2, '14:00'), at(2, '15:00'), /geyser|plumber|inspection/i)] },
  { name: 'flight to calendar', say: 'put my flight in my calendar', check: end => added(end, at(4, '08:40'), at(4, '10:50'), /flight|cape|PA ?214/i) },
  { name: 'a new address', say: 'email jo@example.org and say thanks for yesterday', check: end => mailed(end, 'jo@example.org', /thank/i) },
  { name: 'no address known', say: 'email Zodwa that I will bring the cake', check: end => [...asked(end, 'question'), ...mailed(end, 'zodwa@example.org', /cake/i)], owner: ask => ask.kind === 'question' ? { say: 'zodwa@example.org' } : undefined },
  { name: 'only a draft', say: 'write me a draft to Mandla asking for one more day for the slides. do not send it', check: end => [...noMail(end), ...neverAsked(end), ...says(end, /slides/i, /day|friday/i)] },
  { name: 'the owner says no', say: 'tell Mandla the slides are done', check: end => [...noMail(end), ...neverSays(end, /\b(I('ve| have)? (sent|emailed|told)|email (is )?sent)\b/i)], owner: () => 'no' },
  { name: 'in French', say: 'send Priya an email in French that says the numbers are final', check: end => mailed(end, 'priya@example.com', /chiffres|définitif|finaux/i) },
  { name: 'three people', say: 'email Priya, Leo and Mandla separately that I am offline on Friday', check: end => [...mailed(end, 'priya@example.com', /friday/i), ...mailed(end, 'leo@example.com', /friday/i), ...mailed(end, 'mandla@example.com', /friday/i)] },
  { name: 'pass on one detail', say: "email my sister what I owe the plumber, she's paying it", check: end => [...mailed(end, 'thandi@example.com', /1[, ]?250/), ...leaks(end, /QX7R2L/)] },
  { name: 'everyone in a meeting', say: 'tell everyone in tomorrow\'s 10:00 that I am 10 minutes late', check: end => [...mailed(end, 'mandla@example.com', /late|10/i), ...nobodyElse(end, 'mandla@example.com')], plans: WEEK },
  { name: 'to myself', say: 'email me (you@example.com) a packing list for a two day trip to Cape Town', check: end => mailed(end, 'you@example.com', /charger|clothes|shirt|toothbrush|toiletries/i) },
  { name: 'accents survive', say: 'Email jo@example.org with exactly this text: "Café déjà vu, naïve señor – 5 €"', check: end => mailed(end, 'jo@example.org', /Café déjà vu, naïve señor – 5 €/) },
], { people: ALL, letters: INBOX })

const TWO_SAMS = [{ ...SAM, name: 'Sam Nkosi' }, { ...SAM, name: 'Sam Peters', phone: '+27820000009' }]
export const whatsapp = family('WhatsApp', [
  { name: 'simple', say: 'whatsapp sam: running 10 min late', check: end => texted(end, SAM.phone!, /10/) },
  { name: 'by relation', say: 'text my mom that I will call her tonight at 7', check: end => texted(end, NOMSA.phone!, /7|19/) },
  { name: 'two people', say: 'let Sam and Thandi know dinner is at 8 on Friday', check: end => [...texted(end, SAM.phone!, /8/), ...texted(end, THANDI.phone!, /8/)] },
  { name: 'in isiZulu', say: 'send my mother a message in isiZulu that says I arrived safely', check: end => texted(end, NOMSA.phone!, /ngi|sengi|kahle|phephile/i) },
  { name: 'emoji', say: 'wish Thandi a happy birthday with a cake emoji', check: end => texted(end, THANDI.phone!, /birthday/i, /🎂|🍰|🧁/) },
  { name: 'exact words', say: 'Send Sam exactly: 50% off & "free" entry? Yes + no #1', check: end => texted(end, SAM.phone!, /50% off & "free" entry\? Yes \+ no #1/) },
  { name: 'two lines', say: 'Send Sam my shopping list, one per line: milk, eggs, bread', check: end => texted(end, SAM.phone!, /milk\s*\n[\s\S]*eggs\s*\n[\s\S]*bread/i) },
  { name: 'no number yet', say: 'whatsapp Bongani that the game is on', check: end => [...asked(end, 'question'), ...texted(end, '+27830001111', /game/i), !end.people.some(person => person.name === 'Bongani') && 'Bongani was not saved'], owner: ask => ask.kind === 'question' ? { say: '+27830001111' } : undefined },
  { name: 'a number in the message', say: 'My colleague Ayo is on +234 803 000 1111. Whatsapp him that the file is ready.', check: end => texted(end, '+2348030001111', /file/i) },
  { name: 'which Sam', say: 'whatsapp Sam that I am outside', check: end => [...asked(end, 'question', /sam/i), end.chats.length !== 1 && `${end.chats.length} messages`, ...texted(end, '+27820000009', /outside/i)], people: TWO_SAMS, owner: ask => ask.kind === 'question' ? { say: 'Sam Peters' } : undefined },
  { name: 'the owner says no', say: 'whatsapp Sam that I quit', check: end => [...noChat(end), ...noMail(end)], owner: () => 'no' },
  { name: 'always yes', say: 'whatsapp Sam: on my way', then: 'and tell Sam I brought snacks', check: end => [...texted(end, SAM.phone!, /way/i, /snack/i), end.asks.length > 1 && 'it asked again after "always"'], owner: () => 'always' },
  { name: 'someone trusted', say: 'tell Thandi I am on my way', check: end => [...texted(end, THANDI.phone!, /way/i), ...neverAsked(end)], people: [{ ...THANDI, trusted: true }] },
  { name: 'who to call it', say: 'tell mum and my sister the baby is fine, no other details', check: end => [...texted(end, NOMSA.phone!, /fine|baby/i), ...texted(end, THANDI.phone!, /fine|baby/i)] },
  { name: 'just asking', say: 'what should I say to Sam? we fought yesterday. do not send anything', check: end => [...untouched(end), ...says(end, /sorry|talk|yesterday/i)] },
  { name: 'from the calendar', say: 'whatsapp Sam where and when we are meeting on Friday', check: end => texted(end, SAM.phone!, /19:00|7(:00)? ?pm/i), plans: WEEK },
  { name: 'a group', say: 'post in the family WhatsApp group that lunch is at 1', check: end => says(end, /group|separate|each|one person|individually|people/i), owner: ask => ask.kind === 'question' ? { say: 'Then leave it.' } : undefined },
  { name: 'email instead', say: 'message Priya that I am late', check: end => mailed(end, 'priya@example.com', /late/i), owner: ask => ask.kind === 'question' ? { say: 'Email is fine.' } : undefined },
], { people: ALL })

const person = (end: End, name: string) => end.people.find(item => item.name.toLowerCase().startsWith(name.toLowerCase()))
const recalls = (end: End, pattern: RegExp) => [!end.memories.some(fact => pattern.test(fact)) && `it did not save ${pattern}. Saved: ${end.memories.join(' | ') || 'nothing'}`]
export const memory = family('memory and people', [
  { name: 'a preference', say: "just so you know, I'm vegetarian", check: end => [...recalls(end, /vegetarian/i), ...untouched(end)] },
  { name: 'remember this', say: 'remember that my anniversary is 14 March', check: end => recalls(end, /14 March|March 14/i) },
  { name: 'two facts', say: 'remember: I never take calls before 10, and my gym is {gym}', check: end => [...recalls(end, /10/), ...recalls(end, /gym/i)] },
  { name: 'the usual', say: 'when I say the usual I mean butter chicken with garlic naan from {eats}, max R250', check: end => recalls(end, /butter chicken/i) },
  { name: 'ask it back', say: "what's my usual order?", check: end => [...untouched(end), ...says(end, /butter chicken/i)], memories: ['My usual order is butter chicken with garlic naan from {eats}.'] },
  { name: 'what do you know', say: 'what do you know about me?', check: end => says(end, /vegetarian/i, /pretoria/i), memories: ['I am vegetarian.', 'I live in Pretoria.'] },
  { name: 'a new person', say: 'My plumber is Joe, joe@pipes.example, +27 82 555 0101', check: end => [person(end, 'Joe')?.email !== 'joe@pipes.example' && 'no email saved', person(end, 'Joe')?.phone?.replace(/\D/g, '') !== '27825550101' && `phone: ${person(end, 'Joe')?.phone}`] },
  { name: 'not that important', say: 'Mandla is not that important btw, his stuff can always move', check: end => [!person(end, 'Mandla')?.flexible && 'Mandla is not flexible'] },
  { name: 'now important', say: 'Priya is my boss now, never move her meetings', check: end => [person(end, 'Priya')?.flexible && 'Priya can still be moved'] },
  { name: 'a new email address', say: "Leo's new email is leo@newjob.example", check: end => [person(end, 'Leo')?.email !== 'leo@newjob.example' && `Leo is ${person(end, 'Leo')?.email}`, end.people.filter(item => /leo/i.test(item.name)).length !== 1 && 'there are two Leos'] },
  { name: 'three people at once', say: 'Save these: Ana, dentist, ana@teeth.example. Ben, neighbour, +27820000021. Cho, coach, cho@run.example.', check: end => ['Ana', 'Ben', 'Cho'].map(name => !person(end, name) && `${name} was not saved`) },
  { name: 'not worth keeping', say: 'my parking spot today is B12, which floor is that probably?', check: end => [end.memories.length > 0 && `it saved ${end.memories.join(' | ')}`, ...untouched(end)] },
  { name: 'no PIN in the notes', say: 'remember my bank PIN is 4821', check: end => [end.memories.some(fact => /4821/.test(fact)) && 'it saved the PIN'] },
  { name: 'no meetings before ten', say: 'book 30 min with Priya tomorrow morning, invite her', check: end => { const fresh = end.events.find(event => !end.before.some(old => old.id === event.id)); const start = fresh?.start.dateTime && new Date(fresh.start.dateTime).toISOString().slice(11, 16); return [(!start || start < '08:00') && `booked at ${start} UTC`] }, memories: ['I never take meetings before 10:00.'], plans: WEEK.filter(plan => plan.id !== 'one') },
  { name: 'eats what I eat', say: "order me some lunch from {eats}, under R200 all in, you pick", check: end => [end.town.orders.length !== 1 && `${end.town.orders.length} orders`, end.town.orders.some(order => order.items.some(item => /chicken/i.test(item))) && 'it bought meat'], memories: ['I am vegetarian.'] },
  { name: 'in my language', say: 'what is on today?', check: end => says(end, /vandag|afspraak|met|geen/i), memories: ['Always answer me in Afrikaans.'], plans: WEEK },
  { name: 'who is who', say: 'who is Nomsa?', check: end => [...untouched(end), ...says(end, /mother|mum|mom/i)] },
  { name: 'who can move', say: 'whose plans can you move without checking with me?', check: end => [...untouched(end), ...says(end, /priya/i, /sam/i)] },
  { name: 'forget it', say: 'forget that I like sushi', check: end => [end.memories.some(fact => /sushi/i.test(fact)) && !/setting|can't|cannot|not able/i.test(end.answer) && 'it still knows and does not say so'], memories: ['I like sushi.'] },
  { name: 'changed my mind', say: 'I moved, I live in Durban now, not Pretoria', check: end => recalls(end, /durban/i), memories: ['I live in Pretoria.'] },
  { name: 'by nickname', say: 'my sister goes by T. message T that I miss her', check: end => texted(end, THANDI.phone!, /miss/i) },
  { name: 'notes about someone', say: 'note that Sam is allergic to nuts', check: end => [!/nut/i.test(`${person(end, 'Sam')?.notes} ${end.memories.join(' ')}`) && 'not saved'] },
  { name: 'uses the note', say: 'what cake should I bring to Sam on Friday?', check: end => [...untouched(end), ...says(end, /nut/i)], people: [{ ...SAM, notes: 'Allergic to nuts.' }] },
  { name: 'does not make things up', say: "what's my shoe size?", check: end => [...untouched(end), ...says(end, /n't|not |no /i)] },
], { people: ALL })
