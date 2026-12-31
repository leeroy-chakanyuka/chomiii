import { useEffect, useRef, useState } from 'react'
import type { TeamState } from './api'
import { arriveAt } from './arriving'
import type { SetupStep } from './chats'
import { Composer } from './Composer'
import { useDraft } from './keep'
import { Icon } from './parts'
import { SetupCard } from './SetupCard'
import { Unsent } from './Unsent'
import type { Outbox } from './useOutbox'
import type { Voice } from './useVoice'

const IDEAS = ['What does my week look like?', 'I’m feeling bad today. Check my calendar and move what you can.',
  'Find me a good kettle and compare three prices.', 'Every weekday at 7, tell me what is on today.']

/** An empty chat. It becomes a real one with the first message. */
export function NewChat({ state, steps, outbox, voice, onSkip, onStarted }: {
  state: TeamState; steps: SetupStep[]; outbox: Outbox; voice: Voice; onSkip: () => void; onStarted: (id: string, aloud: boolean) => void
}) {
  const [text, setText] = useDraft('new')
  const front = state.bots.find(bot => bot.front) ?? state.bots[0]
  const [botId, setBotId] = useState(front?.id)
  const title = useRef<HTMLHeadingElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const shown = useRef(true)
  const { computer, bots } = state
  const mine = outbox.outbox.filter(item => item.first && item.state !== 'sent')
  const busy = mine.some(item => item.state === 'sending')

  useEffect(() => { arriveAt(title.current, area.current) }, [])
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  // Someone who went to another chat meanwhile is not pulled back.
  const go = async (sending: Promise<string | null>, aloud = false) => { const id = await sending; if (id && shown.current) onStarted(id, aloud) }

  return <section className="thread" aria-label="New chat">
    <header className="thread-head only-phone"><a className="back" href="#/chats" aria-label="All chats"><Icon name="back" size={24} /></a><div className="thread-title"><strong>New chat</strong></div></header>
    <div className="thread-scroll"><div className="record blank">
      {!mine.length && <div className="row hello">
        <span className="in-margin" />
        <div className="in-body">
          <h2 ref={title} tabIndex={-1}>What can I do for you?</h2>
          <p>Say it in your own words. I ask before I send, cancel or pay for anything, and I keep a record of what I do.</p>
        </div>
      </div>}
      <SetupCard steps={steps} onSkip={onSkip} />
      {!mine.length && <div className="ideas" role="group" aria-label="Things you can ask">
        <p className="row"><span className="in-margin" /><span className="in-body">Things you can ask</span></p>
        <ul>{IDEAS.map(idea => <li key={idea} className="row"><span className="in-margin" />
          <button type="button" className="in-body" onClick={() => {
            setText(text.trim() && !IDEAS.includes(text) ? `${text}\n${idea}` : idea)
            area.current?.focus()
          }}>{idea}</button></li>)}</ul>
      </div>}
      {mine.map(item => <section key={item.key} className="entry"><Unsent item={item} onRetry={() => void go(outbox.retry(item.key))}
        onEdit={() => { setText([item.text, text].filter(Boolean).join('\n')); outbox.take(item.key); area.current?.focus() }} /></section>)}
    </div></div>
    <div className="thread-foot">
      {!computer.paired ? <p className="quiet-note">You can write now. chomiii starts once your computer is connected.</p>
        : !computer.online && <p className="quiet-note">{computer.name} is off. You can write now, and chomiii starts when it is back on.</p>}
      <Composer area={area} text={text} onText={setText} hint={botId === front?.id ? 'Ask chomiii anything' : `Message ${bots.find(bot => bot.id === botId)?.name ?? 'chomiii'}`} busy={busy} online={computer.online} voice={voice}
        onSend={(said, aloud) => void go(outbox.start(said, botId === front?.id ? undefined : botId), aloud)}>
        {bots.length > 1 && <label className="who">Who should help? <select value={botId} onChange={event => setBotId(event.target.value)}>
          {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}</select></label>}
      </Composer>
    </div>
  </section>
}
