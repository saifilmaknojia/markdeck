import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Markdown' })
const saved = (page: Page) => expect(page.getByText('Draft saved in this browser.', { exact: true })).toBeVisible()
const preview = (page: Page) => page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })

test('refresh recovers text, theme, selected slide, editor mode and image bytes without refetching', async ({ page }) => {
  await page.goto('/')
  const source = '# Recovery\n\n---\n\n## Photo\n\n![Saved image](photo.png)\n\n---\n\n![Remote image](https://images.example/photo.png)'
  await editor(page).fill(source)
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  let remoteRequests = 0
  await page.route('https://images.example/**', route => {
    remoteRequests++
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') })
  })
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await page.getByRole('button', { name: 'Load linked image', exact: true }).click()
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  await page.getByRole('button', { name: /Midnight/ }).click()
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  await page.getByRole('button', { name: 'Use dark mode' }).click()
  await page.getByRole('button', { name: 'Slide 2', exact: true }).click()
  await saved(page)
  await page.reload()
  await expect(editor(page)).toHaveValue(source)
  await expect(page.getByRole('button', { name: 'Slide 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Use light mode' })).toBeVisible()
  await expect(preview(page).locator('.slide')).toHaveCSS('background-color', 'rgb(20, 26, 50)')
  await expect(preview(page).getByRole('img', { name: 'Saved image' })).toBeVisible()
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Midnight', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const zip = await JSZip.loadAsync(await readFile((await (await download).path())!))
  expect(await zip.file('ppt/slides/slide2.xml')!.async('string')).toContain('descr="Saved image"')
  expect(await zip.file('ppt/slides/slide3.xml')!.async('string')).toContain('descr="Remote image"')
  expect(remoteRequests).toBe(1)
})

for (const alreadySaved of [false, true]) {
  test(`saved status waits for slow image loading, previously saved: ${alreadySaved}`, async ({ page }) => {
    await page.goto('/')
    let release!: () => void
    const response = new Promise<void>(resolve => { release = resolve })
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    await page.route('https://images.example/slow.png', async route => {
      await response
      await route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') })
    })
    await editor(page).fill('# Image loading\n\n![Slow](https://images.example/slow.png)')
    if (alreadySaved) await saved(page)
    await page.getByRole('button', { name: 'Load linked image', exact: true }).click()
    try {
      await expect(page.getByText('Loading images… Draft not saved yet.', { exact: true })).toBeVisible()
      await expect(page.getByText('Draft saved in this browser.', { exact: true })).toHaveCount(0)
    } finally { release() }
    await saved(page)
    await expect(preview(page).getByRole('img', { name: 'Slow' })).toBeVisible()
    await page.reload()
    await expect(preview(page).getByRole('img', { name: 'Slow' })).toBeVisible()
  })
}

test('the editor mounts and recovers on an actual non-localhost HTTP origin', async ({ page }) => {
  await page.route('http://slidedash.test/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ path: resolve('dist', path === '/' ? 'index.html' : path.slice(1)) })
  })
  await page.goto('http://slidedash.test/')
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false)
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('undefined')
  await editor(page).fill('# HTTP origin draft')
  await saved(page)
  await page.reload()
  await expect(editor(page)).toHaveValue('# HTTP origin draft')
})


for (const withoutLocks of [false, true]) {
  test(`tabs, duplicated images and Start fresh stay independent, without locks: ${withoutLocks}`, async ({ page, context }) => {
    if (withoutLocks) await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
    await page.goto('/')
    const source = '# Original tab\n\n![Photo](photo.png)'
    await editor(page).fill(source)
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 2
      canvas.getContext('2d')!.fillRect(0, 0, 2, 2)
      return canvas.toDataURL().split(',')[1]
    })
    await page.locator('input[type=file][multiple]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await saved(page)
    const other = await context.newPage()
    await other.goto('/')
    await expect(editor(other)).toHaveValue(/^# Field notes/)
    await editor(other).fill('# Other tab')
    await saved(other)
    const popup = page.waitForEvent('popup')
    await page.evaluate(() => window.open('/', '_blank'))
    const duplicate = await popup
    await expect(editor(duplicate)).toHaveValue(source)
    await expect(preview(duplicate).getByRole('img', { name: 'Photo' })).toBeVisible()
    await editor(duplicate).fill('# Independent copy\n\n![Photo](photo.png)')
    const replacement = await duplicate.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    await duplicate.locator('input[type=file][multiple]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(replacement, 'base64') })
    await saved(duplicate)
    await page.reload()
    await expect(preview(page).getByRole('img', { name: 'Photo' })).toHaveAttribute('src', 'data:image/png;base64,' + png)
    page.once('dialog', dialog => dialog.dismiss())
    await page.getByRole('button', { name: 'Start fresh', exact: true }).click()
    await expect(editor(page)).toHaveValue(source)
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Start fresh', exact: true }).click()
    await expect(editor(page)).toHaveValue(/^# Field notes/)
    await page.reload()
    await expect(editor(page)).toHaveValue(/^# Field notes/)
    await other.reload()
    await duplicate.reload()
    await expect(editor(other)).toHaveValue('# Other tab')
    await expect(editor(duplicate)).toHaveValue('# Independent copy\n\n![Photo](photo.png)')
    await expect(preview(duplicate).getByRole('img', { name: 'Photo' })).toHaveAttribute('src', 'data:image/png;base64,' + replacement)
    await expect(page.getByRole('button', { name: 'Drafts', exact: true })).toHaveCount(0)
  })
}

test('untouched sample is not saved and immediate force refresh preserves the latest edit', async ({ page }) => {
  await page.goto('/')
  await expect(editor(page)).toHaveValue(/^# Field notes/)
  expect(await page.evaluate(() => sessionStorage.getItem('slidedash:tab-draft'))).toBeNull()
  await editor(page).fill('# Latest keystroke')
  // Disable the HTTP cache too: force refresh must not clear the draft.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await page.reload()
  await expect(editor(page)).toHaveValue('# Latest keystroke')
})

test('import clears prior attachments and does not recover an older image with the same filename', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Old deck\n\n![Old](same.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'same.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  page.on('dialog', dialog => dialog.accept())
  const imported = '# Imported deck\n\n![New](same.png)'
  await page.locator('input[type=file][accept=".md"]').setInputFiles({ name: 'new.md', mimeType: 'text/markdown', buffer: Buffer.from(imported) })
  await saved(page)
  await page.reload()
  await expect(editor(page)).toHaveValue(imported)
  await expect(page.locator('.filename')).toHaveText('new.md')
  await expect(preview(page).getByRole('img')).toHaveCount(0)
  await expect(preview(page)).toContainText('New')
})

test('blocked session storage leaves the editor usable and never claims a save', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (...args) {
      if (this === sessionStorage) throw new DOMException('Blocked', 'SecurityError')
      return set.apply(this, args)
    }
  })
  await page.goto('/')
  await expect(page.getByText('Draft recovery is unavailable in this browser.')).toBeVisible()
  await editor(page).fill('# Still editable')
  await expect(editor(page)).toHaveValue('# Still editable')
  await expect(page.getByText('Draft saved in this browser.', { exact: true })).toHaveCount(0)
})

test('image storage failure still recovers text and warns about missing images', async ({ page }) => {
  await page.addInitScript(() => { indexedDB.open = () => { throw new DOMException('Blocked', 'SecurityError') } })
  await page.goto('/')
  await editor(page).fill('# Text survives')
  await expect(page.getByText(/Draft not saved\. Browser storage/)).toBeVisible()
  await page.reload()
  await expect(editor(page)).toHaveValue('# Text survives')
  await expect(page.getByText(/Some images could not be restored/)).toBeVisible()
})

test('an existing draft still opens when session storage becomes read-only', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Recover the saved text')
  await saved(page)
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (...args) {
      if (this === sessionStorage) throw new DOMException('Full', 'QuotaExceededError')
      return set.apply(this, args)
    }
  })
  await page.reload()
  await expect(editor(page)).toHaveValue('# Recover the saved text')
  await expect(page.getByText('Draft recovery is unavailable in this browser.')).toBeVisible()
  await editor(page).fill('# Editing still works')
  await expect(editor(page)).toHaveValue('# Editing still works')
})

test('failed text checkpoint leaves the last saved text and images recoverable', async ({ page }) => {
  await page.goto('/')
  const source = '# Saved text\n\n![Retained](picture.png)'
  await editor(page).fill(source)
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  await page.reload()
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (...args) {
      if (args[0] === 'slidedash:tab-draft') throw new DOMException('Full', 'QuotaExceededError')
      return set.apply(this, args)
    }
  })
  await editor(page).fill('# Cannot save this edit')
  await expect(page.getByText(/Draft not saved\. Browser storage/)).toBeVisible()
  await page.reload()
  await expect(editor(page)).toHaveValue(source)
  await expect(preview(page).getByRole('img', { name: 'Retained' })).toBeVisible()
})

test('failed image persistence keeps new text without falling back to old image bytes', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Before\n\n![Photo](photo.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('Full', 'QuotaExceededError') } })
  const changed = '# Latest text\n\n![Replacement](photo.png)'
  await editor(page).fill(changed)
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByText(/Draft not saved\. Browser storage/)).toBeVisible()
  await page.reload()
  await expect(editor(page)).toHaveValue(changed)
  await expect(preview(page).getByRole('img')).toHaveCount(0)
  await expect(page.getByText(/Some images could not be restored/)).toBeVisible()
})

test('text edits reuse saved image bytes across refresh', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Before')
  await saved(page)
  const version = await page.evaluate(() => JSON.parse(sessionStorage.getItem('slidedash:tab-draft')!).imageVersion)
  await page.reload()
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new Error('Text must not rewrite images') } })
  await editor(page).fill('# After')
  await saved(page)
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('slidedash:tab-draft')!).imageVersion)).toBe(version)
  await page.reload()
  await expect(editor(page)).toHaveValue('# After')
})

for (const malformed of ['{', '{"version":999}']) {
  test(`invalid checkpoint does not disable writable storage: ${malformed}`, async ({ page }) => {
    await page.addInitScript(raw => {
      if (!sessionStorage.getItem('slidedash:tab-draft')) sessionStorage.setItem('slidedash:tab-draft', raw)
    }, malformed)
    await page.goto('/')
    await editor(page).fill('# Replaced invalid checkpoint')
    await saved(page)
    await page.reload()
    await expect(editor(page)).toHaveValue('# Replaced invalid checkpoint')
  })
}

test('temporary image recovery failure preserves the snapshot through text edits', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Saved images\n\n![Retained](retained.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'retained.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  const version = await page.evaluate(() => JSON.parse(sessionStorage.getItem('slidedash:tab-draft')!).imageVersion)
  await page.evaluate(() => sessionStorage.setItem('fail-image-recovery-once', 'true'))
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fail-image-recovery-once')) {
      sessionStorage.removeItem('fail-image-recovery-once')
      indexedDB.open = () => { throw new DOMException('Temporarily unavailable', 'SecurityError') }
    }
  })
  await page.reload()
  await expect(page.getByText(/Some images could not be restored/)).toBeVisible()
  const edited = '# Latest text\n\n![Retained](retained.png)'
  await editor(page).fill(edited)
  await expect(page.getByText(/Draft not saved\. Browser storage/)).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('slidedash:tab-draft')!).imageVersion)).toBe(version)
  await page.reload()
  await expect(editor(page)).toHaveValue(edited)
  await expect(preview(page).getByRole('img', { name: 'Retained' })).toBeVisible()
})
