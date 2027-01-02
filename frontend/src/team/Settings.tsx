import { useEffect, useRef } from 'react'
import { MemoryPanel } from '../MemoryPanel'
import { Account } from './Account'
import type { Me, TeamState } from './api'
import type { SetupStep } from './chats'
import { Connections } from './Connections'
import { ModelSettings } from './ModelSettings'
import { Panel } from './parts'
import { Teammates } from './Teammates'
import type { Voice } from './useVoice'

const SECTIONS = { model: 'Model', connections: 'Connections', teammates: 'Teammates', memories: 'Memories', account: 'Account' }
export type Section = keyof typeof SECTIONS

export function Settings({ section, open, code, state, steps, me, voice, refresh, onClose, onWhatsApp }: {
  section: string; /** The connection to open. */ open?: string; /** From a link the computer printed. */ code?: string; state: TeamState; steps: SetupStep[]; me: Me; voice: Voice
  refresh: () => Promise<unknown>; onClose: () => void; onWhatsApp: () => Promise<void>
}) {
  const now: Section = section in SECTIONS ? section as Section : 'model'
  // On a narrow phone the row of names slides. The one that is open is always in view.
  const tabs = useRef<HTMLElement>(null)
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [now])
  return <Panel title="Settings" onClose={onClose}>
    <nav className="tabs" ref={tabs} aria-label="Settings">{Object.entries(SECTIONS).map(([id, name]) =>
      <a key={id} href={`#/settings/${id}`} data-name={name} aria-current={now === id ? 'page' : undefined}>{name}</a>)}</nav>
    {now === 'model' && <ModelSettings computer={state.computer} steps={steps} refresh={refresh} />}
    {now === 'connections' && <Connections computer={state.computer} steps={steps} open={open} code={code} refresh={refresh} onWhatsApp={onWhatsApp} />}
    {now === 'teammates' && <Teammates bots={state.bots} refresh={refresh} />}
    {now === 'memories' && <MemoryPanel />}
    {now === 'account' && <Account me={me} revision={state.revision} voice={voice} />}
  </Panel>
}
