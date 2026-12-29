import { useCallback, useEffect, useState } from 'react'
import { team } from './api'
import { useAction } from './useAction'

/** What the owner's computer says about itself. */
export interface Status {
  model?: { provider: string; baseUrl: string; model: string; hasKey: boolean }
  google: string
  /** Missing on a computer that cannot tell. */
  whatsapp?: boolean
  presets: { id: string; name: string; baseUrl: string; keyUrl: string }[]
}

export function useStatus(online: boolean) {
  const [status, setStatus] = useState<Status | null>(null)
  const action = useAction()
  const reload = useCallback(async () => setStatus(await team.ask<Status>('status')), [])
  const { run } = action
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (online) void run(reload); else setStatus(null) }, [online, reload])
  return { status, reload, ...action, notice: action.error && !status
    ? <>{action.notice}<button type="button" className="outline-button" disabled={action.busy} onClick={() => void run(reload)}>Try again</button></> : action.notice }
}
