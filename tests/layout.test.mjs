import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutFor, page } from '../src/layout.ts'
import { contentStart, parseSlides, slideAtCaret } from '../src/slides.ts'

// Only a leading level-one heading makes a title or standalone section.
test('layout follows slide position and structure', () => {
  const slides = parseSlides('# Title\nSubtitle\n\n---\n# Section\n\n---\n# Details\nBody\n\n---\n## Part\n\n---\nNotes')
  assert.deepEqual(slides.map((slide, i) => layoutFor(slide, i, false).kind),
    ['title', 'section', 'content', 'content', 'content'])
  assert.equal(layoutFor(slides[3], 0, false).kind, 'content')
})

// The sample illustration is optional and never appears on a later slide.
test('only the sample title uses cover art', () => {
  const [slide] = parseSlides('# Title')
  assert.equal(layoutFor(slide, 0, false).illustrated, false)
  assert.equal(layoutFor(slide, 0, true).illustrated, true)
  assert.equal(layoutFor(slide, 1, true).illustrated, false)
  assert.equal(page.width / page.height, 16 / 9)
})

// A double-click skips empty slides and lands on text even before a Setext break.
test('editing starts at the first block of the chosen slide', () => {
  const source = 'One\r\n---\r\n\r\n---\r\n\r\nTwo\r\n---\r\n# Three'
  const slides = parseSlides(source)
  assert.deepEqual(slides.map(contentStart), [0, source.indexOf('Two'), source.indexOf('#')])
  slides.forEach((slide, i) => assert.equal(slideAtCaret(slides, contentStart(slide)), i))
})

// Pasted Markdown can retain an invisible byte order mark before its first heading.
test('a leading byte order mark preserves editor offsets', () => {
  const source = '\uFEFF# Title\n---\n# Next'
  const slides = parseSlides(source)
  assert.deepEqual(slides.map(contentStart), [1, source.indexOf('# Next')])
  assert.equal(slideAtCaret(slides, source.indexOf('# Next')), 1)
})
