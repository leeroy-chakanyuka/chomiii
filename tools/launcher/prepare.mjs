// Gets everything chomiii needs and then starts it. Safe to run every time: what is there already is left alone.
// Only Node's own parts are used here, because nothing is installed yet.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { dataFolder } from './places.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const tools = path.join(dataFolder, 'tools')
const windows = process.platform === 'win32', mac = process.platform === 'darwin'
// Some parts run "node" while they install. The one fetched for chomiii is not on the owner's path.
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`

/** Runs something and shows what it said only when it goes wrong. */
function quietly(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { said = (said + chunk).slice(-4000) })
    child.on('error', reject)
    child.on('exit', code => code === 0 ? resolve(said) : reject(new Error(said.trim() || `It stopped with code ${code}.`)))
  })
}

// ---- the parts of chomiii itself ----

const npm = [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), path.join(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')].find(existsSync)

// Two parts come in a version per kind of computer. npm leaves those out without a word when the download fails.
const WORKS = { 'tools/launcher': "require('node:fs').readdirSync('node_modules/@embedded-postgres')[0] || process.exit(1)", frontend: "import('rollup')" }

async function parts(folder) {
  const at = path.join(root, folder), stamp = path.join(at, 'node_modules', '.chomiii')
  const wanted = createHash('sha256').update(readFileSync(path.join(at, 'package-lock.json'))).digest('hex')
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return
  // A newer chomiii can need newer parts, so having some is not enough.
  if (npm) await quietly(process.execPath, [npm, 'ci', '--no-audit', '--no-fund'], { cwd: at })
  else await quietly('npm', ['ci', '--no-audit', '--no-fund'], { cwd: at, shell: windows })
  if (WORKS[folder]) await quietly(process.execPath, ['-e', WORKS[folder]], { cwd: at }).catch(() => { throw new Error('A part of chomiii could not be fetched.') })
  writeFileSync(stamp, wanted)
}

// ---- Java ----

function javaAt(home) {
  try {
    const said = execFileSync(path.join(home, 'bin', windows ? 'javac.exe' : 'javac'), ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return Number(/javac (\d+)/.exec(said)?.[1]) >= 21 ? home : undefined
  } catch { return undefined }
}

/** Asking a Mac without Java for "javac" opens a window, so Macs are asked another way. */
function javaHere() {
  try {
    if (mac) return javaAt(execFileSync('/usr/libexec/java_home', ['-v', '21+'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
    const first = execFileSync(windows ? 'where' : 'which', ['javac'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)[0]
    const said = execFileSync(first, ['-J-XshowSettings:properties', '-version'], { encoding: 'utf8', stdio: 'pipe' })
    return javaAt(/java\.home = (.*)/.exec(said)?.[1]?.trim() ?? path.dirname(path.dirname(first)))
  } catch { return undefined }
}

async function java() {
  const own = path.join(tools, 'java'), home = mac ? path.join(own, 'Contents', 'Home') : own
  const known = (process.env.JAVA_HOME && javaAt(process.env.JAVA_HOME)) || javaHere() || javaAt(home)
  if (known) return known
  console.log('Getting Java, which chomiii runs on. This happens once.')
  const system = windows ? 'windows' : mac ? 'mac' : 'linux', chip = process.arch === 'arm64' ? 'aarch64' : 'x64'
  const response = await fetch(`https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=${chip}&image_type=jdk&os=${system}&vendor=eclipse`)
  if (!response.ok) throw new Error('Java could not be fetched just now. Try again in a minute.')
  const { link, checksum, name } = (await response.json())[0].binary.package
  mkdirSync(tools, { recursive: true })
  const file = path.join(tools, name), fresh = path.join(tools, 'java-new')
  await pipeline(Readable.fromWeb((await fetch(link)).body), createWriteStream(file))
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== checksum) { rmSync(file); throw new Error('The Java download was damaged. Start chomiii again.') }
  rmSync(fresh, { recursive: true, force: true })
  mkdirSync(fresh)
  // Windows has had tar since 2018, and it opens zip files too.
  await quietly(windows ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', file, '-C', fresh])
  rmSync(own, { recursive: true, force: true })
  renameSync(path.join(fresh, readdirSync(fresh)[0]), own)
  rmSync(fresh, { recursive: true })
  rmSync(file)
  if (!javaAt(home)) throw new Error('Java was fetched but does not work on this computer.')
  return home
}

// ---- a browser for chomiii to work in ----

const BROWSERS = mac ? ['/Applications/Google Chrome.app', '/Applications/Microsoft Edge.app'] : ['/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge']
async function browser() {
  // Every Windows has Edge.
  if (windows || process.env.CHOMIII_BROWSER_PATH || BROWSERS.some(existsSync)) return
  await quietly(process.execPath, [path.join(root, 'computer/node_modules/playwright-core/cli.js'), 'install', 'chromium'])
}

try {
  const first = !existsSync(path.join(root, 'computer/node_modules/.chomiii'))
  console.log(first ? 'Setting up chomiii. The first time takes a few minutes. You can leave this window alone.' : 'Starting chomiii.')
  const [home] = await Promise.all([java(), parts('tools/launcher'), parts('frontend'), parts('computer')])
  await browser()
  // Unpacking a zip file can lose the mark that says this may be run.
  if (!windows) chmodSync(path.join(root, 'backend/mvnw'), 0o755)
  process.env.JAVA_HOME = home
  process.env.PATH = `${path.join(home, 'bin')}${path.delimiter}${process.env.PATH}`
} catch (error) {
  console.error(`\nchomiii could not get everything it needs.\n${error.message}\n\nCheck your internet connection and start chomiii again. It carries on where it stopped.`)
  process.exit(1)
}
await import('./start.mjs').catch(error => { console.error(`\nchomiii could not start: ${error.message}`); process.exitCode = 1 })
