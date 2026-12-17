import type { Computer } from './api'
import type { SetupStep } from './chats'

/** Shown when a setting was just finished, so nobody has to find their own way on. */
export function NextStep({ computer, steps }: { computer: Computer; steps: SetupStep[] }) {
  if (!computer.online) return <p className="next" role="status">Connected. Waiting for {computer.name} to say hello…</p>
  const next = steps.find(step => step.state === 'now')?.id
  return <div className="next" role="status">
    <p>{next === 'model' ? 'That worked. Next, pick a model.' : next === 'google' ? 'That worked. chomiii is ready to use.' : 'That worked. You are all set.'}</p>
    <div className="row start">
      {next === 'model' ? <a className="primary-button" href="#/settings/model">Pick a model</a> : <a className="primary-button" href="#/new">Start a chat</a>}
      {next === 'google' && <a className="outline-button" href="#/settings/connections/google">Connect Google</a>}
    </div>
  </div>
}
