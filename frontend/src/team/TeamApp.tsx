import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { team, type Me } from './api'
import { ChatList } from './ChatList'
import { setupSteps } from './chats'
import { Conversation } from './Conversation'
import { Files } from './Files'
import { Gate } from './Gate'
import { keep, recall } from './keep'
import { NewChat } from './NewChat'
import { PHONE, matches, watchKeyboard } from './phone'
import { Screen } from './Screen'
import { Settings } from './Settings'
import { useOutbox } from './useOutbox'
import { useSeen } from './useSeen'
import { useTeam } from './useTeam'
import { useVoice } from './useVoice'
import { watchWay } from './way'
import './team.css'
import { Wordmark } from './Logo'

/** A panel that belongs to the page it was opened on (`at`). Going anywhere else closes it. */
type Side = ({ kind: 'screen'; threadId: string } | { kind: 'files' }) & { at: string }

/** The browser tab for signing in to things from Settings. It belongs to no chat, so it never gets in the way of one. */
const SETTINGS_TAB = '00000000-0000-4000-8000-000000000001'

/** `#/new` is an empty chat, `#/t/<id>` a chat, `#/chats` the list on a phone, `#/settings` the settings and `#/settings/<section>` one of them, `#/pair/<code>` a computer waiting to connect. */
function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const change = () => setRoute(read())
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return route
}

export default function TeamApp() {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState('')
  const [tries, setTries] = useState(0)
  const account = useRef<Promise<Me> | null>(null)
  useEffect(() => {
    // The first request sets the session cookie. Concurrent requests can create different teams.
    account.current ??= team.me().finally(() => { account.current = null })
    let active = true
    let timer: ReturnType<typeof setTimeout>
    account.current.then(found => {
      if (!active) return
      setMe(found)
      setError('')
    }, (failed: Error) => {
      if (!active) return
      setError(failed.message)
      timer = setTimeout(() => setTries(count => count + 1), 4_000)
    })
    return () => { active = false; clearTimeout(timer) }
  }, [tries])
  if (!me) return <main className="gate"><h1 className="wordmark"><Wordmark /></h1><p role="status">{error || 'Opening…'}</p></main>
  if (me.required && !me.email) return <Gate me={me} onIn={() => setTries(count => count + 1)} />
  return <Team me={me} onSignedOut={() => { setMe(null); setTries(count => count + 1) }} />
}

function Team({ me, onSignedOut }: { me: Me; onSignedOut: () => void }) {
  const route = useRoute()
  const [opened, setOpened] = useState<Side | null>(null)
  const [skipped, setSkipped] = useState(() => recall('google.skipped', false))
  /** A thing to ask was picked on the empty list: the new chat opens again with those words in its box. */
  const [picked, setPicked] = useState(0)
  /** On a wide screen the list at the side can be put away. This browser remembers that. */
  const [listHidden, setListHidden] = useState(() => recall('list.hidden', false))
  const hideList = useCallback((hidden: boolean) => { keep('list.hidden', hidden || undefined); setListHidden(hidden) }, [])
  // Ctrl and the full stop (Cmd on a Mac) put the list away and bring it back. No browser uses that key, and it types nothing.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      // Not on a phone, not under an open sheet or a row's open menu, and not on a page that has no list, such as the settings.
      if (event.key !== '.' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || matches(PHONE)) return
      if (document.querySelector('dialog[open], .chat-list li[data-open]') || !document.querySelector('.chat-list')) return
      event.preventDefault()
      hideList(!recall('list.hidden', false))
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [hideList])
  /** The chat to come back to from the settings: a chat, a new one (null), or nothing picked yet. */
  const [last, setLast] = useState<string | null | undefined>(undefined)
  const place = route[0] ?? '', at = route.join('/')
  /** Where the settings were opened from, to go back to. */
  const from = useRef('')
  const chat = place === 't' ? route[1] : place === 'new' ? null : last
  const { state, threads, more, detail, words, error, signedOut, refresh, loadOlder, rename, remove } = useTeam(chat ?? null)
  const outbox = useOutbox()
  const voice = useVoice()
  const aloud = useRef<string | null>(null)
  const waiting = state?.asks.length ?? 0

  useEffect(() => { if (signedOut) onSignedOut() }, [signedOut, onSignedOut])
  useEffect(() => {
    if (place === 't') setLast(route[1])
    else if (place === 'new') setLast(null)
    // On a wide screen something is always open. A phone shows the list first, unless it would be empty.
    else if (last === undefined && state) setLast(threads[0]?.id ?? null)
  }, [place, route, last, state, threads])
  useEffect(() => { if (place !== 'settings' && place !== 'pair') from.current = at }, [place, at])
  // Back at the list, the chat that was open is where the focus is. Not when the page opens on the list: nothing was open then.
  const was = useRef(place)
  useEffect(() => { if (place === 'chats' && was.current !== 'chats') document.querySelector<HTMLElement>('.chat-list [aria-current]')?.focus(); was.current = place }, [place])
  useNudge(waiting)
  useEffect(watchKeyboard, [])
  useEffect(watchWay, [])

  const reads = place === 't' || !matches(PHONE)
  const thread = useMemo(() => threads.find(item => item.id === chat), [threads, chat])
  const isUnseen = useSeen(state && threads, reads ? thread : undefined)
  const steps = useMemo(() => state ? setupSteps(state.computer, skipped) : [], [state, skipped])
  const started = useCallback((id: string, spoken: boolean) => { aloud.current = spoken ? id : null; location.hash = `#/t/${id}` }, [])

  if (!state) return <main className="gate"><h1 className="wordmark"><Wordmark /></h1><p role="status">{error || 'Opening…'}</p></main>
  // The settings are a page of their own: all of them, or one section.
  const section = place === 'settings' ? route[1] ?? '' : place === 'pair' ? 'connections' : null
  const side = opened?.at === at ? opened : null
  const close = () => setOpened(null)
  /** Opens a panel beside the chat in the middle. */
  const open = (next: { kind: 'screen'; threadId: string } | { kind: 'files' }) => setOpened({ ...next, at })
  const skip = () => { keep('google.skipped', true); setSkipped(true) }
  const ask = (text: string) => { keep('draft.new', text); setPicked(count => count + 1); location.hash = '#/new' }
  const fresh = chat === null
  // A phone shows the list or a chat. A panel is a sheet over whichever of the two it was opened from.
  const view = place === 't' || place === 'new' || (fresh && place !== 'chats') ? 'chat' : 'list'
  const removed = async (id: string) => {
    await remove(id)
    // On a phone the list is where a deleted chat was, so that is where to go back to.
    if (id === chat) location.hash = view === 'list' || matches(PHONE) ? '#/chats' : '#/new'
    if (id === last) setLast(null)
  }

  const offline = error && <p role="alert" className="offline-bar">{error}</p>
  if (section !== null) return <Settings section={section} open={place === 'pair' ? 'computer' : route[2]} code={place === 'pair' ? route[1] : undefined} state={state} steps={steps} me={me} voice={voice} refresh={refresh}
    home={`#/${from.current}`} notice={offline}
    onWhatsApp={async () => { await team.ask('open', { threadId: SETTINGS_TAB, url: 'https://web.whatsapp.com' }); setOpened({ kind: 'screen', threadId: SETTINGS_TAB, at }) }}>
    {side?.kind === 'screen' && <Screen key={side.threadId} threadId={side.threadId} onClose={close} />}
  </Settings>
  return <main className="team" data-view={view} data-list={listHidden ? 'hidden' : undefined}>
    <ChatList state={state} threads={threads} more={more} current={chat ?? null} fresh={fresh} hidden={listHidden} onHidden={hideList} isUnseen={isUnseen} onOlder={loadOlder} onFiles={() => open({ kind: 'files' })} onIdea={ask} onRename={rename} onRemove={removed} />
    <div className="team-main">
      {offline}
      {fresh ? <NewChat key={picked} state={state} steps={steps} outbox={outbox} voice={voice} onSkip={skip} onStarted={started} />
        : chat && <Conversation key={chat} id={chat} thread={thread} detail={detail} state={state} words={words} steps={steps} outbox={outbox} voice={voice} aloud={aloud} onSkip={skip}
          onWatch={() => open({ kind: 'screen', threadId: chat })} onFiles={() => open({ kind: 'files' })} onRename={title => rename(chat, title)} onRemove={() => removed(chat)} />}
    </div>
    {side?.kind === 'screen' ? <Screen key={side.threadId} threadId={side.threadId} onClose={close} />
      : side?.kind === 'files' && <Files computer={state.computer} onClose={close} />}
  </main>
}

/** The tab title counts what is waiting, and a notification says so when the page is hidden. */
function useNudge(waiting: number) {
  const [before, setBefore] = useState(0)
  useEffect(() => {
    document.title = waiting ? `(${waiting}) chomiii` : 'chomiii'
    if (waiting > before && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try { new Notification('chomiii needs you', { body: waiting === 1 ? 'One thing is waiting for you.' : `${waiting} things are waiting for you.`, tag: 'chomiii' }) } catch { /* Some phones only allow this from a service worker. */ }
    }
    if (waiting !== before) setBefore(waiting)
  }, [waiting, before])
}
