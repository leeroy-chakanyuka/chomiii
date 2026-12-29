import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const launcher = path.join(path.dirname(fileURLToPath(import.meta.url)), 'start.mjs')
const data = await mkdtemp(path.join(tmpdir(), 'chomiii-launcher-test-'))
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)) })
  })
}
const apiPort = await freePort()
const uiPort = await freePort()
const base = `http://127.0.0.1:${uiPort}`
let processHandle
let output = ''
async function start(devices = '') {
  processHandle = spawn(process.execPath, [launcher], {
    env: { ...process.env, CHOMIII_DATA_DIR: data, CHOMIII_NO_BROWSER: '1', CHOMIII_DEVICES: devices,
      CHOMIII_BACKEND_PORT: String(apiPort), CHOMIII_FRONTEND_PORT: String(uiPort) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  for (const stream of [processHandle.stdout, processHandle.stderr]) stream.on('data', chunk => { output += chunk })
  for (let i = 0; i < 180; i++) {
    if (processHandle.exitCode !== null) throw new Error('Launcher exited before becoming ready')
    try { if ((await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) })).ok) return }
    catch { /* Starting. */ }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('Launcher did not become ready')
}
async function stop() {
  if (!processHandle || processHandle.exitCode !== null) return
  const exited = new Promise(resolve => processHandle.once('exit', resolve))
  // What closing the window does. Windows does it in a way that a test cannot copy.
  if (process.platform === 'win32') processHandle.send('stop')
  else processHandle.kill('SIGHUP')
  await exited
  // Closing chomiii closes all of it. A server left behind would keep the port, and the owner would not know why.
  for (const port of [apiPort, uiPort]) await assert.rejects(fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) }), `Something still answers on port ${port}`)
}

try {
  await start()
  assert.match(await (await fetch(base)).text(), /<title>chomiii<\/title>/)
  const session = await fetch(`${base}/api/account`)
  const cookie = session.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie, 'The local app must issue a session cookie')
  const headers = { cookie, origin: base, 'Content-Type': 'application/json' }
  const begun = await fetch(`${base}/api/team/begin`, { method: 'POST', headers, body: '{}' })
  assert.equal(begun.status, 200)
  const [bot] = (await begun.json()).bots
  const saved = await fetch(`${base}/api/memories`, { method: 'POST', headers, body: '{"content":"I like rooibos"}' })
  assert.equal(saved.status, 201)
  await stop()
  await start()
  const state = await fetch(`${base}/api/team/state`, { headers: { cookie } })
  assert.equal(state.status, 200)
  assert.equal((await state.json()).bots[0].id, bot.id)
  const memories = await (await fetch(`${base}/api/memories`, { headers: { cookie } })).json()
  assert.deepEqual(memories.map(memory => memory.content), ['I like rooibos'])
  await stop()

  // Another device at home: it finds the page, gets nothing without signing in, and everything after.
  output = ''
  await start('1')
  const shown = () => /http:\/\/(?!127)[\d.]+:\d+/.exec(output)?.[0]
  for (let i = 0; i < 20 && !shown(); i++) await new Promise(resolve => setTimeout(resolve, 500))
  const home = shown()
  assert.ok(home, 'The address for other devices must be shown')
  const from = (address, cookie, method = 'GET', body = undefined) => fetch(`${home}/api${address}`, { method, body, headers: { cookie, origin: home, 'Content-Type': 'application/json' } })
  assert.equal((await from('/team/state', cookie)).status, 401)
  await assert.rejects(fetch(`${home.replace(/\d+$/, apiPort)}/api/health`, { signal: AbortSignal.timeout(2000) }), 'Only the page may be open to other devices')
  const account = JSON.stringify({ email: 'sam@example.com', password: 'a long password' })
  assert.equal((await fetch(`${base}/api/account`, { method: 'POST', headers, body: account })).status, 204)
  const kept = answer => answer.headers.get('set-cookie')?.split(';')[0]
  const login = kept(await from('/account/login', kept(await from('/account', '')), 'POST', account))
  assert.ok(login, 'The other device must be able to sign in')
  assert.equal((await (await from('/team/state', login)).json()).bots[0].id, bot.id)
  assert.equal((await from('/memories', login, 'POST', '{"content":"I have a laptop"}')).status, 201)
  await stop()

  // Back to this computer only. It still asks who is there, or the chats would seem gone.
  await start()
  assert.equal((await fetch(`${base}/api/team/state`, { headers: { cookie: login } })).status, 200)
  assert.equal((await (await fetch(`${base}/api/account`)).json()).required, true)
  await assert.rejects(fetch(home, { signal: AbortSignal.timeout(2000) }))
  console.log('PASS: launcher starts and stops everything, keeps what was there, and opens to other devices only when asked.')
} catch (error) {
  console.error(output)
  console.error(error)
  process.exitCode = 1
} finally {
  await stop()
}
