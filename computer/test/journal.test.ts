import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { Journal } from '../src/journal.ts'

test('an action can begin durably and be recovered after reopening the journal', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'chomiii-journal-'))
  try {
    const journal = new Journal(folder, 'job')
    journal.write({ t: 'begin', id: '1.0' })
    const recovered = new Journal(folder, 'job')
    assert.deepEqual(recovered.find('begin'), [{ t: 'begin', id: '1.0' }])
    recovered.write({ t: 'result', id: '1.0', content: 'Sent.' })
    assert.deepEqual(new Journal(folder, 'job').entries, [
      { t: 'begin', id: '1.0' }, { t: 'result', id: '1.0', content: 'Sent.' },
    ])
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
