import { expect, test } from '@playwright/test'

test('says so, without crashing, when nothing answers behind the proxy', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'chomiii' })).toBeVisible()
  await expect(page.getByRole('status')).not.toHaveText('Opening…')
})

test('explains a broken answer and opens by itself once the server is back', async ({ page }) => {
  let broken = true
  // Intercepted in the browser, before the proxy.
  await page.route('**/api/account', route => route.fulfill(broken
    ? { status: 200, contentType: 'text/html', body: '<h1>Waking up</h1>' }
    : { status: 200, contentType: 'application/json', body: '{"required":true,"signups":"code","email":null}' }))

  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('not answering properly yet')
  broken = false
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})
