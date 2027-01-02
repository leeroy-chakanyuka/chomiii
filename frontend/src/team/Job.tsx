import { useState } from 'react'
import { team, type Ask, type Bot, type JobRun } from './api'
import { Asks } from './Asks'
import { Shots } from './Shots'
import { useAction } from './useAction'

const BUSY = ['queued', 'running', 'waiting']
const NOW: Record<string, string> = { Sent: 'Sending', Asked: 'Asking', Remembered: 'Remembering', Updated: 'Updating', Added: 'Adding', Checked: 'Checking', Ticked: 'Ticking', Set: 'Setting', Read: 'Reading',
  Saved: 'Saving', Opened: 'Opening', Scrolled: 'Scrolling', Went: 'Going', Clicked: 'Clicking', Typed: 'Typing', Chose: 'Choosing', Paid: 'Paying', Looked: 'Looking', Wrote: 'Writing', Moved: 'Moving',
  Cancelled: 'Cancelling', Searched: 'Searching', Emailed: 'Emailing', Messaged: 'Messaging', Ran: 'Running', Used: 'Using', Showed: 'Showing' }
/** A step says what was done. Until it is done, say it as something still going on. */
const ongoing = (label: string) => label.replace(/^\w+/, word => NOW[word] ?? word)

function stand(job: JobRun, online: boolean): string {
  const done = job.steps.filter(step => step.state === 'done').length
  const count = `${done} ${done === 1 ? 'step' : 'steps'} done`
  switch (job.status) {
    case 'queued': return online ? 'Up next' : 'Waiting for your computer'
    case 'waiting': return 'Waiting for you'
    case 'running': return 'Working on it'
    case 'cancelled': return `Stopped, ${count}`
    case 'failed': return `Did not finish, ${count}`
    default: return count
  }
}

/** What was done, step by step. Open while it works, folded away once done. */
export function Job({ job, bot, helper, online, asks, onWatch }: { job: JobRun; bot?: Bot; helper: boolean; online: boolean; asks: Ask[]; onWatch: () => void }) {
  const active = BUSY.includes(job.status)
  const [open, setOpen] = useState(false)
  const { busy, run, notice } = useAction()
  const batches = [...new Set(asks.map(ask => ask.batchId))].map(id => asks.filter(ask => ask.batchId === id))
  // Pending actions are questions, not work already under way.
  const progress = job.steps.filter(step => step.state !== 'waiting')
  const shown = open ? progress : active ? progress.slice(-4) : []
  if (!active && !job.steps.length && !asks.length) return null
  const folds = open || progress.length > shown.length || batches.some(batch => batch.every(ask => ask.status !== 'pending'))
  const title = (helper ? `${bot?.name ?? 'A teammate'}: ` : '') + stand(job, online)
  return <section className={active ? 'job active' : 'job'} aria-label={`${bot?.name ?? 'chomiii'}’s work`}>
    <div className="job-head">
      {folds ? <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>{title}<span aria-hidden="true">{open ? ' ▴' : ' ▾'}</span></button>
        : <span className="job-title">{title}</span>}
      {active && <button type="button" className="text-button danger" disabled={busy} onClick={() => void run(() => team.stop(job.id))}>Stop</button>}
    </div>
    {shown.length > 0 && <ol className="steps">{shown.map(step => <li key={step.seq} data-state={step.state}>{step.state === 'done' ? step.label : ongoing(step.label)}
      {step.state === 'failed' && <small> did not work</small>}{step.state === 'refused' && <small> not done</small>}</li>)}</ol>}
    <Shots job={job} online={online} />
    {batches.filter(batch => open || batch.some(ask => ask.status === 'pending')).map(batch =>
      <Asks key={batch[0].batchId} asks={batch} bot={bot} onScreen={onWatch} />)}
    {notice}
  </section>
}
