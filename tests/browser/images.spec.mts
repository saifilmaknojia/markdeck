import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

test('local and opted-in remote images share preview geometry and embed in PowerPoint', async ({ page }) => {
  await page.goto('/')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 80
    canvas.height = 40
    const context = canvas.getContext('2d')!
    context.fillStyle = 'orange'
    context.fillRect(0, 0, 80, 40)
    return canvas.toDataURL().split(',')[1]
  })
  const bytes = Buffer.from(png, 'base64')
  const requests: string[] = []
  const slowResponse = Promise.withResolvers<void>()
  await page.route('https://images.example/**', async route => {
    const request = route.request()
    requests.push(request.url())
    expect(request.headers().referer).toBeUndefined()
    expect(request.headers().cookie).toBeUndefined()
    if (request.url().endsWith('missing.png')) await slowResponse.promise
    if (request.url().endsWith('redirect')) {
      await route.fulfill({ status: 302, headers: { location: 'https://images.example/blocked.png', 'access-control-allow-origin': '*' } })
    } else {
      await route.fulfill({
        status: request.url().endsWith('photo.png') ? 200 : 404,
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: bytes,
      })
    }
  })

  const deck = [
    '# **![Local photo][local]** Before after',
    '',
    '---',
    '',
    '![Missing photo](https://images.example/missing.png)',
    '',
    '![Redirected photo](https://images.example/redirect)',
    '',
    '![Blocked source](http://images.example/blocked.png)',
    '',
    '![Missing local](missing.png)',
    '',
    '---',
    '',
    '![Remote photo](https://images.example/photo.png)',
    '',
    '[local]: assets/local%20photo.png',
  ].join('\n')

  const editor = page.getByRole('textbox', { name: 'Markdown' })
  await editor.fill(deck)
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  await page.getByRole('button', { name: 'Slide 3', exact: true }).click()
  await expect(preview).toHaveText('Remote photo')
  expect(requests).toEqual([])
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'local photo.png', mimeType: 'image/png', buffer: bytes,
  })
  const photoRequest = page.waitForRequest('https://images.example/photo.png', { timeout: 5000 })
  try {
    await page.getByRole('button', { name: 'Load 3 linked images' }).click()
    await photoRequest
  } finally {
    slowResponse.resolve()
  }
  await expect(preview.getByRole('img', { name: 'Remote photo' })).toBeVisible()
  expect(requests.sort()).toEqual([
    'https://images.example/missing.png',
    'https://images.example/photo.png',
    'https://images.example/redirect',
  ])
  await page.getByRole('button', { name: 'Slide 2', exact: true }).click()
  await expect(preview).toHaveText('Missing photoRedirected photoBlocked sourceMissing local')

  await page.getByRole('button', { name: 'Slide 1', exact: true }).click()
  const local = preview.getByRole('img', { name: 'Local photo' })
  const heading = preview.locator('.slide.title .leading-heading')
  await expect(heading).toHaveText('Before after')
  const headingSize = await heading.evaluate(element => {
    const slide = element.closest('.slide')!
    return parseFloat(getComputedStyle(element).fontSize) / slide.getBoundingClientRect().width
  })
  const imageData = (await local.getAttribute('src'))!
  const bounds = (await local.boundingBox())!
  expect(bounds.width / bounds.height).toBeCloseTo(2, 2)
  const relativeBounds = await local.evaluate(image => {
    const slide = image.closest('.slide')!.getBoundingClientRect()
    const rect = image.getBoundingClientRect()
    return [(rect.x - slide.x) / slide.width, (rect.y - slide.y) / slide.width,
      rect.width / slide.width, rect.height / slide.width]
  })
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const playback = page.getByRole('dialog', { name: 'Fullscreen slide preview' })
  const playing = playback.getByRole('img', { name: 'Local photo' })
  await expect(playing).toHaveAttribute('src', imageData)
  const playbackBounds = (await playing.boundingBox())!
  expect(playbackBounds.width / playbackBounds.height).toBeCloseTo(2, 2)
  await playback.getByRole('button', { name: 'Exit fullscreen' }).click()
  await expect(playback).toBeHidden()
  await expect(editor).toHaveValue(deck)

  // Export must succeed from the already loaded image bytes.
  const requestCount = requests.length
  await page.route('https://images.example/**', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const path = (await (await download).path())!
  expect(requests).toHaveLength(requestCount)
  const pptx = await JSZip.loadAsync(await readFile(path))
  expect(pptx.file(/^ppt\/media\/.+\.png$/)).toHaveLength(2)
  const first = await pptx.file('ppt/slides/slide1.xml')!.async('string')
  const second = await pptx.file('ppt/slides/slide2.xml')!.async('string')
  const third = await pptx.file('ppt/slides/slide3.xml')!.async('string')
  expect(first).toContain('Before')
  expect(first).toContain('after')
  expect(first).toContain('descr="Local photo"')
  expect(first).toContain(`sz="${Math.round(headingSize * 1280 * 75)}"`)
  expect(third).toContain('descr="Remote photo"')
  expect(second).toContain('Missing photo')
  expect(second).toContain('Blocked source')
  expect(second).not.toContain('<p:pic>')
  const picture = first.match(/<p:pic>.*?<\/p:pic>/s)![0]
  const offset = picture.match(/<a:off x="(\d+)" y="(\d+)"\s*\/>/)!
  const size = picture.match(/<a:ext cx="(\d+)" cy="(\d+)"\s*\/>/)!
  for (const [index, value] of [offset[1], offset[2], size[1], size[2]].entries()) {
    expect(Number(value) / 12192000).toBeCloseTo(relativeBounds[index], 3)
  }
})

test('invalid local replacements restore the fallback', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill('![Safe fallback](picture.png)')
  const picker = page.locator('input[type=file][multiple]')
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await picker.setInputFiles({
    name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })
  await expect(preview.getByRole('img', { name: 'Safe fallback' })).toBeVisible()
  await picker.setInputFiles({
    name: 'picture.png', mimeType: 'image/png',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
  })
  await expect(page.getByRole('status')).toHaveText('Couldn’t load 1 image.')
  await expect(preview).toHaveText('Safe fallback')
  await expect(preview.getByRole('img')).toHaveCount(0)
})

test('downsampling preserves the displayed aspect ratio of a very narrow image', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill('![Narrow picture](narrow.png)')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 4000
    return canvas.toDataURL().split(',')[1]
  })
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'narrow.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  const image = preview.getByRole('img', { name: 'Narrow picture' })
  await expect(image).toBeVisible()
  const bounds = (await image.boundingBox())!
  expect(bounds.width / bounds.height).toBeCloseTo(1 / 4000, 4)
})

test('local references with the same filename stay as distinct fallbacks', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill('![One](a/photo.png)\n![Two](b/photo.png)')
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('unused'),
  })
  await expect(page.getByRole('status')).toHaveText('Local image filenames must match a single Markdown path.')
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  await expect(preview).toHaveText('OneTwo')
})

test('oversized raster headers are rejected before browser decoding', async ({ page }) => {
  await page.addInitScript(() => {
    window.createImageBitmap = async () => {
      document.documentElement.dataset.bitmapDecode = 'called'
      throw new Error('Unexpected decode')
    }
  })
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill('![Large image](large.png)')
  const pngHeader = Buffer.from('89504e470d0a1a0a0000000d494844520000400000004000', 'hex')
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'large.png', mimeType: 'image/png', buffer: pngHeader,
  })
  await expect(page.getByRole('status')).toHaveText('Couldn’t load 1 image.')
  await expect(page.locator('html')).not.toHaveAttribute('data-bitmap-decode')
})

test('portrait image rows reserve space for their gaps', async ({ page }) => {
  await page.goto('/')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 20
    canvas.height = 40
    return canvas.toDataURL().split(',')[1]
  })
  const deck = Array.from({ length: 7 }, () => '![Portrait](portrait.png)').join('\n\n')
  await page.getByRole('textbox', { name: 'Markdown' }).fill(deck)
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'portrait.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  await expect(preview.getByRole('img')).toHaveCount(7)
  await expect(page.locator('.overflow-warning')).toBeEmpty()
})

test('both sides of an image in a leading heading keep title styling', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill(
    '# Before ![Photo](photo.png) After\n\n## Separate heading',
  )
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  await expect(preview.locator('.slide.title .leading-heading')).toHaveText(['Before', 'After'])
  await expect(preview.getByRole('heading', { name: 'Separate heading' })).not.toHaveClass('leading-heading')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pptx = await JSZip.loadAsync(await readFile((await (await download).path())!))
  const slide = await pptx.file('ppt/slides/slide1.xml')!.async('string')
  const fontSizes = new Map(Array.from(
    slide.matchAll(/<a:r><a:rPr [^>]*sz="(\d+)"[^>]*>.*?<\/a:rPr><a:t>([^<]+)<\/a:t><\/a:r>/g),
    ([, size, text]) => [text, Number(size)],
  ))
  expect(fontSizes.get('Before')).toBeGreaterThan(fontSizes.get('Separate heading')!)
  expect(fontSizes.get('After')).toBe(fontSizes.get('Before'))
})

test('Add image inserts editable links for local files and approved HTTPS URLs', async ({ page }) => {
  await page.goto('/')
  const editor = page.getByRole('textbox', { name: 'Markdown' })
  // A separator directly after text is also valid and must stay after the new image.
  await editor.fill('First slide\n---\nSecond slide')
  await page.getByRole('button', { name: 'Slide 1', exact: true }).click()
  const add = page.getByRole('button', { name: 'Add image', exact: true })
  await add.click()
  const dialog = page.getByRole('dialog', { name: 'Add image' })
  await expect(dialog.getByRole('button', { name: 'Choose image file' })).toBeVisible()
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  const bytes = Buffer.from(png, 'base64')
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'Trail map.png', mimeType: 'image/png', buffer: bytes,
  })
  await expect(dialog).toBeHidden()
  await expect(editor).toHaveValue(/First slide\s+!\[Trail map\]\(<Trail%20map\.png>\)\s+---\nSecond slide/)
  const preview = page.getByRole('group', { name: /Preview, use left and right arrows/ })
  await expect(preview.getByRole('img', { name: 'Trail map' })).toBeVisible()

  const url = 'https://images.example/remote.png'
  let requests = 0
  await page.route(url, async route => {
    requests++
    await route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: bytes })
  })
  await add.click()
  await dialog.getByRole('textbox', { name: 'Image URL' }).fill(url)
  expect(requests).toBe(0)
  await dialog.getByRole('button', { name: 'Load and insert' }).click()
  await expect(editor).toHaveValue(/!\[Image\]\(<https:\/\/images\.example\/remote\.png>\)/)
  await expect(preview.getByRole('img', { name: 'Image', exact: true })).toBeVisible()
  expect(requests).toBe(1)

  await editor.fill('![Attach this](missing.png)\n\n![Load this](https://images.example/other.png)')
  await expect(page.getByRole('button', { name: 'Choose files for local image links' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Load linked image', exact: true })).toBeVisible()
})

test('Add image inserts before an unfinished code fence and exports a picture', async ({ page }) => {
  await page.goto('/')
  const editor = page.getByRole('textbox', { name: 'Markdown' })
  const source = '## Snippet\n\n```js\nconst x = 1'
  await editor.fill(source)
  await page.getByRole('button', { name: 'Add image', exact: true }).click()
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.getByRole('dialog', { name: 'Add image' }).locator('input[type=file]').setInputFiles({
    name: 'Diagram.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })
  await expect(editor).toHaveValue(/!\[Diagram\]\(<Diagram\.png>\)\n\n```js\nconst x = 1$/)
  const preview = page.getByRole('group', { name: /Preview, use left and right arrows/ })
  await expect(preview.getByRole('img', { name: 'Diagram' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pptx = await JSZip.loadAsync(await readFile((await (await download).path())!))
  const slide = await pptx.file('ppt/slides/slide1.xml')!.async('string')
  expect(slide).toContain('descr="Diagram"')
  expect(Array.from(slide.matchAll(/<a:t>(.*?)<\/a:t>/gs), match => match[1]).join('')).toContain('const x = 1')
})
