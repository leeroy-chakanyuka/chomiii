import type { Outgoing } from './useOutbox'

/** Something the owner said that the server has not confirmed. It already stands where it will stand in the record. */
export function Unsent({ item, onRetry, onEdit }: { item: Outgoing; onRetry: () => void; onEdit: () => void }) {
  return <article className="row request" data-state={item.state} data-long={item.text.length > 140 || item.text.includes('\n') || undefined}>
    <span className="in-margin" />
    <div className="in-body">
      <h3>{item.text}</h3>
      {item.state === 'sending' && <p className="sending">Sending…</p>}
      {item.state === 'failed' && <div className="unsent" role="alert">
        <p><strong>Not sent.</strong> {item.problem}</p>
        <div><button type="button" className="outline-button" onClick={onRetry}>Try again</button><button type="button" className="outline-button" onClick={onEdit}>Edit</button></div>
      </div>}
    </div>
  </article>
}
