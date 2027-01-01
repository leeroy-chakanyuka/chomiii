import { useEffect, useState } from 'react'
import { team, type Computer } from './api'
import { Panel } from './parts'
import { useAction } from './useAction'

/** The files chomiii made or was given. Every chat uses the same ones. */
export function Files({ computer, onClose }: { computer: Computer; onClose: () => void }) {
  const [files, setFiles] = useState<string[] | null>(null)
  const [open, setOpen] = useState<{ path: string; content: string } | null>(null)
  const { run, notice, busy } = useAction()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (computer.online) void run(async () => setFiles((await team.ask<{ files: string[] }>('files.list')).files)) }, [computer.online])
  return <Panel title="Files" short onClose={onClose}><div className="stack files">
    {open ? <><button type="button" className="text-button" autoFocus onClick={() => setOpen(null)}>‹ All files</button><strong>{open.path}</strong><pre tabIndex={0}>{open.content}</pre></>
      : !computer.online ? <p>{computer.name} is off. Your files are on it, so turn it on to see them.</p>
        : <><p className="quiet-note">These are on your computer. All your chats use the same files.</p>
          {files?.length ? <ul className="rows">{files.map(path => <li key={path}><button type="button" className="text-button" disabled={busy} onClick={() => void run(async () =>
            setOpen({ path, content: (await team.ask<{ content: string }>('files.read', { path })).content }))}>{path}</button></li>)}</ul>
            : !notice && <p>{files ? 'Nothing here yet. Ask chomiii to write something down.' : 'Looking…'}</p>}</>}
    {notice}
  </div></Panel>
}
