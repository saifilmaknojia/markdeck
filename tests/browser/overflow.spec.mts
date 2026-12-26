import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

const bullets = Array(4).fill('- The route crosses a sandy plateau and a ridge near the river. Pack water.').join('\n')
const code = Array.from({ length: 34 }, (_, i) =>
  'const row' + i + ' = "' + 'desert route '.repeat(25) + '";').join('\n')
const deck = '## Route\n' + bullets + '\n\n---\n\n## Logs\n```js\n' + code + '\n```'

test('highlighted code matches the preview and remains editable in PowerPoint', async ({ page }) => {
  const source = 'const route = "desert";\n  // next\n\n  return 42'
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill('## Code\n\n```js\n' + source + '\n```')
  const preview = page.getByRole('group', { name: /Preview, use/ }).locator('pre code')
  await expect(preview).toHaveText(source)
  const color = await preview.locator('span').first().evaluate(el => (el as HTMLElement).style.color)
  expect(color).not.toBe('')
  await expect(page.getByRole('button', { name: 'Slide 1', exact: true }).locator('pre code span').first()).toHaveCSS('color', color)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const path = await (await download).path()
  if (!path) throw new Error('No PowerPoint file downloaded')
  const zip = await JSZip.loadAsync(await readFile(path))
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const body = xml.match(/<p:sp>[^]*?name="Code"[^]*?<p:txBody>(.*?)<\/p:txBody>/)?.[1]
  if (!body) throw new Error('Missing editable code text')
  const exported = Array.from(body.matchAll(/<a:t>(.*?)<\/a:t>|<a:br\/>/gs), match =>
    match[0] === '<a:br/>' ? '\n' : match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&')).join('')
  expect(exported).toBe(source)
  const rgb = color.match(/\d+/g)!.map(channel => Number(channel).toString(16).padStart(2, '0')).join('').toUpperCase()
  expect(body).toContain(`val="${rgb}"`)
})

test('long bullets shrink and overflowing code exports at the preview size after a warning', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill(deck)
  const first = page.getByRole('button', { name: 'Slide 1', exact: true })
  const second = page.getByRole('button', { name: 'Slide 2, content overflow' })
  await expect(first).toBeVisible()
  await expect(second).toBeVisible()
  const scale = await first.locator('.slide').evaluate(el => Number(getComputedStyle(el).getPropertyValue('--slide-scale')))
  expect(scale).toBeGreaterThanOrEqual(.8)
  expect(scale).toBeLessThan(1)
  await second.click()
  await expect(page.getByText('Content doesn’t fit.', { exact: false })).toBeVisible()

  const download = page.waitForEvent('download')
  let warning = ''
  page.once('dialog', async dialog => {
    warning = dialog.message()
    await dialog.accept()
  })
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const path = await (await download).path()
  if (!path) throw new Error('No PowerPoint file downloaded')
  expect(warning).toContain('on slides 2.')

  const zip = await JSZip.loadAsync(await readFile(path))
  expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(2)
  const slide1 = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const slide2 = await zip.file('ppt/slides/slide2.xml')!.async('string')
  const expectedSize = (scale: number, codeScale = 1) => Math.round(1280 * .031 * .75 * scale * codeScale * 100)
  expect(slide1).toContain(`sz="${expectedSize(scale)}"`)
  expect(slide1).toContain('Pack water.')
  expect(slide2).toContain(`sz="${expectedSize(.8, .76)}"`)
  expect(Array.from(slide2.matchAll(/<a:t>(.*?)<\/a:t>/gs), match => match[1]).join('')).toContain('const row33')
  expect(slide1 + slide2).not.toContain('<a:normAutofit')
})

test('editing a slide measures only that slide, including when later offsets change', async ({ page }) => {
  await page.addInitScript(() => {
    const clone = Element.prototype.cloneNode
    Element.prototype.cloneNode = function (deep) {
      if (this.matches('nav .slide')) {
        document.documentElement.dataset.slideClones =
          String(Number(document.documentElement.dataset.slideClones ?? 0) + 1)
      }
      return clone.call(this, deep)
    }
  })
  await page.goto('/')
  const editor = page.getByRole('textbox', { name: 'Markdown' })
  await editor.fill(deck)
  const cloneCount = async () => Number(await page.locator('html').getAttribute('data-slide-clones'))
  const before = await cloneCount()
  await editor.fill(deck.replace('## Route', '## Route notes'))
  expect(await cloneCount()).toBe(before + 1)
})
