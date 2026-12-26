import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import JSZip from 'jszip'
import { presets, matchesPreset } from '../src/themes.ts'
import { parseSlides } from '../src/slides.ts'
import { overflowingSlides, presentation, pptxFile, textBlocks } from '../src/powerpoint.ts'
import { highlightedCode } from '../src/highlight.ts'

test('fenced code highlighting preserves text, aliases and plain-text fallback', () => {
  const source = 'const route = "<script>";\n  // next\n  return 42'
  for (const language of ['js', 'javascript', 'JS']) {
    const runs = highlightedCode(source, language, presets.Executive)
    assert.equal(runs.map(run => run.text).join(''), source)
    assert.ok(runs.some(run => run.color))
    assert.deepEqual(runs, highlightedCode(source, 'javascript', presets.Executive))
  }
  for (const language of [null, 'unknown', 'text']) {
    assert.deepEqual(highlightedCode(source, language, presets.Executive), [{ text: source, color: undefined }])
  }
})

test('preview and editable code runs use matching theme-aware colors', async t => {
  const render = await slideRenderer(t)
  const source = 'const message = "<script>";\n  // comment\n\n  return 42'
  const [slide] = parseSlides('```js\n' + source + '\n```')
  for (const theme of [presets.Executive, presets.Midnight, { ...presets.Minimal, text: '#555555', background: '#ffffff' }]) {
    const runs = highlightedCode(source, 'js', theme)
    const html = render(slide, theme)
    const text = textBlocks(slide, theme)[0].text
    assert.equal(text.map(run => run.text).join(''), source)
    assert.match(html, /&lt;script&gt;/)
    assert.doesNotMatch(html, /<script>/i)
    for (const run of runs.filter(run => run.color)) {
      assert.ok(html.includes('color:' + run.color))
      assert.ok(text.some(item => item.text === run.text && item.options.color === run.color.slice(1)))
    }
    const [xml] = await exportSlides('```js\n' + source + '\n```', theme)
    assert.match(xml, /name="Code"/)
    assert.match(xml, /&lt;script&gt;/)
    const body = xml.match(/<p:txBody>.*?<\/p:txBody>/s)[0]
    const exported = Array.from(body.matchAll(/<a:t>(.*?)<\/a:t>|<a:br\/>/gs), match =>
      match[0] === '<a:br/>' ? '\n' : match[1]
        .replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')).join('')
    assert.equal(exported, source)
    for (const color of new Set(runs.flatMap(run => run.color ? [run.color.slice(1)] : []))) {
      assert.ok(xml.includes(`val="${color.toUpperCase()}"`), color)
    }
  }
})

test('preview uses real table cells and safe formatted links', async t => {
  const render = await slideRenderer(t)
  const [slide] = parseSlides('| Name | Link |\n| :--- | ---: |\n| **SlideDash** | [*Read*][doc] |\n\n[doc]: https://example.com "Guide"\n\n[Bad](javascript:alert(1))')
  const html = render(slide)
  assert.match(html, /<table><thead><tr><th scope="col"/)
  assert.match(html, /<td style="text-align:right"><a href="https:\/\/example.com\/" title="Guide" target="_blank" rel="noopener noreferrer"><em>Read<\/em><\/a>/)
  assert.match(html, /<p>Bad<\/p>/)
  assert.doesNotMatch(html, /javascript:/)
})

test('tables export as editable native cells with measured dimensions and hyperlinks', async () => {
  const slides = parseSlides('| Name | Link |\n| :--- | ---: |\n| **SlideDash** | [*Read*](https://example.com/?x=1&y=2) |')
  const pages = [{ kind: 'content', boxes: [{
    x: 1, y: 1, w: 10, h: 1.5, fontSize: 18, lineSpacing: 23.4,
    fontFace: 'Arial', heading: false, code: false,
    table: { rowHeights: [.5, 1], columnWidths: [5, 5], margin: [.05, .1, .05, .1], border: .75 },
  }] }]
  const zip = await JSZip.loadAsync(await (await pptxFile(presentation(slides, pages, ''))).arrayBuffer())
  const properties = await zip.file('docProps/core.xml').async('string')
  const xml = await zip.file('ppt/slides/slide1.xml').async('string')
  const relationships = await zip.file('ppt/slides/_rels/slide1.xml.rels').async('string')
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length, 1)
  assert.match(properties, /<dc:creator>SlideDash<\/dc:creator>/)
  assert.match(xml, /<a:tbl>/)
  assert.equal(xml.match(/<a:tc>/g)?.length, 4)
  assert.match(xml, /<a:gridCol w="4572000"\/>/)
  assert.match(xml, /<a:tr h="457200">/)
  assert.match(xml, /<a:tr h="914400">/)
  assert.match(xml, /algn="r"/)
  assert.match(xml, / b="1"/)
  assert.match(xml, / i="1"/)
  assert.match(xml, /<a:hlinkClick/)
  assert.match(relationships, /Target="https:\/\/example.com\/\?x=1&amp;y=2"/)
})

test('tables, text and accent shapes have unique drawing IDs on each slide', async () => {
  const source = '| First |\n| --- |\n| One |\n\nText between tables\n\n| Second |\n| --- |\n| Two |'
  const slides = parseSlides(source + '\n\n---\n\n' + source)
  const pages = slides.map(slide => ({ kind: 'content', boxes: textBlocks(slide).map((block, i) => ({
    x: 1, y: i + 1, w: 10, h: 1, fontSize: 18, lineSpacing: 24, fontFace: 'Arial',
    heading: false, code: false,
    table: block.table ? { rowHeights: [.5, .5], columnWidths: [10], margin: [0, 0, 0, 0], border: .75 } : undefined,
  })) }))
  const zip = await JSZip.loadAsync(await (await pptxFile(presentation(slides, pages, ''))).arrayBuffer())
  for (const slide of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) {
    const xml = await slide.async('string')
    const ids = Array.from(xml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g), match => match[1])
    assert.equal(xml.match(/<a:tbl>/g)?.length, 2)
    assert.match(xml, /Text between tables/)
    assert.equal(ids.length, 5) // group, accent, two tables, and text
    assert.equal(new Set(ids).size, ids.length)
  }
})

// Substitute fixed measurements for the browser and inspect the actual downloaded format.
async function exportSlides(source, theme) {
  const slides = parseSlides(source)
  const pages = slides.map(slide => ({
    kind: 'content',
    boxes: textBlocks(slide).map((_, i) => ({
      x: 1, y: i + 1, w: 10, h: 1, fontSize: 20, lineSpacing: 24,
      fontFace: theme?.font ?? (slide.blocks[i]?.type === 'heading' ? 'Georgia' : 'Arial'),
      charSpacing: slide.blocks[i]?.type === 'heading' ? -2.88 : 0,
      heading: slide.blocks[i]?.type === 'heading', code: slide.blocks[i]?.type === 'code',
    })),
  }))
  const file = await pptxFile(presentation(slides, pages, '', theme))
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  return Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map(slide => slide.async('string')))
}

// Native paragraphs must keep their original bullet even when styling changes mid-line.
test('numbered items preserve emphasis, numbering and continuation lines', async () => {
  const [xml] = await exportSlides('## Route\n3. Watch **sunrise** at the park\n   early\n4. *Hike* home')
  assert.match(xml, /startAt="3"/)
  assert.match(xml, /startAt="4"/)
  assert.equal(xml.match(/<a:buAutoNum/g)?.length, 2)
  assert.match(xml, / b="1"/)
  assert.match(xml, / i="1"/)
  assert.match(xml, /<a:br\/>/)
  for (const para of xml.match(/<a:p>.*?<\/a:p>/gs)) {
    assert.equal(para.match(/<a:pPr/g)?.length, 1)
  }
})

test('blank code lines preserve text without duplicate paragraph properties', async () => {
  for (const language of ['', 'js']) {
    for (const source of ['\nfirst', '\n\nfirst', 'first\n\nsecond', 'first\n\n\nsecond']) {
      const [xml] = await exportSlides('```' + language + '\n' + source + '\n```')
      const shape = xml.match(/<p:sp>(?:(?!<\/p:sp>).)*name="Code".*?<\/p:sp>/s)[0]
      const paragraphs = shape.match(/<a:p>.*?<\/a:p>/gs)
      assert.equal(paragraphs.length, 1)
      assert.equal(paragraphs[0].match(/<a:pPr\b/g)?.length, 1)
      const text = Array.from(paragraphs[0].matchAll(/<a:t>(.*?)<\/a:t>|<a:br\/>/gs), match =>
        match[0] === '<a:br/>' ? '\n' : match[1]).join('')
      assert.equal(text, source)
    }
  }
})

// Verify slide order, literal text and editable, indented code in the PowerPoint archive.
test('headings, bullets and fenced code stay editable', async () => {
  const xml = await exportSlides('# Release notes\n\n---\n## Changes\n- Faster\n\n```js\n  a < b\n---\n```')
  assert.equal(xml.length, 2)
  assert.match(xml[0], /<a:t>Release notes<\/a:t>/)
  assert.match(xml[1], /<a:buChar/)
  assert.match(xml[1], /Consolas/)
  assert.match(xml[1], /<a:t>  a &lt; b<\/a:t>/)
  assert.match(xml[1], /<a:t>---<\/a:t>/)
})

// Warn only for actual overflow and report each affected slide once, using UI numbering.
test('content beyond the bottom edge triggers a warning', () => {
  assert.deepEqual(overflowingSlides([
    { boxes: [{ y: 7, h: .5 }] },
    { boxes: [{ y: 7, h: 1 }, { y: 8, h: 1 }] },
  ]), [2])
})

async function slideRenderer(t) {
  const vite = await createServer({
    // Never replace lazy-loaded export dependencies in the running editor's cache.
    cacheDir: 'node_modules/.vite-tests',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
  })
  t.after(() => vite.close())
  const { Slide } = await vite.ssrLoadModule('/src/Slide.tsx')
  return (slide, theme) => renderToStaticMarkup(createElement(Slide, { slide, theme, index: 0 }))
}

// Render real TSX so the test catches missing measurement targets in the preview.
test('nested HTML gets one inert box per block while inline HTML stays in its paragraph', async t => {
  const render = await slideRenderer(t)
  const source = '> <div>hello</div>\n\n- <div>world</div>\n\nInline <b>text</b>'
  const [slide] = parseSlides(source)
  const html = render(slide)
  assert.equal(html.match(/class="literal"/g)?.length, 2)
  assert.match(html, /<p>Inline &lt;b&gt;text&lt;\/b&gt;<\/p>/)
  const [xml] = await exportSlides(source)
  assert.match(xml, /&lt;div&gt;hello&lt;\/div&gt;/)
  assert.match(xml, /&lt;div&gt;world&lt;\/div&gt;/)
})

// PowerPoint stores letter spacing in hundredths of a point.
test('heading text uses the measured face and tracking', async () => {
  const [lead, listed] = await exportSlides('# Title\n\n---\n- # Heading')
  assert.match(lead, /typeface="Georgia"/)
  assert.match(lead, /spc="-288"/)
  assert.match(listed, /typeface="Arial"/)
  assert.doesNotMatch(listed, /typeface="Georgia"|spc="-288"/)
})

// Check actual OOXML insets in EMUs rather than assuming a CSS tuple order.
test('code padding is 19.2pt horizontally and 15.36pt vertically', async () => {
  const [xml] = await exportSlides('```\ncode\n```')
  for (const side of ['l', 'r']) assert.ok(xml.includes(side + 'Ins="243840"'))
  for (const side of ['t', 'b']) assert.ok(xml.includes(side + 'Ins="195072"'))
})

// A list item starting with another list needs two independent editable markers.
test('a nested bullet preserves its outer number', async t => {
  const render = await slideRenderer(t)
  for (const source of ['3. - Nested', '3. > - Nested', '3. > > - Nested', '3. [ref]: /path\n   - Nested']) {
    const [slide] = parseSlides(source)
    const html = render(slide)
    assert.equal(html.match(/class="outer-marker"|<p>/g)?.length, textBlocks(slide).length)
    const [xml] = await exportSlides(source)
    assert.match(xml, /<a:buAutoNum [^>]*startAt="3"/)
    assert.match(xml, /<a:buChar/)
    assert.match(xml, /<a:t>Nested<\/a:t>/)
  }
})

// Empty items and nonstandard starts should not disappear or be renumbered to one.
test('empty markers and zero-based numbering survive export', async () => {
  const [empty, zero] = await exportSlides('-\n\n---\n0. Start')
  assert.match(empty, /<a:buChar/)
  assert.match(zero, /<a:t>0\. <\/a:t>/)
})

// Only --- splits slides. Other Markdown rules should become a visible shape.
test('a horizontal rule adds a shape to the current content slide', async () => {
  const [xml] = await exportSlides('Before\n\n***\n\nAfter')
  assert.equal(xml.match(/<p:sp>/g)?.length, 4)
})

// A marker attached to a code box would inherit its fill and repeat for every line.
test('a list marker stays outside the multiline code box', () => {
  const [slide] = parseSlides('3. ```\n   first\n   second\n   ```')
  const [marker, code] = textBlocks(slide)
  assert.equal(marker.bullet.numberStartAt, 3)
  assert.equal(code.bullet, undefined)
  assert.equal(code.text[0].text, 'first\nsecond')
})

// Use a copy to simulate reverting a customization manually instead of clicking Reset.
test('reset state follows the values of the selected preset', () => {
  assert.ok(matchesPreset({ ...presets.Minimal }, 'Minimal'))
  assert.ok(!matchesPreset({ ...presets.Minimal, accent: '#ff0000' }, 'Minimal'))
})

// The rendered slide and the archived PowerPoint should use the same theme settings.
test('presets and custom colors reach the preview and editable PowerPoint slide', async t => {
  const render = await slideRenderer(t)
  const [slide] = parseSlides('## Notes\nA paragraph')
  for (const theme of [...Object.values(presets), {
    text: '#102030', background: '#fedcba', accent: '#ab5641', font: 'Times New Roman',
  }]) {
    const html = render(slide, theme)
    const [xml] = await exportSlides('## Notes\nA paragraph', theme)
    for (const value of Object.values(theme)) {
      assert.ok(html.includes(value))
      assert.ok(xml.toLowerCase().includes(value.replace('#', '').toLowerCase()))
    }
  }
})

// Each bundled illustration belongs behind editable PowerPoint text.
test('sample exports embed the chosen artwork and an editable heading', async () => {
  for (const name of ['desert', 'dunes', 'night']) {
    const svg = readFileSync(new URL('../src/' + name + '.svg', import.meta.url), 'utf8')
    const cover = 'data:image/svg+xml;base64,' + btoa(svg)
    const pages = [{ kind: 'cover', boxes: [{
      x: 1, y: 1, w: 10, h: 2, heading: true, fontFace: 'Georgia', fontSize: 60,
    }] }]
    const file = await pptxFile(presentation(parseSlides('# Field notes'), pages, cover))
    const zip = await JSZip.loadAsync(await file.arrayBuffer())
    assert.equal(await zip.file(/\.svg$/)[0].async('string'), svg)
    const xml = await zip.file('ppt/slides/slide1.xml').async('string')
    assert.match(xml, /<p:pic>.*<a:t>Field notes<\/a:t>/s)
  }
})
