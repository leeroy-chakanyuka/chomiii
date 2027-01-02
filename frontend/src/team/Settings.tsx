import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { MemoryPanel } from '../MemoryPanel'
import { Account } from './Account'
import type { Me, TeamState } from './api'
import type { SetupStep } from './chats'
import { Connections } from './Connections'
import { Wordmark } from './Logo'
import { ModelSettings } from './ModelSettings'
import { Icon, type IconName } from './parts'
import { PHONE, useMedia } from './phone'
import { Teammates } from './Teammates'
import type { Voice } from './useVoice'
import { goBack } from './way'

/** Each section: its name, its icon, and in one line what is inside. */
const SECTIONS: { id: string; name: string; icon: IconName; about: string; /** Being tried out: it stands last, after a rule, and says so. */ trial?: boolean }[] = [
  { id: 'model', name: 'Model', icon: 'chip', about: 'The brain chomiii thinks with, and your key to it.' },
  { id: 'connections', name: 'Connections', icon: 'plug', about: 'Your computer, Google and WhatsApp.' },
  { id: 'memories', name: 'Memories', icon: 'bookmark', about: 'What chomiii remembers about you.' },
  { id: 'account', name: 'Account', icon: 'person', about: 'Your sign-in, what is always allowed, and leaving.' },
  { id: 'teammates', name: 'Teammates', icon: 'people', about: 'Helpers for one kind of job each. Off until you turn them on.', trial: true },
]
const TRIAL = <small className="trial">Experimental</small>

/**
 * Settings is a page of its own. On a wide screen the sections are listed at the left and the open one stands beside them.
 * On a phone it opens on a tile for each section, and a section is a page behind its tile.
 */
export function Settings({ section, open, code, state, steps, me, voice, refresh, home, notice, onWhatsApp, children }: {
  /** Empty for the page of all sections. */ section: string; /** The connection to open. */ open?: string; /** From a link the computer printed. */ code?: string
  state: TeamState; steps: SetupStep[]; me: Me; voice: Voice; refresh: () => Promise<unknown>
  /** Where the chats are: the address this page was opened from. */ home: string; /** Said over every page, like "No connection". */ notice?: ReactNode
  onWhatsApp: () => Promise<void>; /** A panel beside the page. */ children?: ReactNode
}) {
  const phone = useMedia(PHONE)
  // A wide screen always shows a section: with none named, the first. A phone shows the tiles.
  const now = SECTIONS.find(each => each.id === section) ?? (phone ? undefined : SECTIONS[0])
  const title = useRef<HTMLHeadingElement>(null)
  // What opened is where reading goes on, also for someone who does not see the page.
  useEffect(() => { title.current?.focus({ preventScroll: true }) }, [now?.id])
  const leave = (to: string) => (event: { preventDefault: () => void }) => { event.preventDefault(); goBack(to) }
  const list = <nav className={phone ? 'tiles' : 'settings-list'} aria-label="Settings">{SECTIONS.map(each => <Fragment key={each.id}>
    {each.trial && <hr />}
    <a className={phone ? 'tile' : undefined} href={`#/settings/${each.id}`} aria-current={now?.id === each.id ? 'page' : undefined}>
      <Icon name={each.icon} /><strong>{each.name}{each.trial && TRIAL}</strong><span>{each.about}</span></a>
  </Fragment>)}</nav>

  return <main className="team settings">
    {!phone && <aside className="settings-side" aria-label="Settings">
      <header><h1 className="wordmark"><Wordmark height={32} /></h1></header>
      <a className="back-home" href={home} onClick={leave(home)}><Icon name="back" size={16} />Back to chats</a>
      <h2>Settings</h2>
      {list}
    </aside>}
    {phone && !now && <section className="settings-index" aria-labelledby="settings-title">
      <header className="thread-head"><a className="back" href={home} aria-label="Back to chats" onClick={leave(home)}><Icon name="back" size={24} /></a>
        <div className="thread-title"><h2 id="settings-title" ref={title} tabIndex={-1}>Settings</h2></div></header>
      {notice}
      <div className="settings-scroll">{list}</div>
    </section>}
    {now && <section className="panel page" aria-labelledby="settings-title">
      {phone ? <header className="thread-head"><a className="back" href="#/settings" aria-label="All settings" onClick={leave('#/settings')}><Icon name="back" size={24} /></a>
        <div className="thread-title"><h2 id="settings-title" ref={title} tabIndex={-1}>{now.name}{now.trial && TRIAL}</h2></div></header>
        : <header><h2 id="settings-title" ref={title} tabIndex={-1}>{now.name}{now.trial && TRIAL}</h2></header>}
      {notice}
      <div className="panel-body"><div className="settings-column">
        {now.id === 'model' && <ModelSettings computer={state.computer} steps={steps} refresh={refresh} />}
        {now.id === 'connections' && <Connections computer={state.computer} steps={steps} open={open} code={code} refresh={refresh} onWhatsApp={onWhatsApp} />}
        {now.id === 'teammates' && <Teammates bots={state.bots} refresh={refresh} />}
        {now.id === 'memories' && <MemoryPanel />}
        {now.id === 'account' && <Account me={me} revision={state.revision} voice={voice} />}
      </div></div>
    </section>}
    {children}
  </main>
}
