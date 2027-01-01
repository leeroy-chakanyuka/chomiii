import { Fragment, useState } from 'react'
import type { Ask } from './api'
import { Tick, type TickKind } from './parts'
import { columns, moveOf, said, shapeOf, type Part, type Row } from './slip'

export type Decide = (ids: string[], decision: string, answer?: string) => void

const mark = (ask: Ask): TickKind => ask.status === 'denied' || ask.status === 'closed' ? 'no' : 'done'

/** What was said to a question, in the same place the buttons were. */
export function Said({ ask, outcome }: { ask: Ask; /** What came of it, once that is known. */ outcome?: string }) {
  return <p className="said" data-status={ask.status}><Tick kind={mark(ask)} /><span>{said(ask)}</span>{outcome && <span className="said-then">{outcome}</span>}</p>
}

/** A day and time in its pieces. On the old side what changes is struck out, on the new side it is strong. */
export function Pieces({ parts, side }: { parts: Part[]; side: 'was' | 'will' }) {
  return <>{parts.map((part, at) => <Fragment key={at}>{at > 0 && ', '}{!part.changed ? part.text : side === 'was' ? <s>{part.text}</s> : <strong>{part.text}</strong>}</Fragment>)}</>
}

function Rows({ rows }: { rows: Row[] }) {
  // A meeting that moves: "Now" is soft with the old day struck out, "New" is in full ink with the new day strong.
  const move = moveOf(rows)
  return <dl className="slip-rows">{rows.map(row => {
    const side = !move ? undefined : row.label === 'Now' ? 'was' : row.label === 'New' ? 'will' : undefined
    return <div key={row.label} data-was={side === 'was' || undefined} data-will={side === 'will' || undefined}>
      <dt>{row.label}</dt><dd className={row.exact ? 'exact' : undefined}>{move && side ? <Pieces parts={move[side]} side={side} /> : row.value}</dd></div>
  })}</dl>
}

/** What a question is about, laid out like the thing itself: an email as an email, an order as a receipt. */
export function Thing({ ask, shared = false, whole = false }: {
  ask: Ask; /** Other things in this round can be settled together. */ shared?: boolean; /** Every word of it: the place it stands in scrolls. */ whole?: boolean
}) {
  const [all, setAll] = useState(false)
  const shape = shapeOf(ask)
  const words = shape.kind === 'email' || shape.kind === 'message' ? shape.words : ''
  const long = !whole && (words.length > 500 || words.split('\n').length > 10)
  return <>
    {shape.kind !== 'message' && shape.rows.length > 0 && <Rows rows={shape.rows} />}
    {shape.kind === 'order' && shape.upTo && <p className="slip-total"><span>You agree to pay up to</span><strong>{shape.upTo.replace(/^([A-Z]{3}|R)\s?/, '$1\u00a0')}</strong></p>}
    {words && <p className={long && !all ? 'slip-words short' : 'slip-words'}>{words}</p>}
    {long && <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all'}</button>}
    {(shape.kind === 'plain' || shape.kind === 'order') && shape.notes.map(note => <p key={note} className="slip-note">{note}</p>)}
    {shape.kind === 'order' && shared && ask.status === 'pending' && <p className="slip-note">Buying always gets its own yes.</p>}
  </>
}

/** The ways to answer a question that is still open: a yes and a no, the choices it offers, or the screen to take over. */
export function Answer({ ask, busy, decide, onScreen, lead }: {
  ask: Ask; busy: boolean; decide: Decide; onScreen: () => void; /** Its yes is the one filled button in sight. */ lead: boolean
}) {
  const [answer, setAnswer] = useState('')
  const say = (decision: string, text?: string) => decide([ask.id], decision, text)
  const inColumns = columns(ask.choices)
  if (ask.kind === 'question') return <form className="slip-answer" onSubmit={event => { event.preventDefault(); if (answer.trim()) say('answered', answer.trim()) }}>
    {ask.choices.length > 0 && <div className="choices" data-columns={inColumns ? inColumns[0].length : undefined}>
      {ask.choices.map((choice, index) => <button type="button" key={choice} aria-label={choice} disabled={busy} onClick={() => say('answered', choice)}>
        {inColumns ? inColumns[index].map((part, place) => <span key={place}>{part}</span>) : <span>{choice}</span>}</button>)}
    </div>}
    <div className="slip-typed">
      <input aria-label="Your answer" enterKeyHint="send" autoComplete="off" placeholder={ask.choices.length ? 'Or type an answer' : 'Type an answer'} value={answer} onChange={event => setAnswer(event.target.value)} />
      <button type="submit" className="outline-button" disabled={busy || !answer.trim()}>Answer</button>
    </div>
  </form>
  if (ask.kind === 'takeover') return <div className="slip-buttons">
    <button type="button" className="primary-button" disabled={busy} onClick={onScreen}>Open the screen</button>
    <button type="button" className="outline-button" disabled={busy} onClick={() => say('answered')}>I’m done, carry on</button>
    <button type="button" className="text-button" disabled={busy} onClick={() => say('denied')}>Skip this</button>
  </div>
  return <div className="slip-buttons">
    <button type="button" className={lead ? 'primary-button' : 'outline-button yes'} disabled={busy} onClick={() => say('once')}>{ask.kind === 'spend' ? 'Yes, buy it' : 'Yes'}</button>
    <button type="button" className="outline-button" disabled={busy} onClick={() => say('denied')}>No</button>
    {ask.canAlways && <button type="button" className="text-button" disabled={busy} onClick={() => say('always')}>Always allow</button>}
  </div>
}

/** What was asked, as it stands in the record once it is answered: laid out like the thing itself, under the line that says what was said. */
export function Slip({ ask }: { ask: Ask }) {
  const shape = shapeOf(ask)
  return <div className="slip" data-kind={shape.kind} data-ask={ask.kind} data-state="said">
    <p className="slip-title">{shape.title}</p>
    <Thing ask={ask} />
  </div>
}
