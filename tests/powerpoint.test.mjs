import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { parseSlides } from '../src/slides.ts'
import { overflowingSlides, presentation, pptxFile, textBlocks } from '../src/powerpoint.ts'

// Substitute fixed measurements for the browser and inspect the actual downloaded format.
async function exportSlides(source) {
  const slides = parseSlides(source)
  const pages = slides.map(slide => ({
    kind: 'content',
    boxes: textBlocks(slide).map((_, i) => ({
      x: 1, y: i + 1, w: 10, h: 1, fontSize: 20, lineSpacing: 24,
      heading: i === 0, code: slide.blocks[i]?.type === 'code',
    })),
  }))
  const file = await pptxFile(presentation(slides, pages, ''))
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
