import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { MarkdownReply } from '../MarkdownReply'
import { team, type Ask, type JobRun, type TeamMessage, type TeamState, type Thread, type ThreadDetail, type Words } from './api'
import { arriveAt } from './arriving'
import { Asks } from './Asks'
import { ChatMenu } from './ChatMenu'
import { replyHint, time, usesBrowser, type SetupStep } from './chats'
import { Composer } from './Composer'
import { Job } from './Job'
import { useDraft } from './keep'
import { Icon, Tick } from './parts'
import { PHONE, TOUCH, matches, useMedia } from './phone'
import { SetupCard } from './SetupCard'
import { Unsent } from './Unsent'
import { useAction } from './useAction'
import type { Outbox } from './useOutbox'
import { speak, type Voice } from './useVoice'
import { clock, dayLine, sameDay } from './when'

type Item = { at: number; order: number; message?: TeamMessage; run?: JobRun }
/** One thing that was asked and everything that came of it. The record of a chat is a row of these. */
interface Entry { key: string; at: string; request?: TeamMessage; items: Item[] }
const OPEN = ['queued', 'running', 'waiting']

/** One chat. `detail` is missing while it is on its way, and null when the chat does not exist any more. */
export function Conversation({ id, thread, detail, state, words, steps, outbox, voice, aloud, onSkip, onWatch, onFiles, onRename, onRemove }: {
  id: string; thread?: Thread; detail: ThreadDetail | null | undefined; state: TeamState; words: Record<string, Words>; steps: SetupStep[]
  outbox: Outbox; voice: Voice; /** The chat that was last spoken to. */ aloud: MutableRefObject<string | null>
  onSkip: () => void; onWatch: () => void; onFiles: () => void; onRename: (title: string) => Promise<void>; onRemove: () => Promise<void>
}) {
  const bots = useMemo(() => new Map(state.bots.map(bot => [bot.id, bot])), [state.bots])
  const [older, setOlder] = useState<ThreadDetail[]>([])
  const [text, setText] = useDraft(id)
  const { busy, notice, run } = useAction()
  const heading = useRef<HTMLHeadingElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const tall = useRef<number | null>(null)
  const { settle } = outbox
  // On a phone the thumb is at the bottom: "Yes to all" stands there, above the box to type in, and the rest of
  // what can be done with a chat waits in a sheet behind one button.
  const phone = useMedia(PHONE)
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const [menu, setMenu] = useState(false)

  const pages = detail ? [...older, detail] : older
  const mine = outbox.outbox.filter(item => item.chat === id)
  const messages = [...new Map([...pages.flatMap(page => page.messages), ...mine.flatMap(item => item.message ?? [])].map(message => [message.id, message])).values()].sort((a, b) => a.seq - b.seq)
  const runs = [...new Map(pages.flatMap(page => page.runs).map(item => [item.id, item])).values()]
  const items: Item[] = [...messages.map(message => ({ at: time(message.at), order: message.runId ? 2 : 0, message })),
    ...runs.map(item => ({ at: time(item.createdAt), order: 1, run: item }))].sort((a, b) => a.at - b.at || a.order - b.order)
  // Each thing the owner said starts an entry. What was done about it, and the answer, belong to it.
  const entries: Entry[] = []
  for (const item of items) {
    if (item.message?.author === 'user') entries.push({ key: item.message.id, at: item.message.at, request: item.message, items: [] })
    else if (entries.length) entries[entries.length - 1].items.push(item)
    else entries.push({ key: item.message?.id ?? item.run!.id, at: item.message?.at ?? item.run!.createdAt, items: [item] })
  }
  // A first message has no copy from the server until the chat arrives.
  const waiting = mine.filter(item => !item.message && !(item.state === 'sent' && messages.length))
  const asks = detail?.asks ?? []
  const open = asks.filter(ask => ask.status === 'pending')
  const loose = open.filter(ask => !runs.some(item => item.id === ask.runId))
  const title = thread?.title ?? detail?.thread.title ?? mine[0]?.text ?? 'Chat'
  const owner = bots.get((thread ?? detail?.thread)?.botId ?? '')
  const { computer } = state
  const watch = computer.online && (usesBrowser(runs) || open.some(ask => ask.kind === 'takeover'))
  const missing = steps.some(step => step.id !== 'google' && step.state === 'now')
  const live = waiting.length > 0 || runs.some(item => OPEN.includes(item.status))
  // The box on a phone is narrow, and what it says must fit on one line. "Yes to all" is right above it there.
  const kinds = (kind: Ask['kind']) => open.filter(ask => ask.kind === kind).length
  // A typed yes never buys, so the hint never sounds as if it did: "Yes, buy it" is the only way, and its slip says so.
  const short = !phone || kinds('question') || kinds('takeover') || !kinds('approval') ? null : kinds('approval') > 1 ? 'Or type “yes”' : 'Type “yes” or “no”'
  // One question is open: what is typed in the box is its answer, so the box says so.
  const asked = open.filter(ask => ask.kind === 'question')
  const hint = asked.length === 1 && asked[0].choices.length ? 'Or type an answer' : short ?? replyHint(open) ?? `Message ${owner?.name ?? 'chomiii'}`
  // A phone shows one chat at a time, so the way back says how many of the others are waiting.
  const others = state.threads.filter(each => each.id !== id && (each.activity === 'waiting' || state.asks.some(ask => ask.threadId === each.id))).length

  useEffect(() => { arriveAt(heading.current, area.current) }, [])
  useEffect(() => { if (detail) settle(detail) }, [detail, settle, outbox.outbox])

  const say = (said: string, spoken = false) => {
    follow.current = true
    aloud.current = spoken ? id : null
    if (asked.length === 1) void run(() => team.decide([asked[0].id], 'answered', said))
    else void outbox.say(id, said)
  }

  // Someone who spoke gets the answer spoken, and hears when a yes is needed.
  const newest = messages.at(-1)
  const told = useRef({ message: newest?.id, open: open.length })
  useEffect(() => {
    const before = told.current
    told.current = { message: newest?.id, open: open.length }
    if (aloud.current !== id) return
    if (newest && newest.id !== before.message && newest.author === 'bot') speak(newest.text)
    else if (open.length > before.open) speak(open.length === 1 ? open[0].title : `I need your yes for ${open.length} things.`)
  })

  /**
   * Where the record stands while nobody scrolls. Work that is going on is followed at its end.
   * A finished entry that is taller than the window starts at its request, so the answer is read from the top.
   */
  const toEnd = () => {
    const box = scroll.current
    if (!box || !follow.current) return
    const entries = [...box.querySelectorAll<HTMLElement>('[data-entry]')], last = entries.at(-1)
    const end = box.scrollHeight - box.clientHeight
    // The first entry starts where the page starts. A later one starts just under the rule that parts it from the one before.
    const top = !last || live ? end : entries.length === 1 ? 0 : last.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop + 17
    box.scrollTop = Math.min(end, top)
  }
  useLayoutEffect(toEnd, [detail, words, outbox.outbox, missing, live])
  const batch = open[0]?.batchId
  const held = useRef(false)
  useLayoutEffect(() => {
    // Questions that do not fit start at the first one, so nobody says yes to what they have not seen.
    const box = scroll.current, first = box?.querySelector('[data-needs-you]')
    if (batch && box && first && follow.current && !held.current) {
      const above = box.querySelector<HTMLElement>('.slips-top')?.offsetHeight ?? 0
      const from = first.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - above - 16
      if (box.scrollHeight - from > box.clientHeight) {
        box.scrollTop = from
        follow.current = false
        held.current = true
      }
    } else if (batch && box && first && held.current) {
      // One answer settled several, and the next question is out of sight: bring it to the same place.
      const edge = box.getBoundingClientRect(), place = first.getBoundingClientRect()
      if (place.top > edge.bottom - 120 || place.bottom < edge.top) box.scrollTop += place.top - edge.top - 16
    } else if (!batch && held.current) {
      held.current = false
      follow.current = true
      toEnd()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch, open.length])
  useLayoutEffect(() => {
    // Earlier messages appear above. Keep what was being read where it was.
    const box = scroll.current
    if (box && tall.current !== null) box.scrollTop += box.scrollHeight - tall.current
    tall.current = null
  }, [older])
  // The newest of these, for the watcher below that is set up once.
  const place = useRef(toEnd)
  place.current = toEnd
  const going = useRef(live)
  going.current = live
  useEffect(() => {
    const box = scroll.current
    if (!box || typeof ResizeObserver === 'undefined') return
    let before = box.clientHeight
    const sized = new ResizeObserver(() => {
      const less = before - box.clientHeight
      const first = !before
      before = box.clientHeight
      // Under a finger the height changes because the keyboard came up or went away: the last line that could be read
      // stays where it was, as in any chat. Not when the chat has just appeared, not while work is followed at its end,
      // and not while the record is held at the first of the questions: that one stays on top.
      if (matches(TOUCH) && !first && !held.current && !(going.current && follow.current)) box.scrollTop += less
      // Anywhere else the record stands where it stands when the chat is opened, as it always did on a computer.
      else place.current()
    })
    sized.observe(box)
    return () => sized.disconnect()
  }, [])

  const frame = (body: ReactNode) => <section className="thread" aria-label={`Chat: ${title}`}>
    <header className="thread-head">
      <a className="back" href="#/chats" aria-label={others ? `All chats, ${others} more ${others === 1 ? 'needs' : 'need'} you` : 'All chats'}>
        <Icon name="back" size={24} />{others > 0 && <span className="back-needs"><Tick kind="ask" />{others}</span>}</a>
      <div className="thread-title"><h2 ref={heading} tabIndex={-1}>{title}</h2>{owner && !owner.front && <small>with {owner.name}</small>}</div>
      {phone ? <button type="button" className="icon-button thread-more" aria-label="More about this chat" aria-haspopup="dialog" onClick={() => setMenu(true)}><Icon name="dots" /></button>
        : <div className="thread-buttons">
          {watch && <button type="button" className="outline-button" onClick={onWatch}>Watch</button>}
          {computer.paired && <button type="button" className="outline-button" onClick={onFiles}>Files</button>}
        </div>}
    </header>
    {body}
    {menu && phone && <ChatMenu title={title} watch={watch} files={computer.paired} onWatch={onWatch} onFiles={onFiles} onRename={onRename} onRemove={onRemove} onClose={() => setMenu(false)} />}
  </section>

  if (detail === null) return <section className="thread" aria-label="Chat not found"><div className="gone">
    <h2>This chat is gone</h2><p>It was deleted, so there is nothing left to show.</p>
    {text && <p>You had typed: “{text}”</p>}
    <a className="primary-button" href="#/new">Start a new chat</a>
  </div></section>

  /** What a run led to: its answer, also while it is still being written. */
  const answerOf = (job: JobRun, entry: Entry) => {
    const said = entry.items.flatMap(item => item.message?.runId === job.id && item.message.author === 'bot' ? [item.message] : [])
    const now = job.status === 'running' ? words[job.id]?.text : ''
    return <>
      {said.map(message => <Letter key={message.id} message={message} after={entry.request} />)}
      {now && <article className="row letter" aria-busy="true" aria-live="off"><span className="in-margin" /><div className="in-body"><MarkdownReply content={now} /></div></article>}
    </>
  }

  return frame(<>
    <div className="thread-scroll" ref={scroll} onScroll={event => {
      const box = event.currentTarget
      follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 140
    }}>
      <div className="record" role="log" aria-label="Messages">
        {pages[0]?.more && <button type="button" className="text-button older" disabled={busy} onClick={() => void run(async () => {
          follow.current = false
          const page = await team.thread(id, messages[0]?.seq)
          tall.current = scroll.current?.scrollHeight ?? null
          setOlder(current => [page, ...current])
        })}>Show earlier messages</button>}
        {detail === undefined && !waiting.length && <p className="row quiet-line"><span className="in-margin" /><span className="in-body">Opening…</span></p>}
        {entries.map((entry, index) => <section key={entry.key} className="entry" data-entry>
          {(index === 0 || !sameDay(entries[index - 1].at, entry.at)) && <p className="row day"><span className="in-margin" /><span className="in-body">{dayLine(entry.at)}</span></p>}
          {entry.request && <Request message={entry.request} />}
          {entry.items.map(item => item.run ? <Job key={item.run.id} job={item.run} bot={bots.get(item.run.botId)} helper={item.run.origin === 'teammate'} online={computer.online} computer={computer.name}
            asks={asks.filter(ask => ask.runId === item.run!.id)} writing={!!words[item.run.id]?.text} answer={answerOf(item.run, entry)} dock={phone ? dock : null} onWatch={onWatch} />
            // An answer stands with the work it came from. Anything else that was said stands on its own.
            : item.message!.runId && entry.items.some(other => other.run?.id === item.message!.runId) ? null : <Letter key={item.message!.id} message={item.message!} after={entry.request} />)}
        </section>)}
        {loose.length > 0 && <Asks asks={loose} bot={bots.get(loose[0].botId)} dock={phone ? dock : null} onScreen={onWatch} />}
        {waiting.map(item => <section key={item.key} className="entry" data-entry><Unsent item={item} onRetry={() => void outbox.retry(item.key)}
          onEdit={() => { setText([item.text, text].filter(Boolean).join('\n')); outbox.take(item.key); area.current?.focus() }} /></section>)}
        {missing && <SetupCard steps={steps} onSkip={onSkip} />}
      </div>
    </div>
    <div className="thread-foot">
      {notice}
      {computer.paired && !computer.online && <p className="quiet-note">{computer.name} is off. Your message waits here until it is back on.</p>}
      <div className="thread-dock" ref={setDock} />
      <Composer area={area} text={text} onText={setText} hint={hint} busy={mine.some(item => item.state === 'sending')}
        online={computer.online} voice={voice} onSend={say} />
    </div>
  </>)
}

/**
 * What the owner said: the one thing in the record that stands in a bubble, on the right, so it is told apart from
 * what chomiii says at a glance. Its time stands in the bubble. On a phone a message of many lines shows its first few
 * until it is asked for whole, so it never fills the screen before anything it led to.
 */
function Request({ message }: { message: TeamMessage }) {
  const [whole, setWhole] = useState(false)
  const many = message.text.length > 240 || message.text.split('\n').length > 6
  return <article className="row request" data-cut={many && !whole || undefined}>
    <span className="in-margin" />
    <div className="in-body">
      <div className="bubble">
        <h3><span className="visually-hidden">You: </span>{message.text}</h3>
        {many && <button type="button" className="text-button request-whole" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? 'Show less' : 'Show all of it'}</button>}
        <time dateTime={message.at}>{clock(message.at)}</time>
      </div>
    </div>
  </article>
}

/** Something that was said back: set as a short letter, with no box around it. */
function Letter({ message, after }: { message: TeamMessage; /** What it answers. An answer in the same minute does not say the time again where the time has a line of its own. */ after?: TeamMessage }) {
  if (message.author === 'system') return <p className="row quiet-line"><span className="in-margin" /><span className="in-body">{message.text}</span></p>
  if (message.author === 'user') return <Request message={message} />
  return <article className="row letter">
    <time className="in-margin" dateTime={message.at} data-said={after && clock(after.at) === clock(message.at) || undefined}>{clock(message.at)}</time>
    <div className="in-body"><span className="visually-hidden">chomiii: </span><MarkdownReply content={message.text} /></div>
  </article>
}
