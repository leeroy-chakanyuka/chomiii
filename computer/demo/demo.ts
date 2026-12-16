// Try the sick day with nothing to set up: no model key, no Google, no real shop.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { startWorld } from './world.ts'

const zone = process.env.CHOMIII_TIMEZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone
const data = process.env.CHOMIII_COMPUTER_DATA ?? path.join(tmpdir(), 'chomiii-demo')
if (process.argv.includes('--fresh')) rmSync(data, { recursive: true, force: true })
// Spending permission is tied to the exact shop origin, including its port.
mkdirSync(data, { recursive: true })
const portFile = path.join(data, 'demo-port')
const world = await startWorld(zone, existsSync(portFile) ? Number(readFileSync(portFile, 'utf8')) : 0)
writeFileSync(portFile, new URL(world.url).port)
Object.assign(process.env, { CHOMIII_COMPUTER_DATA: data, CHOMIII_COMPUTER_NAME: 'Pretend computer', CHOMIII_ALLOW_PRIVATE_NETWORK: '1',
  CHOMIII_MODEL: 'pretend-model', CHOMIII_MODEL_URL: `${world.url}/v1`, CHOMIII_GOOGLE_API: world.url, CHOMIII_GOOGLE_TOKEN: `${world.url}/token`,
  CHOMIII_GMAIL_API: world.url, CHOMIII_WHATSAPP_WEB: world.chat, CHOMIII_DEMO_SHOP: new URL(world.shop).host })

// Load settings only after the pretend services have their local addresses.
const { Store } = await import('../src/config.ts')
new Store(data).save({ google: { clientId: 'pretend', clientSecret: 'pretend', refreshToken: 'pretend', email: 'you@example.com' } })
console.log('\nThis is the pretend demo. The calendar, email, shop, chat and model are all made up, and nothing leaves this computer.')
console.log('Once connected, say:  Hey chomiii, feeling bad today. Check my calendar and move around what you can.\n')
await import('../src/main.ts')
