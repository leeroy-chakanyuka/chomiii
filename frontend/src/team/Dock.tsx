import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { team, type Ask, type Bot } from './api'
import { Answer, Pieces, Thing, type Decide } from './Asks'
import { Icon, Tick } from './parts'
import { TOUCH, matches, tick } from './phone'
import { gist, moveOf, said, shapeOf, signOf } from './slip'
import { useAction } from './useAction'

/** On a short window the open question gives way down to this: its name, a few lines of the thing itself, and its buttons. */
const FLOOR = 264

/** How long a question that was just answered stays, with what was said, before its row leaves. */
const BEAT = 900
/** After the rows change a press rests this long: what is under the finger is new, and a second press must not land on it. */
const REST = 700
/** "Yes, buy it" can be pressed this long after its question opened, and not before: it often opens where "Yes to all" just was. */
const BUY_REST = 1200

/** Questions that were open a moment ago stay for one beat with what was said, so a yes is seen to land. */
function useLeaving(asks: Ask[]): string[] {
  const [leaving, setLeaving] = useState<{ id: string; until: number }[]>([])
  const before = useRef<string[]>([])
  // Before the page is drawn again, so an answered row is never gone for a moment and then back.
  useLayoutEffect(() => {
    const gone = before.current.filter(id => { const now = asks.find(ask => ask.id === id); return now && now.status !== 'pending' && now.status !== 'closed' })
    before.current = asks.filter(ask => ask.status === 'pending').map(ask => ask.id)
    if (gone.length) setLeaving(current => [...current.filter(each => !gone.includes(each.id)), ...gone.map(id => ({ id, until: Date.now() + BEAT }))])
  }, [asks])
  // Its own clock: the chat hears of every step, and none of that may hold an answered row back.
  useEffect(() => {
    if (!leaving.length) return
    const first = Math.min(...leaving.map(each => each.until))
    const timer = setTimeout(() => setLeaving(current => current.filter(each => each.until > Date.now())), Math.max(0, first - Date.now()) + 10)
    return () => clearTimeout(timer)
  }, [leaving])
  return leaving.map(each => each.id)
}

/** The first line: how many things wait, or what the one thing is. */
function heading(open: Ask[], name: string): string {
  const permits = open.filter(ask => ask.kind === 'approval').length
  if (open.length > 1) return permits > 1 ? `${permits} things need your yes` : `${open.length} things need you`
  switch (open[0]?.kind) {
    case 'question': return `${name} has a question`
    case 'takeover': return `${name} needs you for this part`
    case 'spend': return `${name} needs your yes to buy`
    default: return `${name} needs your yes`
  }
}

/**
 * Everything chomiii is asking in this chat, in the place where the hands already are: it grows out of the top of the
 * box to type in. Every question stays in sight by its name. One is open, laid out like the thing itself, with its yes
 * and no under it. Pressing another opens that one in its place. One button settles every plain yes in one go, and
 * buying is never part of that.
 */
export function Dock({ asks, bot, onScreen, after }: { asks: Ask[]; bot?: Bot; onScreen: () => void; /** Where typing goes on once nothing is asked any more. */ after?: RefObject<HTMLElement> }) {
  const { busy, notice, run } = useAction()
  const leaving = useLeaving(asks)
  /** The question the owner opened. Without one, the first that still waits is open. */
  const [picked, setPicked] = useState<string | null>(null)
  const open = asks.filter(ask => ask.status === 'pending')
  // In the order they were asked, with the ones just answered still in their places.
  const shown = asks.filter(ask => ask.status === 'pending' || leaving.includes(ask.id))
  const permits = open.filter(ask => ask.kind === 'approval')
  // Buying does not open by itself while a plain yes still waits, or while the others are still being ticked off:
  // its yes would land where "Yes to all" was a moment ago.
  const unfolded = open.find(ask => ask.id === picked) ?? open.find(ask => ask.kind !== 'spend') ?? (leaving.length ? undefined : open[0])
  const laid = `${unfolded?.id ?? ''} ${shown.map(ask => `${ask.id}:${ask.status}`).join()}`
  // When another question opens, what is under the finger is new. A press in the next moment is not taken.
  const facing = useRef<string | null>(null)
  const until = useRef(0)
  if (facing.current !== (unfolded?.id ?? '')) { facing.current = unfolded?.id ?? ''; until.current = Date.now() + REST }
  const box = useRef<HTMLElement>(null)
  // The same when the buttons of the open question moved on the screen, as they do when a row under them leaves.
  // A row that leaves above them moves nothing, so the next yes can follow as soon as it is meant.
  const spot = useRef<number | null>(null)
  const where = useRef(() => box.current?.querySelector('.dock-answer')?.getBoundingClientRect().top ?? null)
  useLayoutEffect(() => {
    const now = where.current()
    if (now !== null && spot.current !== null && Math.abs(now - spot.current) > 1) until.current = Date.now() + REST
    spot.current = now
  })
  // The owner moving them, by scrolling the rows or turning the phone, is not the page moving them under a finger.
  useEffect(() => {
    const moved = () => { spot.current = where.current() }
    window.addEventListener('resize', moved)
    return () => window.removeEventListener('resize', moved)
  }, [])
  /** An answer was given from in here, by a key or a screen reader as well as by a finger. */
  const here = useRef(false)
  const calm = () => Date.now() >= until.current
  const decide: Decide = (ids, decision, answer) => {
    if (!calm()) return
    here.current = true
    tick()
    void run(() => team.decide(ids, decision, answer))
  }
  // The button that was pressed is gone with its question. The focus goes to the question that is open now, so it is
  // read out and the next Tab is its Yes. When nothing is asked any more, a keyboard is back in the box to type in.
  useEffect(() => {
    if (!here.current || (document.activeElement && document.activeElement !== document.body)) return
    const next = box.current?.querySelector<HTMLElement>('[data-fold="open"]')
    if (next) { here.current = false; next.focus({ preventScroll: true }) }
    else if (!shown.length) { here.current = false; if (!matches(TOUCH)) after?.current?.focus({ preventScroll: true }) }
  }, [laid, shown.length, after])
  if (!shown.length) return null
  const name = bot?.name ?? 'chomiii'
  // Each row starts with what kind of thing it is. When none of them is a kind with a picture, no room is kept for one.
  const signs = shown.some(ask => signOf(ask))
  return <section ref={box} className="dock" data-signs={signs || undefined} aria-label={`${name} is asking`}>
    <p className="dock-head" aria-live="polite" data-settled={!open.length || undefined}><Tick kind={open.length ? 'ask' : 'done'} /><span>{open.length ? heading(open, name) : 'All settled'}</span></p>
    <div className="dock-rows" onScroll={() => { spot.current = where.current() }}>
      {shown.map(ask => ask.status !== 'pending' ? <Settled key={ask.id} ask={ask} sign={signs && <Sign ask={ask} />} />
        : ask === unfolded ? <Unfolded key={ask.id} ask={ask} name={name} busy={busy} decide={decide} onScreen={onScreen} shared={permits.length > 1} sign={signs && <Sign ask={ask} />} />
          // Buying is not opened by a press that was on its way to something else, such as a second tap on "Yes to all".
          : <Folded key={ask.id} ask={ask} sign={signs && <Sign ask={ask} />} onOpen={() => { if (ask.kind !== 'spend' || calm()) setPicked(ask.id) }} />)}
    </div>
    {permits.length > 1 && <div className="dock-all">
      <button type="button" className="primary-button" disabled={busy} onClick={() => decide(permits.map(ask => ask.id), 'once')}>Yes to all {permits.length}</button>
    </div>}
    {notice}
  </section>
}

/** What kind of thing a question is about, at the start of its row: a meeting, an email, a message, something to buy. The row's words say the same. */
function Sign({ ask }: { ask: Ask }) {
  const sign = signOf(ask)
  return <span className="dock-sign" aria-hidden="true">{sign && <Icon name={sign} size={18} />}</span>
}

/** A question that was answered a moment ago: its name and what was said, in the place it had, for one beat. */
function Settled({ ask, sign }: { ask: Ask; sign: ReactNode }) {
  const no = ask.status === 'denied'
  return <div className="dock-row" data-fold="said">
    <p className="dock-line">{sign}<span className="dock-title">{shapeOf(ask).title}</span><span className="dock-said" data-no={no || undefined}><Tick kind={no ? 'no' : 'done'} />{said(ask)}</span></p>
  </div>
}

/**
 * A question that waits its turn: its name and one line of what it is. A meeting that moves says the move there:
 * the old day struck out, an arrow, the new time. Pressing the row opens it in the place of the one that was open.
 */
function Folded({ ask, sign, onOpen }: { ask: Ask; sign: ReactNode; onOpen: () => void }) {
  const shape = shapeOf(ask)
  const move = shape.kind === 'plain' ? moveOf(shape.rows) : null
  const old = move?.was.filter(part => part.changed).map(part => part.text).join(', ')
  const line = gist(ask)
  return <div className="dock-row" data-fold="closed">
    <button type="button" className="dock-unfold" aria-expanded={false} onClick={onOpen}>
      {sign}<span className="dock-title">{shape.title}</span>
      {move ? <span className="dock-gist">{old && <><s>{old}</s><span className="visually-hidden"> becomes </span><span aria-hidden="true"> → </span></>}<Pieces parts={move.will} side="will" /></span>
        : line && <span className="dock-gist">{line}</span>}
      <span className="dock-turn"><Icon name="down" size={16} /></span>
    </button>
  </div>
}

/**
 * The question that is open: the thing itself, and the ways to answer right under it. When the window is too short
 * for all of it, its words scroll and its buttons stay where they are.
 */
function Unfolded({ ask, name, busy, decide, onScreen, shared, sign }: {
  ask: Ask; name: string; busy: boolean; decide: Decide; onScreen: () => void; /** "Yes to all" is in sight, and it is the one filled button. */ shared: boolean; sign: ReactNode
}) {
  const shape = shapeOf(ask)
  // Spending money is the one yes that is never given in a hurry: its buttons are there from the start and wake a moment later.
  const [awake, setAwake] = useState(ask.kind !== 'spend')
  useEffect(() => {
    if (awake) return
    const timer = setTimeout(() => setAwake(true), BUY_REST)
    return () => clearTimeout(timer)
  }, [awake])
  const row = useRef<HTMLDivElement>(null)
  const fit = useRef(() => {
    const box = row.current
    if (!box) return
    // It gives way down to the floor, or not at all when all of it is shorter than that.
    box.style.minHeight = '0px'
    box.style.minHeight = `${Math.min(box.scrollHeight + box.offsetHeight - box.clientHeight, FLOOR)}px`
    // More of it waits under the buttons: a hairline above them says so.
    box.toggleAttribute('data-more', box.scrollHeight - box.clientHeight - box.scrollTop > 1)
  })
  useLayoutEffect(() => fit.current())
  useEffect(() => {
    const again = fit.current
    window.addEventListener('resize', again)
    return () => window.removeEventListener('resize', again)
  }, [])
  return <div ref={row} className="dock-row" data-fold="open" data-kind={shape.kind} data-ask={ask.kind} role="group" aria-label={`${name} is asking: ${shape.title}`} tabIndex={-1} onScroll={fit.current}>
    <p className="slip-title">{sign}<span>{shape.title}</span></p>
    <Thing ask={ask} shared={shared} whole />
    <div className="dock-answer"><Answer ask={ask} busy={busy || !awake} decide={decide} onScreen={onScreen} lead={!shared || ask.kind === 'takeover'} /></div>
  </div>
}
