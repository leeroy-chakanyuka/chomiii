import { useState } from 'react'
import { team, type Ask, type Bot } from './api'
import { useAction } from './useAction'

const SAID: Record<Ask['status'], string> = { pending: '', once: 'You said yes', always: 'Allowed from now on', denied: 'You said no', answered: 'Done', closed: 'No longer needed' }

/** Everything that was asked in one go, so it can be settled in one go. */
export function Asks({ asks, bot, onScreen }: { asks: Ask[]; bot?: Bot; onScreen: () => void }) {
  const { busy, notice, run } = useAction()
  const open = asks.filter(ask => ask.status === 'pending')
  const permits = open.filter(ask => ask.kind === 'approval')
  const decide = (ids: string[], decision: string, answer?: string) => void run(() => team.decide(ids, decision, answer))
  if (!asks.length) return null
  return <section className={open.length ? 'asks open' : 'asks'} aria-label={`${bot?.name ?? 'chomiii'} is asking`}>
    {permits.length > 1 && <div className="asks-all">
      <strong>{bot?.name ?? 'chomiii'} needs your yes for {permits.length} things</strong>
      <button type="button" className="primary-button" disabled={busy} onClick={() => decide(permits.map(ask => ask.id), 'once')}>Yes to all {permits.length}</button>
    </div>}
    {asks.map(ask => <AskRow key={ask.id} ask={ask} busy={busy} decide={decide} onScreen={onScreen} />)}
    {notice}
  </section>
}

function AskRow({ ask, busy, decide, onScreen }: { ask: Ask; busy: boolean; decide: (ids: string[], decision: string, answer?: string) => void; onScreen: () => void }) {
  const [answer, setAnswer] = useState('')
  const [open, setOpen] = useState(false)
  const long = ask.detail.length > 500 || ask.detail.split('\n').length > 10
  const say = (decision: string, words?: string) => decide([ask.id], decision, words)
  return <div className="ask" data-kind={ask.kind}>
    <p className="ask-title">{ask.title}</p>
    {ask.detail && <p className={long && !open ? 'ask-detail short' : 'ask-detail'}>{ask.detail}</p>}
    {long && <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
    {ask.status !== 'pending' ? <p className="ask-said" data-status={ask.status}>{ask.kind === 'question' && ask.answer ? `You said: ${ask.answer}` : SAID[ask.status]}</p>
      : ask.kind === 'question' ? <form className="ask-answer" onSubmit={event => { event.preventDefault(); if (answer.trim()) say('answered', answer.trim()) }}>
        {ask.choices.map(choice => <button type="button" key={choice} disabled={busy} onClick={() => say('answered', choice)}>{choice}</button>)}
        <input aria-label="Your answer" placeholder={ask.choices.length ? 'Or type an answer' : 'Type an answer'} value={answer} onChange={event => setAnswer(event.target.value)} />
        <button type="submit" className="yes" disabled={busy || !answer.trim()}>Answer</button>
      </form>
        : ask.kind === 'takeover' ? <div className="ask-buttons">
          <button type="button" className="yes" disabled={busy} onClick={onScreen}>Open the screen</button>
          <button type="button" disabled={busy} onClick={() => say('answered')}>I’m done, carry on</button>
          <button type="button" disabled={busy} onClick={() => say('denied')}>Skip this</button>
        </div>
          : <div className="ask-buttons">
            <button type="button" className="yes" disabled={busy} onClick={() => say('once')}>{ask.kind === 'spend' ? 'Yes, buy it' : 'Yes'}</button>
            <button type="button" disabled={busy} onClick={() => say('denied')}>No</button>
            {ask.canAlways && <button type="button" className="quiet" disabled={busy} onClick={() => say('always')}>Always allow</button>}
          </div>}
  </div>
}
