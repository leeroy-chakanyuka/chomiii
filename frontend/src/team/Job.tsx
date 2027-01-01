import { useRef, useState, type ReactNode } from 'react'
import { team, type Ask, type Bot, type JobRun, type Step } from './api'
import { Slip, SlipRow, SlipsHead, type Decide } from './Asks'
import { Icon, Tick, type TickKind } from './parts'
import { Figure, Viewer } from './Shots'
import { said } from './slip'
import { useAction } from './useAction'
import { useShots } from './useShots'
import { clock, quoted } from './when'

const BUSY = ['queued', 'running', 'waiting']
const NOW: Record<string, string> = { Sent: 'Sending', Asked: 'Asking', Remembered: 'Remembering', Updated: 'Updating', Added: 'Adding', Checked: 'Checking', Ticked: 'Ticking', Set: 'Setting', Read: 'Reading',
  Saved: 'Saving', Opened: 'Opening', Scrolled: 'Scrolling', Went: 'Going', Clicked: 'Clicking', Typed: 'Typing', Chose: 'Choosing', Paid: 'Paying', Looked: 'Looking', Wrote: 'Writing', Moved: 'Moving',
  Cancelled: 'Cancelling', Searched: 'Searching', Emailed: 'Emailing', Messaged: 'Messaging', Ran: 'Running', Used: 'Using', Showed: 'Showing' }
/** A step says what was done. Until it is done, say it as something still going on. */
const ongoing = (label: string) => quoted(label).replace(/^\w+/, word => NOW[word] ?? word)
/** The same, as the line that is being worked on. A label that was cut short already ends in dots. */
const atWork = (label: string) => `${ongoing(label).replace(/[.…\s]+$/, '')}…`
/** How many lines of a job at work are shown before the older ones fold away. */
const RECENT = 8
/** The step with which a teammate picks a page for you to see. */
const PICKED = 'show_page'
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** One line of the record: a step, a question, or a step that was asked about first. */
interface Line { key: string; step?: Step; ask?: Ask }

/**
 * Every question was asked about one step. The server numbers both by the turn they came in ("turn-3", steps 300 and up),
 * so they can be put together, and the record can say "you said yes" on the very line that was done.
 * When the numbers do not fit, nothing is guessed: those questions follow the steps.
 */
function record(job: JobRun, asks: Ask[]): Line[] {
  const asked = new Map<number, Ask>()
  for (const id of new Set(asks.map(ask => ask.batchId))) {
    const turn = /^turn-(\d+)$/.exec(id)?.[1]
    const batch = asks.filter(ask => ask.batchId === id)
    const steps = turn ? job.steps.filter(step => Math.floor(step.seq / 100) === Number(turn)) : []
    if (steps.length === batch.length) batch.forEach((ask, index) => asked.set(steps[index].seq, ask))
  }
  const placed = new Set(asked.values())
  return [
    ...job.steps.flatMap((step): Line[] => asked.has(step.seq) ? [{ key: `s${step.seq}`, step, ask: asked.get(step.seq) }]
      // A step that waits for a yes has not happened. Its question stands for it.
      : step.state === 'waiting' ? [] : [{ key: `s${step.seq}`, step }]),
    ...asks.filter(ask => !placed.has(ask)).map(ask => ({ key: `a${ask.id}`, ask })),
  ]
}

function sum(job: JobRun, asks: Ask[]): string {
  const done = job.steps.filter(step => step.state === 'done').length
  const yes = asks.filter(ask => ask.status === 'once' || ask.status === 'always').length
  const no = asks.filter(ask => ask.status === 'denied').length
  return [plural(done, 'step'), yes && `${yes} with your yes`, no && `${no} you said no to`].filter(Boolean).join(', ')
}

/**
 * What was done for one request, line by line. While it works the newest lines show and the last one moves.
 * Once done it folds to one line, the answer follows, and the picked pages follow the answer.
 */
export function Job({ job, bot, helper, online, computer, asks, writing, answer, onWatch }: {
  job: JobRun; bot?: Bot; helper: boolean; online: boolean; /** The name of the computer the pictures are on. */ computer: string | null; asks: Ask[]
  /** The answer is being written right now. */ writing: boolean; /** The answer, once there is one. */ answer?: ReactNode; onWatch: () => void
}) {
  const active = BUSY.includes(job.status)
  const done = job.status === 'done'
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<number | null>(null)
  const stopping = useAction()
  const asking = useAction()
  const { box, expected, listed, pictures, all } = useShots(job, online)
  const name = bot?.name ?? 'chomiii'
  const decide: Decide = (ids, decision, text) => void asking.run(() => team.decide(ids, decision, text))

  const lines = record(job, asks)
  // Lines that were here when the chat was opened stay still. One that arrives later shows that it did.
  const old = useRef<Set<string> | null>(null)
  old.current ??= new Set(lines.map(line => line.key))
  const fresh = (key: string) => !old.current!.has(key)

  // What is being done right now is one line at the end, not a line among the others.
  const going = job.steps.filter(step => step.state === 'running')
  const settled = lines.filter(line => line.ask?.status === 'pending' || line.step?.state !== 'running')
  const waiting = settled.filter(line => line.ask?.status === 'pending')
  const hidden = done ? settled.length : Math.max(0, settled.filter(line => line.ask?.status !== 'pending').length - RECENT)
  let skip = open ? 0 : hidden
  const shown = settled.filter(line => line.ask?.status === 'pending' || skip-- <= 0)
  const permits = (batch: string) => waiting.flatMap(line => line.ask!.batchId === batch && line.ask!.kind === 'approval' ? [line.ask!] : [])
  const heads = new Set(waiting.flatMap(line => permits(line.ask!.batchId).length > 1 ? [waiting.find(other => other.ask!.batchId === line.ask!.batchId)!.key] : []))

  // A time is said once. The slips that were asked in the same minute stand under it.
  const timed = (ask: Ask) => { const before = waiting[waiting.findIndex(line => line.ask === ask) - 1]?.ask; return !before || clock(before.createdAt) !== clock(ask.createdAt) }

  // The pages that were picked, in the order they were shown. Nothing picked: the newest page is the one worth seeing.
  const ready = pictures.filter(picture => picture.src)
  const picked = pictures.filter(picture => picture.picked)
  const figures = picked.length ? picked : ready.slice(-1)
  const number = (seq: number) => picked.findIndex(picture => picture.seq === seq) + 1 || undefined
  const look = (seq: number) => { all(); setAt(seq) }
  const figure = (seq: number) => { const picture = figures.find(each => each.seq === seq); return picture && <Figure picture={picture} number={number(seq)} onOpen={() => look(seq)} /> }
  const others = pictures.length > figures.length && figures.length > 0 && <div className="row"><span className="in-margin" /><div className="in-body">
    <button type="button" className="text-button" onClick={() => look(figures[figures.length - 1].seq)}>All {pictures.length} pictures</button></div></div>

  // A job can still say it waits for a moment after the last yes. Then it is not waiting for anyone.
  const forYou = job.status === 'waiting' && waiting.length > 0
  const now = going.length ? atWork(going[going.length - 1].label) : job.status === 'queued' ? (online ? 'Up next' : 'Waiting for your computer') : forYou ? 'Waiting for you' : writing ? 'Writing to you…' : job.status === 'waiting' ? 'Carrying on…' : 'Thinking…'
  const moving = going.length > 0 || (job.status !== 'queued' && !forYou)
  const stop = active && <button type="button" className="outline-button stop" disabled={stopping.busy} onClick={() => void stopping.run(() => team.stop(job.id))}>Stop</button>
  const head = done ? sum(job, asks) : open ? 'Fewer steps' : `${plural(hidden, 'earlier step')}`

  if (!active && !job.steps.length && !asks.length) return <>{answer}</>
  return <div className="job" role="group" ref={box} aria-label={`${name}’s work`} data-active={active || undefined}>
    {helper && <p className="row job-who"><span className="in-margin" /><span className="in-body">{bot?.name ?? 'A teammate'} helped</span></p>}
    {(done ? settled.length > 0 : hidden > 0) && <div className="row trail-fold">
      <span className="in-margin">{done && <Tick kind="done" />}</span>
      <div className="in-body"><button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>{head}<Icon name="down" size={16} /></button></div>
    </div>}
    {shown.length > 0 && <ol className="trail">{shown.flatMap(line => [
      heads.has(line.key) && <li key="all" className="slips-top"><SlipsHead name={name} count={permits(line.ask!.batchId).length} busy={asking.busy} onAll={() => decide(permits(line.ask!.batchId).map(ask => ask.id), 'once')} /></li>,
      <li key={line.key} className={fresh(line.key) ? 'arrive' : undefined}>
        {line.ask?.status === 'pending' ? <SlipRow ask={line.ask} busy={asking.busy} decide={decide} onScreen={onWatch} shared={permits(line.ask.batchId).length > 1} timed={timed(line.ask)} />
          : <TrailLine line={line} whole={open} number={line.step && done ? number(line.step.seq) : undefined} busy={asking.busy} decide={decide} onScreen={onWatch} />}
        {!done && line.step && figure(line.step.seq)}
      </li>,
    ])}</ol>}
    {asking.notice}
    {active && <div className="row now" data-moving={moving || undefined}>
      <span className="in-margin"><Tick kind={moving ? 'now' : forYou ? 'ask' : 'next'} /></span>
      <div className="in-body"><span>{now}</span>{stop}</div>
    </div>}
    {job.status === 'failed' && <p className="row ended" data-status="failed"><span className="in-margin"><Tick kind="failed" /></span><span className="in-body">Did not finish</span></p>}
    {job.status === 'cancelled' && <p className="row ended"><span className="in-margin"><Tick kind="stopped" /></span><span className="in-body">You stopped this</span></p>}
    {stopping.notice}
    {answer}
    {done && figures.map(picture => <Figure key={picture.seq} picture={picture} number={number(picture.seq)} onOpen={() => look(picture.seq)} />)}
    {done && others}
    {!done && !active && others}
    {expected && !online && <p className="row quiet-line"><span className="in-margin" /><span className="in-body">The pictures of this are kept on {computer ?? 'your computer'}. They show when it is back on.</span></p>}
    {expected && online && listed && done && !pictures.length && <p className="row quiet-line"><span className="in-margin" /><span className="in-body">The pictures of this are gone. Your computer keeps them for three days.</span></p>}
    {at !== null && pictures.length > 0 && <Viewer pictures={pictures} at={at} by={name} onAt={setAt} onClose={() => setAt(null)} />}
  </div>
}

/** One line: a mark in the margin, what was done, and what the owner said if it was asked about. */
function TrailLine({ line, whole, number, busy, decide, onScreen }: { line: Line; /** Show the slip that was answered, too. */ whole: boolean; /** The figure this line showed. */ number?: number; busy: boolean; decide: Decide; onScreen: () => void }) {
  const { step, ask } = line
  const state = step?.state ?? (ask!.status === 'denied' || ask!.status === 'closed' ? 'refused' : 'done')
  const kind: TickKind = state === 'done' ? 'done' : state === 'failed' ? 'failed' : state === 'refused' ? 'no' : 'next'
  const words = !step ? quoted(ask!.title) : state === 'done' || state === 'refused' ? quoted(step.label) : ongoing(step.label)
  return <div className="row line" data-state={state}>
    <span className="in-margin"><Tick kind={kind} /></span>
    <div className="in-body">
      <p><span className="line-words">{words}</span>
        {state === 'failed' && <span className="line-note"> did not work</span>}
        {state === 'refused' && <span className="line-note"> Not done</span>}
        {ask && <span className="line-said">{said(ask)}</span>}
        {number && step?.tool === PICKED && <span className="line-fig">Fig. {number}</span>}</p>
      {whole && ask && <Slip ask={ask} busy={busy} decide={decide} onScreen={onScreen} kept />}
    </div>
  </div>
}
