import { expect, test } from '@playwright/test'

const deck = '# First\n\nAn edit to keep.\n\n---\n\n# Second\n\n---\n\n# Third'

test('shows SlideDash branding and sharing metadata', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('SlideDash')
  await expect(page.getByRole('banner').getByRole('heading', { name: 'SlideDash' })).toBeVisible()
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/slidedash.svg')
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'SlideDash')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://slidedash.novaloom.workers.dev/')
  expect((await page.request.get('/slidedash.svg')).ok()).toBe(true)
})

for (const nativeFullscreen of [true, false]) {
  test(`preview playback with native fullscreen ${nativeFullscreen ? 'available' : 'unavailable'}`, async ({ page }) => {
    if (!nativeFullscreen) {
      await page.setViewportSize({ width: 390, height: 520 })
      await page.addInitScript(() => {
        Object.defineProperty(document, 'fullscreenEnabled', { value: false })
      })
    }
    await page.goto('/')
    const editor = page.getByRole('textbox', { name: 'Markdown' })
    const preview = page.getByRole('button', { name: 'Preview', exact: true })
    const playback = page.getByRole('dialog', { name: 'Fullscreen slide preview' })
    await editor.fill('')
    await expect(preview).toBeDisabled()
    await editor.fill(deck)
    await page.getByRole('button', { name: 'Slide 2', exact: true }).click()
    await preview.click()

    await expect(playback.getByRole('heading', { name: 'Second' })).toBeVisible()
    await expect(page.getByRole('banner')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Slides' })).toHaveCount(0)
    if (nativeFullscreen) {
      await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className)).toBe('playback-screen')
    } else {
      expect(await playback.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 520 })
    }

    await page.keyboard.press('ArrowRight')
    const next = playback.getByRole('button', { name: 'Next slide' })
    await expect(next).toBeDisabled()
    await page.keyboard.press('ArrowRight')
    await expect(playback.getByRole('heading', { name: 'Third' })).toBeVisible()
    const previous = playback.getByRole('button', { name: 'Previous slide' })
    await previous.click()
    await previous.click()
    await expect(previous).toBeDisabled()
    await expect(playback.getByText('An edit to keep.')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(playback).toBeHidden()
    await expect(preview).toBeFocused()
    await expect(editor).toHaveValue(deck)
    await expect(page.getByRole('button', { name: 'Slide 1', exact: true })).toHaveAttribute('aria-pressed', 'true')

    await preview.click()
    await playback.getByRole('button', { name: 'Next slide' }).click()
    await playback.getByRole('button', { name: 'Exit fullscreen' }).click()
    await expect(playback).toBeHidden()
    await expect(preview).toBeFocused()
    await expect(page.getByRole('button', { name: 'Slide 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  })
}
