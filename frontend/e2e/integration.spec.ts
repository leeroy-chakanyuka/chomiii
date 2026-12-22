import { expect, test, type Page } from '@playwright/test'

/**
 * Real frontend-to-backend integration: requires the Java backend
 * (and its PostgreSQL) actually running at the configured backend origin.
 * There is no skip gate: without a healthy backend this suite fails loudly,
 * which is the point. Run with `npm run test:browser:integration`.
 */
async function openMemories(page: Page) {
  await page.goto('/#/settings/memories')
}

test('opens against a real running healthy chomiii backend', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'chomiii' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a browser can save, correct and delete its memories', async ({ page, browser }) => {
  await openMemories(page)
  await expect(page.getByText('Nothing yet.')).toBeVisible()
  await page.getByLabel('What should chomiii remember?').fill('My usual groceries are oats and milk.')
  await page.getByRole('button', { name: 'Remember this' }).click()
  await expect(page.getByText('My usual groceries are oats and milk.')).toBeVisible()

  const other = await browser.newContext()
  try {
    const otherPage = await other.newPage()
    await openMemories(otherPage)
    await expect(otherPage.getByText('Nothing yet.')).toBeVisible()
    await expect(otherPage.getByText('My usual groceries are oats and milk.')).toHaveCount(0)
  } finally {
    await other.close()
  }

  await page.getByRole('button', { name: /^Change “/ }).click()
  await page.getByLabel('Change this memory').fill('My usual groceries are fruit.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('My usual groceries are fruit.')).toBeVisible()
  await page.reload()
  await openMemories(page)
  await expect(page.getByText('My usual groceries are fruit.')).toBeVisible()
  await page.getByRole('button', { name: /^Forget “/ }).click()
  await expect(page.getByText('Nothing yet.')).toBeVisible()
})
