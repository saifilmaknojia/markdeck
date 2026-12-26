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

test('separate and duplicated tabs keep independent drafts', async ({ page, context }) => {
  await page.goto('/')
  await editor(page).fill('# Original tab')
  await saved(page)
  const pointer = await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))
  const other = await context.newPage()
  await other.goto('/')
  await expect(editor(other)).not.toHaveValue('# Original tab')
  await editor(other).fill('# Other tab')
  await saved(other)
  const popup = page.waitForEvent('popup')
  await page.evaluate(() => window.open('/', '_blank'))
  const duplicate = await popup
  await expect(editor(duplicate)).toHaveValue('# Original tab')
  await editor(duplicate).fill('# Independent copy')
  await saved(duplicate)
  expect(await duplicate.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))).not.toBe(pointer)
  await page.reload()
  await other.reload()
  await duplicate.reload()
  await expect(editor(page)).toHaveValue('# Original tab')
  await expect(editor(other)).toHaveValue('# Other tab')
  await expect(editor(duplicate)).toHaveValue('# Independent copy')
})

test('closed drafts can be recovered and active drafts cannot be discarded from another tab', async ({ page, context }) => {
  await page.goto('/')
  await editor(page).fill('# Keep this deck')
  await saved(page)
  const other = await context.newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Drafts', exact: true }).click()
  const row = other.getByRole('dialog', { name: 'Drafts in this browser' }).getByRole('listitem').filter({ hasText: 'Keep this deck' })
  other.on('dialog', dialog => dialog.accept())
  await row.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(other.getByRole('alert')).toContainText('open in another tab')
  await page.close()
  await row.getByRole('button', { name: 'Recover', exact: true }).click()
  await expect(editor(other)).toHaveValue('# Keep this deck')
})

test('import replaces only this tab and discard does not resurrect the old draft', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Old draft\n\n![Old](same.png)')
  await saved(page)
  page.on('dialog', dialog => dialog.accept())
  await page.locator('input[type=file][accept=".md"]').setInputFiles({ name: 'import.md', mimeType: 'text/markdown', buffer: Buffer.from('# Imported file') })
  await saved(page)
  await page.reload()
  await expect(editor(page)).toHaveValue('# Imported file')
  await expect(page.locator('.filename')).toHaveText('import.md')
  await page.getByRole('button', { name: 'Drafts', exact: true }).click()
  await page.getByRole('button', { name: 'Discard current draft', exact: true }).click()
  await expect(editor(page)).toHaveValue(/^# Field notes/)
  await page.reload()
  await expect(editor(page)).not.toHaveValue('# Imported file')
  await page.getByRole('button', { name: 'Drafts', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Drafts in this browser' }).getByRole('listitem')).toHaveCount(0)
})

test('immediate refresh retains the latest text checkpoint', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('# Latest keystroke')
  await page.reload()
  await expect(editor(page)).toHaveValue('# Latest keystroke')
})

test('storage failures keep the editor usable and never claim that a draft was saved', async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => { throw new DOMException('Blocked', 'SecurityError') }
  })
  await page.goto('/')
  await expect(page.getByText('Draft recovery is unavailable in this browser.')).toBeVisible()
  await editor(page).fill('# Still editable')
  await expect(editor(page)).toHaveValue('# Still editable')
  await expect(page.getByRole('button', { name: 'Drafts', exact: true })).toBeDisabled()
})

test('quota errors are visible and do not replace current Markdown', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'images') throw new DOMException('Full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.goto('/')
  await editor(page).fill('# Keep my work')
  await expect(page.getByText(/Draft not saved/)).toBeVisible()
  await expect(editor(page)).toHaveValue('# Keep my work')
})

test('a failed import checkpoint never attaches the old image to the new file', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'images' && (window as unknown as { failDraftImages?: boolean }).failDraftImages) {
        throw new DOMException('Full', 'QuotaExceededError')
      }
      return put.apply(this, args)
    }
  })
  await page.goto('/')
  await editor(page).fill('# Old deck\n\n![Old image](same.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'same.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  await page.evaluate(() => { (window as unknown as { failDraftImages: boolean }).failDraftImages = true })
  page.on('dialog', dialog => dialog.accept())
  const imported = '# Imported deck\n\n![New image](same.png)'
  await page.locator('input[type=file][accept=".md"]').setInputFiles({ name: 'new.md', mimeType: 'text/markdown', buffer: Buffer.from(imported) })
  await expect(page.getByText(/Draft not saved/)).toBeVisible()
  await page.reload()
  await expect(editor(page)).toHaveValue(imported)
  await expect(preview(page).getByRole('img')).toHaveCount(0)
  await expect(preview(page)).toContainText('New image')
})

test('recovering a draft still in use opens an independent copy', async ({ page, context }) => {
  await page.goto('/')
  await editor(page).fill('# Live deck')
  await saved(page)
  const other = await context.newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Drafts', exact: true }).click()
  const row = other.getByRole('dialog', { name: 'Drafts in this browser' }).getByRole('listitem').filter({ hasText: 'Live deck' })
  await row.getByRole('button', { name: 'Recover', exact: true }).click()
  await expect(editor(other)).toHaveValue('# Live deck')
  await editor(other).fill('# Recovered copy')
  await saved(other)
  await page.reload()
  await expect(editor(page)).toHaveValue('# Live deck')
})

test('a draft removed from a stale list does not change the current tab pointer', async ({ page, context }) => {
  await page.goto('/')
  await editor(page).fill('# Stale draft')
  await saved(page)
  const id = await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))
  await page.close()
  const other = await context.newPage()
  await other.goto('/')
  await editor(other).fill('# Current deck')
  await saved(other)
  const pointer = await other.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))
  await other.getByRole('button', { name: 'Drafts', exact: true }).click()
  await other.evaluate(id => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('slidedash-drafts', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction(['drafts', 'images'], 'readwrite')
      tx.objectStore('drafts').delete(id!)
      tx.objectStore('images').delete(id!)
      tx.oncomplete = () => { open.result.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  }), id)
  const row = other.getByRole('dialog', { name: 'Drafts in this browser' }).getByRole('listitem').filter({ hasText: 'Stale draft' })
  await row.getByRole('button', { name: 'Recover', exact: true }).click()
  await expect(other.getByRole('alert')).toContainText('could not be recovered')
  expect(await other.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))).toBe(pointer)
  await other.reload()
  await expect(editor(other)).toHaveValue('# Current deck')
})

for (const blockedStorage of [false, true]) {
  test(`startup works without randomUUID, storage blocked: ${blockedStorage}`, async ({ page }) => {
    await page.addInitScript(blocked => {
      Object.defineProperty(crypto, 'randomUUID', { value: undefined })
      Object.defineProperty(navigator, 'locks', { value: undefined })
      if (blocked) indexedDB.open = () => { throw new DOMException('Blocked', 'SecurityError') }
    }, blockedStorage)
    await page.goto('/')
    await editor(page).fill('# HTTP-compatible editor')
    await expect(editor(page)).toHaveValue('# HTTP-compatible editor')
    if (!blockedStorage) {
      await saved(page)
      await page.reload()
      await expect(editor(page)).toHaveValue('# HTTP-compatible editor')
    }
  })
}

test('failed text save after recovery preserves existing image versions', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if ((window as unknown as { failText?: boolean }).failText && this.name === 'drafts' && args[0]?.version === 1) {
        throw new DOMException('Full', 'QuotaExceededError')
      }
      return put.apply(this, args)
    }
  })
  await page.goto('/')
  await editor(page).fill('# Before\n\n![Retained](picture.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  await page.reload()
  await page.evaluate(() => { (window as unknown as { failText: boolean }).failText = true })
  const source = '# Edited after recovery\n\n![Retained](picture.png)'
  await editor(page).fill(source)
  await expect(page.getByText(/Draft not saved/)).toBeVisible()
  await page.reload()
  await expect(editor(page)).toHaveValue(source)
  await expect(preview(page).getByRole('img', { name: 'Retained' })).toBeVisible()
})

test('without Web Locks, closed drafts can be discarded and expired owners fork safely', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await page.goto('/')
  await editor(page).fill('# Lease draft\n\n![Lease image](lease.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'lease.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await saved(page)
  const id = await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))
  const other = await context.newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Drafts', exact: true }).click()
  const dialog = other.getByRole('dialog', { name: 'Drafts in this browser' })
  other.on('dialog', d => d.accept())
  const row = dialog.getByRole('listitem').filter({ hasText: 'Lease draft' })
  await row.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(other.getByRole('alert')).toContainText('open in another tab')
  // Simulate a suspended tab whose ownership lease expired.
  await other.evaluate(id => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('slidedash-drafts', 1)
    open.onsuccess = () => {
      const tx = open.result.transaction('drafts', 'readwrite')
      const store = tx.objectStore('drafts')
      const get = store.get('ownership:' + id)
      get.onsuccess = () => store.put({ ...get.result, until: 0 })
      tx.oncomplete = () => { open.result.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  }), id)
  await row.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(row).toHaveCount(0)
  await editor(page).fill('# Preserved as a new copy\n\n![Lease image](lease.png)')
  await saved(page)
  expect(await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))).not.toBe(id)
  const storedImages = await page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const open = indexedDB.open('slidedash-drafts', 1)
    open.onsuccess = () => {
      const tx = open.result.transaction('images')
      const get = tx.objectStore('images').get(sessionStorage.getItem('slidedash:current-draft')!)
      get.onsuccess = () => resolve(get.result.entries.map((entry: [string, unknown]) => entry[0]))
      get.onerror = () => reject(get.error)
      tx.oncomplete = () => open.result.close()
    }
  }))
  expect(storedImages).toContain('local:lease.png')
  await page.close()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await other.getByRole('button', { name: 'Drafts', exact: true }).click()
  const copy = dialog.getByRole('listitem').filter({ hasText: 'Preserved as a new copy' })
  await copy.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(copy).toHaveCount(0)
})

test('failed discard restores the latest text checkpoint', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await page.goto('/')
  await editor(page).fill('# Saved original')
  await saved(page)
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'drafts' && value?.version === 1) throw new Error('Save unavailable')
      const result = put.call(this, value, key)
      if (this.name === 'drafts' && value?.deleted) this.transaction.abort()
      return result
    }
  })
  await editor(page).fill('# Latest checkpoint survives failed discard')
  await expect(page.getByText(/Draft not saved\. Browser storage/)).toBeVisible()
  const checkpoint = await page.evaluate(() => localStorage.getItem('slidedash:draft:' + sessionStorage.getItem('slidedash:current-draft')))
  await page.getByRole('button', { name: 'Drafts', exact: true }).click()
  page.on('dialog', d => d.accept())
  await page.getByRole('button', { name: 'Discard current draft', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('slidedash:draft:' + sessionStorage.getItem('slidedash:current-draft')))).toBe(checkpoint)
  await page.reload()
  await expect(editor(page)).toHaveValue('# Latest checkpoint survives failed discard')
})

for (const editAfterDiscard of [false, true]) {
  test(`without Web Locks, refresh after cross-tab discard preserves only new edits: ${editAfterDiscard}`, async ({ page, context }) => {
    await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
    await page.goto('/')
    await editor(page).fill('# Discarded original')
    await saved(page)
    const id = await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft')!)
    const other = await context.newPage()
    await other.goto('/')
    await other.evaluate(id => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('slidedash-drafts', 1)
      open.onsuccess = () => {
        const tx = open.result.transaction('drafts', 'readwrite')
        const store = tx.objectStore('drafts')
        const get = store.get('ownership:' + id)
        get.onsuccess = () => store.put({ ...get.result, until: 0 })
        tx.oncomplete = () => { open.result.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
    }), id)
    await other.getByRole('button', { name: 'Drafts', exact: true }).click()
    other.on('dialog', d => d.accept())
    const row = other.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Discarded original' })
    await row.getByRole('button', { name: 'Discard', exact: true }).click()
    await expect(row).toHaveCount(0)
    if (editAfterDiscard) {
      // Never deliver ownership reads: refresh interrupts the asynchronous save
      // before it can notice deletion or persist this edit in IndexedDB.
      await page.evaluate(() => {
        const get = IDBObjectStore.prototype.get
        IDBObjectStore.prototype.get = function (key) {
          const result = get.call(this, key)
          if (this.name !== 'drafts' || !String(key).startsWith('ownership:')) return result
          return new Proxy(result, {
            get: (target, property) => Reflect.get(target, property, target),
            set: (target, property, value) => property === 'onsuccess' || Reflect.set(target, property, value, target),
          })
        }
      })
      await editor(page).fill('# New edits after discard')
    }
    await page.reload()
    await expect(editor(page)).toHaveValue(editAfterDiscard ? '# New edits after discard' : /^# Field notes/)
    await page.getByRole('button', { name: 'Drafts', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Discarded original' })).toHaveCount(0)
    if (editAfterDiscard) {
      await expect(page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'New edits after discard' }).first()).toBeVisible()
      expect(await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))).not.toBe(id)
    }
  })
}

test('without Web Locks, a closed owner remains discardable when asynchronous cleanup cannot run', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await page.goto('/')
  await editor(page).fill('# Interrupted close')
  await saved(page)
  const id = await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft')!)
  const other = await context.newPage()
  await other.goto('/')
  await other.evaluate(id => localStorage.setItem('slidedash:released-owner:' + id, 'previous-owner'), id)
  await other.getByRole('button', { name: 'Drafts', exact: true }).click()
  other.on('dialog', d => d.accept())
  const row = other.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Interrupted close' })
  await row.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(other.getByRole('alert')).toContainText('open in another tab')
  // Simulate teardown making the asynchronous release transaction unavailable.
  // The active owner's token must still be released synchronously on pagehide.
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[0] === 'drafts' && args[1] === 'readwrite') throw new Error('Closing document')
      return original.apply(this, args)
    }
  })
  await page.close()
  await row.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(row).toHaveCount(0)
  expect(await other.evaluate(id => localStorage.getItem('slidedash:released-owner:' + id), id)).toBeNull()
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

test('current-draft discard resets even when an awaited save changes its ID', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await page.goto('/')
  await editor(page).fill('# Pending discard')
  await saved(page)
  await page.getByRole('button', { name: 'Drafts', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Drafts in this browser' })
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  const id = await page.evaluate(() => sessionStorage.getItem('slidedash:current-draft'))
  await page.evaluate(id => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('slidedash-drafts', 1)
    open.onsuccess = () => {
      const tx = open.result.transaction(['drafts', 'images'], 'readwrite')
      tx.objectStore('drafts').put({ id: 'ownership:' + id, deleted: true })
      tx.objectStore('drafts').delete(id!)
      tx.objectStore('images').delete(id!)
      tx.oncomplete = () => { open.result.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  }), id)
  // Hold the save's ownership result. The lease probe itself can still run.
  await page.evaluate(id => {
    const state = window as unknown as { saveGateReady?: boolean, releaseSave?: () => void }
    const get = IDBObjectStore.prototype.get
    let held = false
    IDBObjectStore.prototype.get = function (key) {
      const result = get.call(this, key)
      if (held || this.name !== 'drafts' || key !== 'ownership:' + id || !this.transaction.objectStoreNames.contains('images')) return result
      held = true
      return new Proxy(result, {
        get: (target, property) => Reflect.get(target, property, target),
        set(target, property, value) {
          if (property === 'onsuccess') {
            target.onsuccess = () => {
              state.saveGateReady = true
              state.releaseSave = () => (value as () => void)()
            }
            return true
          }
          return Reflect.set(target, property, value, target)
        },
      })
    }
    window.dispatchEvent(new Event('focus'))
  }, id)
  await page.waitForFunction(() => (window as unknown as { saveGateReady?: boolean }).saveGateReady)
  page.on('dialog', d => d.accept())
  await dialog.getByRole('button', { name: 'Discard current draft', exact: true }).click()
  await page.evaluate(() => (window as unknown as { releaseSave: () => void }).releaseSave())
  await expect(dialog).toBeHidden()
  await expect(editor(page)).toHaveValue(/^# Field notes/)
  await page.getByRole('button', { name: 'Drafts', exact: true }).click()
  await expect(dialog.getByRole('listitem')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await editor(page).fill('# Editing after discard')
  await saved(page)
  await page.reload()
  await expect(editor(page)).toHaveValue('# Editing after discard')
})
