import { useRef, useState, type ReactNode } from 'react'
import { team, type Ask, type Bot, type JobRun, type Step } from './api'
import { Slip } from './Asks'
import { Icon, Tick, type TickKind } from './parts'
import { Figure, Strip, Viewer, type Point } from './Shots'
import { said } from './slip'
import { useAction } from './useAction'
import { useShots } from './useShots'
import { quoted } from './when'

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
/** How many of the other picked pages stand small under the large one. The rest are in the viewer. */
const SMALL = 4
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
 * Once done it folds to one line, the answer follows, and one picked page follows the answer, the others small under it.
 * What still waits for a yes is not here: it waits in the dock, at the place to type. Once answered it is a line here.
 */
export function Job({ job, bot, helper, online, computer, asks, writing, answer }: {
  job: JobRun; bot?: Bot; helper: boolean; online: boolean; /** The name of the computer the pictures are on. */ computer: string | null; asks: Ask[]
  /** The answer is being written right now. */ writing: boolean; /** The answer, once there is one. */ answer?: ReactNode
}) {
  const active = BUSY.includes(job.status)
  const done = job.status === 'done'
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<number | null>(null)
  /** Where in the picture it was tapped, so the viewer opens on that place. */
  const [from, setFrom] = useState<Point | null>(null)
  const stopping = useAction()
  const { box, expected, listed, pictures, all } = useShots(job, online)
  const name = bot?.name ?? 'chomiii'

  const lines = record(job, asks)
  // Lines that were here when the chat was opened stay still. One that arrives later shows that it did.
  const old = useRef<Set<string> | null>(null)
  old.current ??= new Set(lines.map(line => line.key))
  const fresh = (key: string) => !old.current!.has(key)

  // What is being done right now is one line at the end, not a line among the others. What waits for a yes is in the dock.
  const going = job.steps.filter(step => step.state === 'running')
  const settled = lines.filter(line => line.ask?.status !== 'pending' && line.step?.state !== 'running')
  const hidden = done ? settled.length : Math.max(0, settled.length - RECENT)
  const shown = settled.slice(open ? 0 : hidden)

  // One picture stands large: the last page that was picked, or the newest page when none was. Two large ones never stand
  // one on the other: the picked pages before it are small under it, and every picture is in the viewer.
  const ready = pictures.filter(picture => picture.src)
  const picked = pictures.filter(picture => picture.picked)
  const main = picked.length ? picked[picked.length - 1] : ready[ready.length - 1]
  const small = picked.slice(0, -1).slice(-SMALL)
  const number = (seq: number) => picked.findIndex(picture => picture.seq === seq) + 1 || undefined
  const look = (seq: number, place?: Point) => { all(); setFrom(place ?? null); setAt(seq) }
  const large = main && <Figure key={main.seq} picture={main} number={number(main.seq)} onOpen={place => look(main.seq, place)} />
  const every = main && pictures.length > 1 + small.length && <button type="button" className="text-button" onClick={() => look(main.seq)}>All {pictures.length} pictures</button>

  // While a question is open the job waits for the owner, whatever else it says. A job can also still say
  // it waits for a moment after the last yes: then it is not waiting for anyone.
  const forYou = asks.some(ask => ask.status === 'pending')
  const now = forYou ? 'Waiting for you' : going.length ? atWork(going[going.length - 1].label) : job.status === 'queued' ? (online ? 'Up next' : 'Waiting for your computer')
    : writing ? 'Writing to you…' : job.status === 'waiting' ? 'Carrying on…' : 'Thinking…'
  const moving = !forYou && (going.length > 0 || job.status !== 'queued')
  const stop = active && <button type="button" className="outline-button stop" disabled={stopping.busy} onClick={() => void stopping.run(() => team.stop(job.id))}>Stop</button>
  const head = done ? sum(job, asks) : open ? 'Fewer steps' : `${plural(hidden, 'earlier step')}`

  if (!active && !job.steps.length && !asks.length) return <>{answer}</>
  return <div className="job" role="group" ref={box} aria-label={`${name}’s work`} data-active={active || undefined}>
    {helper && <p className="row job-who"><span className="in-margin" /><span className="in-body">{bot?.name ?? 'A teammate'} helped</span></p>}
    {hidden > 0 && <div className="row trail-fold">
      <span className="in-margin">{done && <Tick kind="done" />}</span>
      <div className="in-body"><button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>{head}<Icon name="down" size={16} /></button></div>
    </div>}
    {shown.length > 0 && <ol className="trail">{shown.map(line => <li key={line.key} className={fresh(line.key) ? 'arrive' : undefined}>
      <TrailLine line={line} whole={open} number={line.step && (done || line.step.seq !== main?.seq) ? number(line.step.seq) : undefined} />
      {!done && line.step && line.step.seq === main?.seq && large}
    </li>)}</ol>}
    {active && <div className="row now" data-moving={moving || undefined}>
      <span className="in-margin"><Tick kind={moving ? 'now' : forYou ? 'ask' : 'next'} /></span>
      <div className="in-body"><span>{now}</span>{stop}</div>
    </div>}
    {job.status === 'failed' && <p className="row ended" data-status="failed"><span className="in-margin"><Tick kind="failed" /></span><span className="in-body">Did not finish</span></p>}
    {job.status === 'cancelled' && <p className="row ended"><span className="in-margin"><Tick kind="stopped" /></span><span className="in-body">You stopped this</span></p>}
    {stopping.notice}
    {answer}
    {done && large}
    {done && <Strip pictures={small} number={number} onOpen={look}>{every}</Strip>}
    {!done && !active && <Strip pictures={[]} number={number} onOpen={look}>{every}</Strip>}
    {expected && !online && <p className="row quiet-line"><span className="in-margin" /><span className="in-body">The pictures of this are kept on {computer ?? 'your computer'}. They show when it is back on.</span></p>}
    {expected && online && listed && done && !pictures.length && <p className="row quiet-line"><span className="in-margin" /><span className="in-body">The pictures of this are gone. Your computer keeps them for three days.</span></p>}
    {at !== null && pictures.length > 0 && <Viewer pictures={pictures} at={at} by={name} start={from} onAt={setAt} onClose={() => setAt(null)} />}
  </div>
}

/** One line: a mark in the margin, what was done, and what the owner said if it was asked about. */
function TrailLine({ line, whole, number }: { line: Line; /** Show what was asked, too. */ whole: boolean; /** The figure this line showed. */ number?: number }) {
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
      {whole && ask && <Slip ask={ask} />}
    </div>
  </div>
}
