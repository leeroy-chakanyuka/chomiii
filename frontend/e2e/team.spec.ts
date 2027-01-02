import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { devices, expect, test, type Page } from '@playwright/test'

/**
 * The whole product in one go: the real web app, the real Java server and a real
 * computer. Only the outside world is made up (see computer/demo): the calendar,
 * email, shop, chat app and model. Needs `npm install` in `computer/`.
 */
const computerFolder = path.resolve(import.meta.dirname, '../../computer')
const server = process.env.BACKEND_URL ?? 'http://localhost:8080'
let running: ChildProcess[] = []

/** Starts a computer and waits for its code. The same folder is the same computer. */
async function startComputer(folder: string): Promise<{ stop: () => Promise<void>; code: Promise<string> }> {
  const child = spawn(process.execPath, ['demo/demo.ts', server], {
    cwd: computerFolder, env: { ...process.env, CHOMIII_COMPUTER_DATA: folder, CHOMIII_TIMEZONE: 'Africa/Johannesburg' } })
  running.push(child)
  let output = ''
  const code = new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString()
      const found = /Code:\s+([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(output)
      if (found) resolve(found[1])
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('exit', () => reject(new Error(`The computer stopped:\n${output}`)))
  })
  code.catch(() => {})
  return { code, stop: () => new Promise(resolve => { child.on('exit', () => resolve()); child.kill('SIGKILL') }) }
}

async function connect(page: Page, code: string) {
  await page.goto(`/#/pair/${code}`)
  await page.getByRole('button', { name: 'Connect this computer' }).click()
  // Settings is a page of its own. It says the computer is on, and a link leads back to the chats.
  await expect(page.getByText('Pretend computer is on')).toBeVisible()
  // On a phone a section is a page behind the page of all settings.
  const all = page.getByRole('link', { name: 'All settings' })
  if (await all.isVisible()) await all.click()
  await page.getByRole('link', { name: 'Back to chats' }).click()
  await expect(page.getByRole('navigation', { name: 'Settings' })).toHaveCount(0)
}

async function say(page: Page, words: string) {
  await page.getByLabel('Message', { exact: true }).fill(words)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

test.afterEach(() => {
  for (const child of running) child.kill('SIGKILL')
  running = []
})
test.setTimeout(120_000)

const chats = (page: Page) => page.getByRole('navigation', { name: 'Chats' })

test('a bad day: one round of questions, then everything is done', async ({ page }) => {
  const computer = await startComputer(mkdtempSync(path.join(tmpdir(), 'chomiii-e2e-')))
  await connect(page, await computer.code)
  await expect(page.getByRole('heading', { name: 'What can I do for you?' })).toBeVisible()
  await say(page, 'Hey chomiii, feeling bad today. Check my calendar and move around what you can.')

  // The first message makes the chat, and gives it its title.
  await expect(page).toHaveURL(/#\/t\//)
  await expect(chats(page).getByRole('link', { name: /^Hey chomiii, feeling bad today/ })).toHaveAttribute('aria-current', 'page')

  // Everything is asked at once, and nothing has gone out yet.
  await expect(page.getByRole('button', { name: 'Yes to all 4' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('WhatsApp Sam')).toBeVisible()
  await expect(page.getByText('Messaging Sam on WhatsApp')).toHaveCount(0)

  // A typed yes settles everything except what costs money.
  await say(page, 'yes')
  await expect(page.getByText('You said yes')).toHaveCount(4)
  await expect(page.getByText(/ordered your usual/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Yes, buy it' }).click()

  await page.getByRole('button', { name: 'Watch' }).click()
  await expect(page.locator('.screen img')).toBeVisible()
  await page.getByRole('button', { name: /^Close/ }).click()
  await expect(page.getByText(/ordered your usual \(R189\.00/).last()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/board review with Mandla is still on/).last()).toBeVisible()
  // The page chomiii picked to show stands in the chat, at a size that can be read.
  await expect(page.getByRole('figure', { name: /The order went through/ })).toBeVisible()
  // What was done folds to one line that counts it. Opened, each thing has its mark.
  await page.getByRole('button', { name: /^\d+ steps, 5 with your yes$/ }).click()
  for (const step of ['Moved “Catch-up with Priya”', 'Emailed Priya', 'Cancelled “Coffee with Sam”', 'Messaged Sam on WhatsApp', 'Paid for butter chicken with garlic naan']) {
    await expect(page.getByRole('listitem').filter({ hasText: step }).locator('> [data-state]')).toHaveAttribute('data-state', 'done')
  }
})

test('every chat is its own, and can be renamed and deleted', async ({ page }) => {
  const computer = await startComputer(mkdtempSync(path.join(tmpdir(), 'chomiii-e2e-')))
  await connect(page, await computer.code)
  await say(page, 'Tell me about kettles')
  await expect(chats(page).getByRole('link', { name: /Tell me about kettles/ })).toBeVisible()
  // The answer stands in the chat. (On a phone the list shows its first words too, so the text is on the page twice.)
  await expect(page.getByRole('log').getByText(/only know one trick/)).toBeVisible({ timeout: 60_000 })
  await page.getByRole('link', { name: 'New chat' }).click()
  await say(page, 'Plan a trip')
  await expect(chats(page).getByRole('link', { name: /Plan a trip/ })).toBeVisible()
  await expect(page.getByRole('log').getByText('Tell me about kettles')).toHaveCount(0)

  await page.getByRole('button', { name: 'Rename or delete “Plan a trip”' }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await page.getByLabel('New name for this chat').fill('Durban')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(chats(page).getByRole('link', { name: /Durban/ })).toBeVisible()

  await page.getByRole('button', { name: 'Rename or delete “Tell me about kettles”' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('group', { name: 'Delete “Tell me about kettles”?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(chats(page).getByRole('link', { name: /kettles/ })).toHaveCount(0)
  await page.reload()
  await expect(chats(page).getByRole('link', { name: /Durban/ })).toBeVisible()
  await expect(chats(page).getByRole('link', { name: /kettles/ })).toHaveCount(0)
})

test('the computer dies in the middle and picks up where it was', async ({ browser }) => {
  const { viewport, userAgent, isMobile, hasTouch } = devices['iPhone 14']
  const context = await browser.newContext({ viewport, userAgent, isMobile, hasTouch })
  const page = await context.newPage()
  const folder = mkdtempSync(path.join(tmpdir(), 'chomiii-e2e-'))
  const before = await startComputer(folder)
  await connect(page, await before.code)
  await say(page, 'Hey chomiii, feeling bad today.')
  const all = page.getByRole('button', { name: 'Yes to all 4' })
  await expect(all).toBeInViewport({ timeout: 60_000 })
  await before.stop()
  // The questions have only just come up. A press in that first moment is not taken, so that a finger already
  // on its way does not say yes to something it has not seen. A person reads first: so does this.
  await page.waitForTimeout(800)
  await all.click()
  // Buying has its own yes. It opens once the others are ticked off, and wakes a moment after that.
  await page.getByRole('button', { name: 'Yes, buy it' }).click()
  await startComputer(folder)
  await expect(page.getByText(/ordered your usual \(R189\.00/).last()).toBeVisible({ timeout: 80_000 })
  await context.close()
})
