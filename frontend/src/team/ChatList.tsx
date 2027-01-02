import { useEffect, useRef, useState } from 'react'
import type { TeamState, Thread } from './api'
import { dayGroups, headline, plain } from './chats'
import { ChatMenu } from './ChatMenu'
import { Ideas } from './Ideas'
import { Icon, Sheet, Tick } from './parts'
import { PHONE, useMedia } from './phone'
import { needs } from './slip'
import { useAction } from './useAction'
import { Wordmark } from './Logo'
import { indexTime, today } from './when'

/** Every chat, newest first. `current` is the one on the screen, or null. */
export function ChatList({ state, threads, more, current, fresh, hidden, onHidden, isUnseen, onOlder, onFiles, onIdea, onRename, onRemove }: {
  state: TeamState; threads: Thread[]; more: boolean; current: string | null; /** An empty new chat is open. */ fresh: boolean
  /** On a wide screen the list is put away, and a narrow strip stands in its place. */ hidden: boolean; onHidden: (hidden: boolean) => void
  isUnseen: (thread: Thread) => boolean; onOlder: () => Promise<void>; onFiles: () => void; /** A thing to ask was picked where there are no chats yet. */ onIdea: (text: string) => void
  onRename: (id: string, title: string) => Promise<void>; onRemove: (id: string) => Promise<void>
}) {
  const { computer } = state
  const list = useRef<HTMLElement>(null)
  const start = useRef<HTMLAnchorElement>(null)
  const { busy, notice, run } = useAction()
  const [menu, setMenu] = useState<string | null>(null)
  // On a phone, what is not a chat waits behind one button at the top: the files, the settings, the state of the computer.
  const [top, setTop] = useState(false)
  const topButton = useRef<HTMLButtonElement>(null)
  const shutTop = () => { setTop(false); setTimeout(() => topButton.current?.focus()) }
  // A row of that sheet leads to another page, and so does the phone's own Back button. The sheet goes with it.
  useEffect(() => {
    if (!top) return
    const left = () => setTop(false)
    addEventListener('hashchange', left)
    return () => removeEventListener('hashchange', left)
  }, [top])
  // The button that put the list away is gone with it. The one that brings it back gets the focus, and the other way round.
  const side = useRef<HTMLElement>(null)
  const was = useRef(hidden)
  useEffect(() => {
    // Only when the focus was in what is gone now: someone who used the keys while typing goes on typing.
    const at = document.activeElement
    if (was.current !== hidden && (!at || at === document.body || side.current?.contains(at))) side.current?.querySelector<HTMLElement>(hidden ? '.rail button' : '.list-hide')?.focus({ preventScroll: true })
    was.current = hidden
  }, [hidden])
  const links = () => [...list.current?.querySelectorAll<HTMLAnchorElement>('a[data-chat]') ?? []]
  const remove = async (id: string) => {
    const all = links(), at = all.findIndex(link => link.dataset.chat === id)
    const next = all[at + 1] ?? all[at - 1] ?? start.current
    await onRemove(id)
    next?.focus()
  }
  const lampSays = computer.paired ? `${computer.name} is ${computer.online ? 'on' : 'off'}` : 'No computer connected'
  const lamp = <a href="#/settings/connections" className="computer-line" data-online={computer.online}><i aria-hidden="true" /><span>{lampSays}</span></a>
  // The chats that wait for you come first, whatever day they are from. The rest follow by day.
  const wants = (thread: Thread) => thread.activity === 'waiting' || state.asks.some(ask => ask.threadId === thread.id)
  const waiting = threads.filter(wants)
  const groups = [...(waiting.length ? [{ name: 'Needs you', threads: waiting }] : []), ...dayGroups(threads.filter(thread => !wants(thread)))]
  // On a phone the three dots of a chat open the sheet its own top bar opens: rename, delete. Closed, the dots have the focus again.
  const chosen = threads.find(thread => thread.id === menu)
  const shut = () => { const id = menu; setMenu(null); setTimeout(() => list.current?.querySelector<HTMLElement>(`a[data-chat="${id}"] ~ .chat-more`)?.focus()) }
  return <><aside ref={side} className="chat-list" aria-label="Your chats" data-hidden={hidden || undefined}>
    {/* Put away, the list leaves a narrow strip: the way back to it, a new chat, how many chats need you, and at the foot the computer, the files and the settings. */}
    <div className="rail">
      <button type="button" className="icon-button" aria-label="Show the list" title="Show the list (Ctrl + .)" aria-keyshortcuts="Control+. Meta+." onClick={() => onHidden(false)}><Icon name="side" /></button>
      <a className="icon-button" href="#/new" aria-label="New chat" title="New chat" aria-current={fresh ? 'page' : undefined}><Icon name="plus" /></a>
      {waiting.length > 0 && <button type="button" className="rail-needs" aria-label={`${headline(waiting.length)} Show the list`} title={headline(waiting.length)} onClick={() => onHidden(false)}><Tick kind="ask" />{waiting.length}</button>}
      <span className="rail-foot">
        <a className="icon-button computer-line" href="#/settings/connections" data-online={computer.online} aria-label={lampSays} title={lampSays}><i aria-hidden="true" /></a>
        {computer.paired && <button type="button" className="icon-button" aria-label="Files" title="Files" onClick={onFiles}><Icon name="folder" /></button>}
        <a className="icon-button" href="#/settings" aria-label="Settings" title="Settings"><Icon name="sliders" /></a>
      </span>
    </div>
    <header><h1 className="wordmark"><Wordmark height={32} /></h1>
      <button type="button" className="icon-button list-hide" aria-label="Hide the list" title="Hide the list (Ctrl + .)" aria-keyshortcuts="Control+. Meta+." onClick={() => onHidden(true)}><Icon name="side" /></button>
      <button ref={topButton} type="button" className="icon-button home-menu" aria-label="Files and settings" aria-haspopup="dialog" aria-expanded={top} onClick={() => setTop(true)}><Icon name="menu" size={24} /></button></header>
    <a ref={start} className="new-chat" href="#/new" aria-current={fresh ? 'page' : undefined}><Icon name="plus" size={16} />New chat</a>
    <div className="chat-scroll">
    {/* On a phone this list is home. It opens with what needs you, in one sentence, over the day and the state of your computer. */}
    <div className="home-top">
      <p className="home-line"><time dateTime={new Date().toISOString().slice(0, 10)}>{today()}</time>{lamp}</p>
      <h2 className="headline">{headline(waiting.length)}</h2>
    </div>
    <nav ref={list} aria-label="Chats">
      {groups.map(group => <section key={group.name} aria-labelledby={`chats-${group.name.replace(/ /g, '-')}`}>
        <h2 id={`chats-${group.name.replace(/ /g, '-')}`} data-said={group.threads === waiting || undefined}>{group.name}</h2>
        <ul className={group.threads === waiting ? 'needs' : undefined}>{group.threads.map(thread => <Row key={thread.id} thread={thread} here={thread.id === current} unseen={isUnseen(thread)}
          needsYou={wants(thread)} need={needs(state.asks.filter(ask => ask.threadId === thread.id))}
          working={thread.activity === 'running' || (thread.activity === 'queued' && computer.online)} sheet={thread.id === menu} onSheet={() => setMenu(thread.id)}
          onRename={title => onRename(thread.id, title)} onRemove={() => remove(thread.id)} />)}</ul>
      </section>)}
      {more && <button type="button" className="text-button older" disabled={busy} onClick={() => void run(async () => {
        const last = links().at(-1)
        await onOlder()
        // The button may be gone now, so go on where the list was.
        setTimeout(() => { const all = links(); (all[all.indexOf(last!) + 1] ?? last)?.focus() })
      })}>{busy ? 'Loading…' : 'Show older chats'}</button>}
      {notice}
      {!threads.length && <p className="index-empty">No chats yet. Each thing you ask for gets its own chat, and they are listed here.</p>}
      {/* On a phone this is the whole page, so a new person finds something to press on it. Beside the list on a wide screen, the new chat shows the same four. */}
      {!threads.length && <div className="home-ideas" role="group" aria-label="Things you can ask"><Ideas onPick={onIdea} /></div>}
    </nav>
    </div>
    {/* On a wide screen there is room to keep these in sight, so there is no menu to open. */}
    <footer>{lamp}<span className="foot-links">{computer.paired && <button type="button" onClick={onFiles}><Icon name="folder" size={16} />Files</button>}<a href="#/settings"><Icon name="sliders" size={16} />Settings</a></span></footer>
  </aside>
  {top && <Sheet label="Files and settings" onClose={shutTop}>
    <div className="sheet-body">
      <ul className="sheet-list home-links">
        {computer.paired && <li><button type="button" onClick={() => { setTop(false); onFiles() }}><Icon name="folder" /><span>Files</span><Icon name="next" size={16} /></button></li>}
        <li><a href="#/settings"><Icon name="sliders" /><span>Settings</span><Icon name="next" size={16} /></a></li>
        <li>{lamp}</li>
      </ul>
      <button type="button" className="outline-button sheet-wide" onClick={shutTop}>Close</button>
    </div>
  </Sheet>}
  {chosen && <ChatMenu key={chosen.id} title={chosen.title} watch={false} files={false} onWatch={shut} onFiles={shut} onRename={title => onRename(chosen.id, title)} onRemove={() => remove(chosen.id)} onClose={shut} />}
  </>
}

type Doing = 'nothing' | 'menu' | 'rename' | 'remove'

function Row({ thread, here, unseen, needsYou, need, working, sheet, onSheet, onRename, onRemove }: {
  thread: Thread; here: boolean; unseen: boolean; needsYou: boolean; /** What it needs, in a few words. */ need: string; working: boolean
  /** On a phone the three dots open a sheet, which the list holds. It is open for this chat. */ sheet: boolean; onSheet: () => void
  onRename: (title: string) => Promise<void>; onRemove: () => Promise<void>
}) {
  const [doing, setDoing] = useState<Doing>('nothing')
  const [title, setTitle] = useState('')
  const { busy, error, run } = useAction()
  const row = useRef<HTMLLIElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const back = useRef(false)
  const close = () => { back.current = true; setDoing('nothing') }
  const phone = useMedia(PHONE)

  useEffect(() => {
    if (doing === 'nothing') {
      if (back.current) button.current?.focus()
      back.current = false
      return
    }
    const target = row.current?.querySelector<HTMLElement>('[data-first]')
    target?.focus()
    if (target instanceof HTMLInputElement) target.select()
    row.current?.querySelector('.chat-menu')?.scrollIntoView?.({ block: 'nearest' })
    const outside = (event: PointerEvent) => { if (!row.current?.contains(event.target as Node)) setDoing('nothing') }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [doing])

  const save = () => void run(async () => {
    const next = title.trim()
    if (next && next !== thread.title) await onRename(next)
    close()
  })
  const problem = error && <p role="alert" className="error">{error}</p>
  const state = needsYou ? 'Needs you' : working ? 'Working' : unseen ? 'New answer' : ''
  // What was last said, on one line. Your own words say that they are yours.
  const last = thread.last ? `${thread.last.author === 'user' ? 'You: ' : ''}${plain(thread.last.text)}` : ''
  return <li ref={row} data-here={here || undefined} data-open={doing !== 'nothing' || undefined} data-state={needsYou ? 'needs' : working ? 'working' : unseen ? 'new' : undefined}
    onKeyDown={event => { if (event.key === 'Escape' && doing !== 'nothing') { event.preventDefault(); close() } }}
    onBlur={event => { if (doing === 'menu' && event.relatedTarget && !row.current?.contains(event.relatedTarget)) setDoing('nothing') }}>
    {doing === 'rename' ? <form className="chat-rename" onSubmit={event => { event.preventDefault(); save() }}>
      <input data-first aria-label="New name for this chat" maxLength={80} enterKeyHint="done" autoComplete="off" value={title} onChange={event => setTitle(event.target.value)} />
      <div className="row"><button type="button" className="text-button" onClick={close}>Cancel</button><button type="submit" className="text-button strong" disabled={busy || !title.trim()}>Save</button></div>
      {problem}
    </form> : <>
      <a href={`#/t/${thread.id}`} data-chat={thread.id} data-unseen={unseen || undefined} aria-current={here ? 'page' : undefined} title={thread.title}>
        <span className="chat-title">{thread.title}</span>
        {state && <span className="visually-hidden">, {state}</span>}
      </a>
      {thread.last && <time className="chat-time" dateTime={thread.last.at}>{indexTime(thread.last.at)}</time>}
      <button ref={button} type="button" className="chat-more" aria-label={`Rename or delete “${thread.title}”`} aria-expanded={doing !== 'nothing' || sheet} aria-haspopup={phone ? 'dialog' : undefined}
        onClick={() => phone ? onSheet() : setDoing(doing === 'nothing' ? 'menu' : 'nothing')}><Icon name="dots" /></button>
      {state && <p className="chat-note" aria-hidden="true"><Tick kind={needsYou ? 'ask' : working ? 'now' : 'next'} />{needsYou ? need : state}</p>}
      {/* On a phone a chat that is not busy shows what was last said in it. One that waits or works says that instead. */}
      {last && !needsYou && !working && <p className="chat-last">{unseen && <Tick kind="next" />}{last}</p>}
    </>}
    {doing === 'menu' && <div className="chat-menu">
      <button type="button" data-first onClick={() => { setTitle(thread.title); setDoing('rename') }}>Rename</button>
      <button type="button" className="danger" onClick={() => setDoing('remove')}>Delete</button>
    </div>}
    {doing === 'remove' && <div className="chat-menu asking" role="group" aria-label={`Delete “${thread.title}”?`}>
      <p>Delete this chat and everything in it?</p>
      <div className="row"><button type="button" data-first className="outline-button" onClick={close}>Keep it</button>
        <button type="button" className="danger-button" disabled={busy} onClick={() => void run(onRemove)}>Delete</button></div>
      {problem}
    </div>}
  </li>
}
