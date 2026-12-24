import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

test('task markers and multi-paragraph footnotes retain content and export successfully', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill(
    '- [x] **Shipped**\n- [ ] Pending\n- [X] Uppercase\n\n---\nText[^n]\n\n[^n]: First paragraph.\n\n    Second paragraph.')
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  await page.getByRole('button', { name: 'Slide 1', exact: true }).click()
  await expect(preview.getByRole('listitem')).toHaveText(['[x] Shipped', '[ ] Pending', '[X] Uppercase'])
  await page.getByRole('button', { name: 'Slide 2', exact: true }).click()
  await expect(preview.locator('p')).toHaveText(['Text[^n]', '[^n]: First paragraph.'])
  await expect(preview.locator('pre')).toHaveText('Second paragraph.')
  await expect(page.locator('.overflow-warning')).toHaveText('')
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toBe('field-notes.pptx')
  const zip = await JSZip.loadAsync(await readFile((await download.path())!))
  const tasks = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const notes = await zip.file('ppt/slides/slide2.xml')!.async('string')
  for (const marker of ['[x] ', '[ ] Pending', '[X] Uppercase']) expect(tasks).toContain(marker)
  for (const text of ['Text[^n]', '[^n]: First paragraph.', 'Second paragraph.']) expect(notes).toContain(text)
  expect(tasks).toContain('b="1"')
})

test('tables share measured geometry with editable PowerPoint cells and safe links', async ({ page }) => {
  await page.goto('/')
  const editor = page.getByRole('textbox', { name: 'Markdown' })
  await editor.fill([
    '## Project resources', '',
    '| Resource | Status | Details |',
    '| :--- | :---: | ---: |',
    '| [**SlideDash**][docs] | *Ready* | `editable` |',
    '| Browser preview | Ready | Wraps longer descriptions across lines |',
    '| Missing cell |', '',
    '[docs]: https://example.com/docs?source=deck&mode=read "Read the docs"', '',
    '[Email](mailto:hello@example.com) · [Unsafe](javascript:alert(1))',
  ].join('\n'))
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  const table = preview.getByRole('table')
  await expect(table.getByRole('row')).toHaveCount(4)
  await expect(table.getByRole('columnheader')).toHaveCount(3)
  await expect(table.getByRole('cell')).toHaveCount(9)
  await expect(preview.getByRole('link')).toHaveCount(2)
  await expect(preview.getByRole('link', { name: 'SlideDash' })).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.locator('nav a')).toHaveCount(0)
  await expect(table.locator('td').nth(1)).toHaveCSS('text-align', 'center')
  await expect(table.locator('td').nth(2)).toHaveCSS('text-align', 'right')
  const geometry = await table.evaluate(element => {
    const slide = element.closest('.slide')!.getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    return {
      x: (bounds.x - slide.x) / slide.width,
      y: (bounds.y - slide.y) / slide.width,
      width: bounds.width / slide.width,
      rows: Array.from(element.querySelectorAll('tr'), row => row.getBoundingClientRect().height / slide.width),
      columns: Array.from(element.querySelectorAll('th'), cell => cell.getBoundingClientRect().width / slide.width),
    }
  })
  expect(Math.max(...geometry.columns) - Math.min(...geometry.columns)).toBeLessThan(.001)

  await page.context().route('https://example.com/**', route => route.fulfill({ body: 'Documentation' }))
  const popupEvent = page.waitForEvent('popup')
  await preview.getByRole('link', { name: 'SlideDash' }).click()
  const popup = await popupEvent
  await expect(popup).toHaveURL('https://example.com/docs?source=deck&mode=read')
  expect(await popup.evaluate(() => window.opener)).toBeNull()
  await popup.close()

  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const playback = page.getByRole('dialog', { name: 'Fullscreen slide preview' })
  await expect(playback.getByRole('table')).toBeVisible()
  await expect(playback.getByRole('link', { name: 'SlideDash' })).toBeVisible()
  await playback.getByRole('button', { name: 'Exit fullscreen' }).click()

  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const zip = await JSZip.loadAsync(await readFile((await (await downloadEvent).path())!))
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const relationships = await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')
  expect(xml).toContain('<a:tbl>')
  expect(xml.match(/<a:tc>/g)).toHaveLength(12)
  const frame = xml.match(/<p:graphicFrame>.*?<\/p:graphicFrame>/s)![0]
  const position = frame.match(/<a:off x="(\d+)" y="(\d+)"/)!
  const dimensions = frame.match(/<a:ext cx="(\d+)" cy="(\d+)"/)!
  for (const [value, relative] of [[position[1], geometry.x], [position[2], geometry.y], [dimensions[1], geometry.width]] as const) {
    expect(Number(value) / 12192000).toBeCloseTo(relative, 3)
  }
  const heights = Array.from(xml.matchAll(/<a:tr h="(\d+)">/g), match => Number(match[1]) / 12192000)
  // Browser borders round to whole pixels at each preview width.
  heights.forEach((height, i) => expect(Math.abs(height - geometry.rows[i])).toBeLessThan(.002))
  expect(xml).toContain('<a:hlinkClick')
  expect(xml).toContain('<a:t>editable</a:t>')
  expect(relationships).toContain('https://example.com/docs?source=deck&amp;mode=read')
  expect(relationships).toContain('mailto:hello@example.com')
  expect(relationships).not.toContain('javascript:')
  const ids = Array.from(xml.matchAll(/<a:hlinkClick r:id="([^"]+)"/g), match => match[1])
  ids.forEach(id => expect(relationships).toContain(`Id="${id}"`))

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(table).toBeVisible()
  expect(await table.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
})

test('wide and overflowing tables wrap, warn, and keep all rows on their authored slide', async ({ page }) => {
  await page.goto('/')
  const editor = page.getByRole('textbox', { name: 'Markdown' })
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  const wide = [
    '| A | B | C | D | E | F | G | H |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    '| longwordwithoutbreaks1234567890 | b | c | d | e | f | g | h |',
  ].join('\n')
  await editor.fill(wide)
  const table = preview.getByRole('table')
  await expect(table).toBeVisible()
  expect(await table.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expect(page.locator('.overflow-warning')).toHaveText('')

  await editor.fill('| Item | Value |\n| --- | --- |\n' + Array.from({ length: 35 }, (_, i) => `| Row ${i} | Value ${i} |`).join('\n'))
  await expect(page.locator('.overflow-warning')).toContainText('Content doesn’t fit')
  await expect(table.getByRole('row')).toHaveCount(36)
  const confirmation = page.waitForEvent('dialog')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const dialog = await confirmation
  expect(dialog.message()).toContain('1')
  const downloadEvent = page.waitForEvent('download')
  await dialog.accept()
  const zip = await JSZip.loadAsync(await readFile((await (await downloadEvent).path())!))
  expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(1)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  expect(xml.match(/<a:tr /g)).toHaveLength(36)
  expect(xml).toContain('<a:t>Row 34</a:t>')
})

test('links in headings, lists and references retain safe destinations and formatting', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill([
    '# [**Heading**](https://example.com)', '',
    '- [*HTTP*](http://example.com/path)',
    '- [Reference][ref]',
    '- <https://example.com/auto>',
    '- https://example.com/bare',
    '- [File](file:///secret)',
    '- [Relative](/path)',
    '- [Data](data:text/html,hello)',
    '- <script>alert(1)</script>', '',
    '[ref]: mailto:test@example.com',
  ].join('\n'))
  const preview = page.getByRole('group', { name: 'Preview, use left and right arrows to change slides' })
  await expect(preview.getByRole('link')).toHaveCount(5)
  await expect(preview.locator('h1 a strong')).toHaveText('Heading')
  await expect(preview.locator('li a em')).toHaveText('HTTP')
  await expect(preview.locator('script')).toHaveCount(0)
  page.on('dialog', dialog => dialog.accept())
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const zip = await JSZip.loadAsync(await readFile((await (await downloadEvent).path())!))
  const relationships = await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')
  expect(relationships).toContain('http://example.com/path')
  expect(relationships).toContain('mailto:test@example.com')
  expect(relationships).not.toMatch(/file:|data:text|Target="\/path"/)
})
