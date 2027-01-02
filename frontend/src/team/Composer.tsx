import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { team } from './api'
import { Icon } from './parts'
import type { Voice } from './useVoice'

let woken = 0
/** The owner is about to say something: opens the lines to the database and the model meanwhile. */
function warm() {
  if (Date.now() - woken < 45_000) return
  woken = Date.now()
  void team.ask('warm').catch(() => {})
}

/**
 * The one place to type. When chomiii has something to ask, the questions (`asking`) grow out of the top of it,
 * in the same card, so the answer is where the hands already are.
 */
export function Composer({ area, text, onText, hint, busy, online, voice, onSend, asking, children }: {
  area: RefObject<HTMLTextAreaElement>; text: string; onText: (text: string) => void; hint: string; busy: boolean; online: boolean
  voice: Voice; onSend: (text: string, aloud: boolean) => void; asking?: ReactNode; children?: ReactNode
}) {
  const send = (said: string, aloud: boolean) => {
    if (!said.trim()) return
    // Someone who speaks while the last message is still on its way keeps the words.
    if (busy) { if (aloud) onText([text, said].filter(Boolean).join(' ')); return }
    if (!aloud) onText('')
    onSend(said.trim(), aloud)
  }
  const latest = useRef(send)
  latest.current = send
  const { send: heard } = voice
  useEffect(() => {
    const take = (said: string) => latest.current(said, true)
    heard.current = take
    return () => { if (heard.current === take) heard.current = () => {} }
  }, [heard])
  const ready = () => { if (online) warm() }
  return <>
    {voice.problem && <p role="alert" className="error">{voice.problem}</p>}
    <div className="composer-card">
      {asking}
      <form className="team-composer" onSubmit={event => { event.preventDefault(); send(text, false) }}>
        <label className="visually-hidden" htmlFor="team-message">Message</label>
        <textarea ref={area} id="team-message" rows={1} maxLength={8000} value={voice.heard || text} placeholder={hint} readOnly={!!voice.heard}
          enterKeyHint="send" autoCapitalize="sentences" autoComplete="off"
          onPointerDown={ready} onChange={event => { ready(); onText(event.target.value) }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(text, false) }
          }} />
        {voice.supported && <button type="button" className="mic" aria-pressed={voice.saying} aria-label={voice.saying ? 'Stop listening' : 'Speak a message'}
          onClick={() => voice.say(!voice.saying)}><Icon name="mic" /></button>}
        {/* A press on Send leaves the focus in the box, so a phone keeps its keyboard up for the next message. */}
        <button type="submit" className="primary-button" disabled={busy || !text.trim()} onMouseDown={event => event.preventDefault()}>Send</button>
      </form>
    </div>
    {children}
    {voice.awake && <p className="quiet-note">Listening for “hey chomiii”. You can turn this off in <a href="#/settings/account">Settings</a>.</p>}
  </>
}
