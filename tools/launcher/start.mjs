import EmbeddedPostgres from 'embedded-postgres'
import { randomBytes } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { existsSync, openSync, readFileSync } from 'node:fs'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataFolder as localData } from './places.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const backend = path.join(root, 'backend')
const frontend = path.join(root, 'frontend')
const computer = path.join(root, 'computer')
const data = path.join(localData, 'postgres')
const credentialsPath = path.join(localData, 'database.json')
const apiPort = Number(process.env.CHOMIII_BACKEND_PORT ?? '8080')
const uiPort = Number(process.env.CHOMIII_FRONTEND_PORT ?? '5173')
const origin = `http://127.0.0.1:${uiPort}`
const windows = process.platform === 'win32'
const logPath = path.join(localData, 'chomiii.log')
// "start-chomiii-for-my-devices" was used, so a laptop or phone at home can open chomiii too.
const shared = process.env.CHOMIII_DEVICES === '1'
// Once somebody has an account, only signing in opens their chats. So from the first time on, chomiii keeps asking who is there.
const accountsPath = path.join(localData, 'accounts')

/** This computer's address at home. Nothing is sent: picking the way out is enough to know it. */
async function homeAddress() {
  return new Promise(resolve => {
    const socket = createSocket('udp4')
    socket.connect(53, '1.1.1.1', error => {
      resolve(error ? undefined : socket.address().address)
      socket.close()
    })
  })
}

function openPage(address) {
  if (process.env.CHOMIII_NO_BROWSER === '1') return
  const [file, args] = windows ? ['rundll32.exe', ['url.dll,FileProtocolHandler', address]] : process.platform === 'darwin' ? ['open', [address]] : ['xdg-open', [address]]
  execFile(file, args, () => { /* The address is printed too. */ })
}

async function available(port) {
  return new Promise((resolve) => {
    const socket = createServer()
    socket.once('error', () => resolve(false))
    socket.listen(port, '127.0.0.1', () => socket.close(() => resolve(true)))
  })
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const socket = createServer()
    socket.once('error', reject)
    socket.listen(0, '127.0.0.1', () => {
      const port = socket.address().port
      socket.close(() => resolve(port))
    })
  })
}

async function credentials() {
  await mkdir(localData, { recursive: true })
  try {
    const saved = JSON.parse(await readFile(credentialsPath, 'utf8'))
    if (typeof saved.password !== 'string' || !/^[a-f0-9]{48}$/.test(saved.password)) {
      throw new Error('Local database credentials are invalid. Check ' + credentialsPath)
    }
    return saved.password
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    if (await isInitialized()) throw new Error('The local database exists but its credentials file is missing. Do not remove the database.')
    const password = randomBytes(24).toString('hex')
    await writeFile(credentialsPath, JSON.stringify({ password }), { flag: 'wx', mode: 0o600 })
    return password
  }
}

async function isInitialized() {
  try { await access(path.join(data, 'PG_VERSION')); return true }
  catch (error) { if (error.code === 'ENOENT') return false; throw error }
}

async function waitFor(url, child, name, attempts = 120) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (child.startError) throw new Error(`${name} could not start: ${child.startError.message}`)
    if (child.exitCode !== null) throw new Error(`${name} stopped with exit code ${child.exitCode}. This is the end of ${logPath}:\n\n${readFileSync(logPath, 'utf8').trimEnd().split('\n').slice(-25).join('\n')}`)
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return
    } catch { /* The service is starting. */ }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error(`${name} did not become ready.`)
}

const home = shared ? await homeAddress() : undefined
const homePage = home && `http://${home}:${uiPort}`
const forDevices = home
  ? `On your laptop or phone, on the same Wi-Fi, open:\n${homePage}/\nMake your account on this computer first, then sign in with it there.\nIf this computer asks whether Node.js may use your network, say yes.\n`
  : 'This computer is not on a network, so for now nothing else can open chomiii.\n'

if (!(await available(apiPort)) || !(await available(uiPort))) {
  if (home && await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(2000) }).then(answer => answer.ok, () => false)
    && !await fetch(`${homePage}/api/health`, { signal: AbortSignal.timeout(2000) }).then(answer => answer.ok, () => false)) {
    throw new Error('It is already running, for this computer only. Close its window first, then start this again.')
  }
  if (await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(2000) }).then(answer => answer.ok, () => false)) {
    console.log(`chomiii is already running at ${origin}/`)
    if (shared) console.log(forDevices)
    openPage(`${origin}/`)
    process.exit(0)
  }
  throw new Error(`Another program uses port ${apiPort} or ${uiPort}, which chomiii needs. Close it, or restart your computer, and start chomiii again.`)
}
const dbPort = await freePort()
const password = await credentials()
const database = new EmbeddedPostgres({ databaseDir: data, user: 'chomiii', password, port: dbPort,
  persistent: true, autoRehydrateSymlinks: true, postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
  onLog: () => {}, onError: () => console.error('Local PostgreSQL reported an error.'),
})
let api
let ui
let mine
let stopping = false

async function stop() {
  if (stopping) return
  stopping = true
  if (mine && mine.exitCode === null) mine.kill()
  if (ui && ui.exitCode === null) ui.kill()
  if (api && api.exitCode === null) {
    if (process.platform === 'win32' && api.pid) {
      await new Promise(resolve => execFile('taskkill', ['/pid', String(api.pid), '/t', '/f'], resolve))
    } else {
      // Maven and the server it runs are one group. The server may be busy with a last request, and needs the database for it.
      const group = signal => { try { return process.kill(-api.pid, signal) } catch { return false } }
      group('SIGTERM')
      for (const until = Date.now() + 10_000; group(0) && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 50))
      group('SIGKILL')
    }
  }
  // Ctrl+C reaches the database directly. The library would wait forever for one that has already closed.
  if (database.process?.exitCode === null) await Promise.race([database.stop().catch(() => {}), new Promise(resolve => setTimeout(resolve, 10_000))])
}

// The database library ends everything at once, before the rest is closed, so it does not get a say.
process.removeAllListeners('exit')
// SIGHUP is what closing the window sends.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.removeAllListeners(signal)
  process.on(signal, () => { void stop().then(() => process.exit(0)) })
}
process.on('message', message => { if (message === 'stop') void stop().then(() => process.exit(0)) })

try {
  if (!(await isInitialized())) {
    console.log('Making a place for your chats. They stay on this computer.')
    await database.initialise()
  }
  await database.start().catch(() => { throw new Error('The place where your chats are kept did not open. Your chats are safe. Restart your computer, then start chomiii again.') })
  // What the parts say is for whoever has to find a problem, not for the owner's window.
  const log = openSync(logPath, 'w', 0o600), stdio = ['ignore', log, log]
  if (shared) await writeFile(accountsPath, '')
  const env = { ...process.env, SPRING_PROFILES_ACTIVE: 'local', SERVER_PORT: String(apiPort), SERVER_ADDRESS: '127.0.0.1',
    CHOMIII_DB_URL: `jdbc:postgresql://127.0.0.1:${dbPort}/postgres`,
    CHOMIII_DB_USER: 'chomiii', CHOMIII_DB_PASSWORD: password, CHOMIII_PUBLIC_ORIGIN: home ? `${origin},${homePage}` : origin,
    CHOMIII_ACCOUNTS_REQUIRED: String(existsSync(accountsPath)) }
  api = windows
    ? spawn('cmd.exe', ['/d', '/c', 'mvnw.cmd', '-Dmaven.test.skip=true', 'spring-boot:run'], { cwd: backend, env, stdio })
    : spawn('./mvnw', ['-Dmaven.test.skip=true', 'spring-boot:run'], { cwd: backend, env, stdio, detached: true })
  api.on('error', error => { api.startError = error })
  await waitFor(`http://127.0.0.1:${apiPort}/api/health`, api, 'Backend', 360)
  const vite = args => spawn(process.execPath, [path.join(frontend, 'node_modules', 'vite', 'bin', 'vite.js'), ...args],
    { cwd: frontend, env: { ...process.env, BACKEND_URL: `http://127.0.0.1:${apiPort}` }, stdio })
  // Other devices get the finished page. The one for developers shows more of this computer than they need.
  if (home && await new Promise(resolve => vite(['build']).on('exit', resolve)) !== 0) throw new Error(`The page could not be made. The reason is in ${logPath}`)
  ui = vite([...home ? ['preview', '--host', '0.0.0.0'] : ['--host', '127.0.0.1'], '--port', String(uiPort), '--strictPort'])
  ui.on('error', error => { ui.startError = error })
  await waitFor(origin, ui, 'Frontend')
  console.log(`\nchomiii is ready at ${origin}/\nKeep this window open while you use it. Close it to stop.\n`)
  if (shared) console.log(forDevices)
  // Your own half: the browser, files, logins and model key. The app works without it, but its bots do not.
  if (await access(path.join(computer, 'node_modules')).then(() => true, () => false)) {
    mine = spawn(process.execPath, ['src/main.ts', `http://127.0.0.1:${apiPort}`], { cwd: computer, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: { ...process.env, CHOMIII_APP_URL: origin, CHOMIII_COMPUTER_DATA: process.env.CHOMIII_COMPUTER_DATA ?? path.join(localData, 'computer') } })
    // The first page to show: the one that connects this computer, or the app when that was done before.
    mine.once('message', ({ page }) => {
      if (page) console.log(`One more click: connect this computer on the page that opens. If none opens, go to:\n${origin}/${page}\n`)
      openPage(`${origin}/${page}`)
    })
    mine.on('error', error => console.error('Your computer half could not start:', error.message))
    mine.on('exit', code => { if (!stopping) console.error(`Your computer half stopped (code ${code}). The app still works. Start it again with: npm start, in computer/`) })
  } else {
    console.log('To give chomiii a browser, run "npm ci" in computer/ and start again.')
    openPage(`${origin}/`)
  }
  setInterval(() => {
    if (!stopping && (api.exitCode !== null || ui.exitCode !== null)) {
      console.error(`A part of chomiii stopped, so everything is closing. The reason is in ${logPath}`)
      void stop().then(() => process.exit(1))
    }
  }, 3000)
} catch (error) {
  console.error('\nchomiii could not start:', error.message)
  await stop()
  process.exitCode = 1
}
