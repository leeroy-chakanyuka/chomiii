import type { Outgoing } from './useOutbox'

/** Something the owner said that the server has not confirmed. */
export function Unsent({ item, onRetry, onEdit }: { item: Outgoing; onRetry: () => void; onEdit: () => void }) {
  return <article className="bubble mine" data-state={item.state}>
    <p>{item.text}</p>
    {item.state === 'sending' && <small>Sending…</small>}
    {item.state === 'failed' && <div className="unsent" role="alert">
      <span><strong>Not sent.</strong> {item.problem}</span>
      <div><button type="button" onClick={onRetry}>Try again</button><button type="button" onClick={onEdit}>Edit</button></div>
    </div>}
  </article>
}
