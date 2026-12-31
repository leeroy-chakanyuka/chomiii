import type { SetupStep } from './chats'
import { Tick } from './parts'

const STEPS: Record<SetupStep['id'], { title: string; why: string; button: string; link: string }> = {
  computer: { title: 'Connect your computer', why: 'It does the clicking and typing for you, and your logins stay at home.', button: 'Connect it', link: '#/settings/connections/computer' },
  model: { title: 'Pick a model', why: 'This is the brain chomiii thinks with.', button: 'Pick one', link: '#/settings/model' },
  google: { title: 'Connect Google', why: 'Then chomiii can help with your calendar and email.', button: 'Connect it', link: '#/settings/connections/google' },
}

/** What is still missing, one step at a time. Set like the lines of a record: the number in the margin, a mark once it is done. */
export function SetupCard({ steps, onSkip }: { steps: SetupStep[]; onSkip: () => void }) {
  const now = steps.findIndex(step => step.state === 'now')
  if (now < 0) return null
  return <section className="setup" aria-labelledby="setup-title">
    <h3 id="setup-title" className="row"><span className="in-margin" /><span className="in-body">{steps[now].id === 'google' ? 'One more, if you like' : now ? 'Next step' : 'First, a little setting up'}</span></h3>
    <ol>{steps.map(({ id, state }, index) => <li key={id} className="row" data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
      <span className="in-margin" aria-hidden="true">{state === 'done' ? <Tick kind="done" /> : index + 1}</span>
      <div className="in-body">
        <strong>{STEPS[id].title}</strong>{state === 'done' && <span className="visually-hidden"> Done</span>}
        {state !== 'done' && <small>{STEPS[id].why}</small>}
        {state === 'now' && <div className="setup-buttons">
          <a className="primary-button" href={STEPS[id].link}>{STEPS[id].button}</a>
          {id === 'google' && <button type="button" className="text-button" onClick={onSkip}>Skip for now</button>}
        </div>}
      </div>
    </li>)}</ol>
  </section>
}
