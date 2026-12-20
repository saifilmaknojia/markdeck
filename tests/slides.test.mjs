import assert from 'node:assert/strict'
import test from 'node:test'
import { slideAtCaret, selectionCaret, parseSlides } from '../src/slides.ts'

test('preview follows the active end of a selection across slides', () => {
  const range = { value: 'First\n---\nSecond', selectionStart: 2, selectionEnd: 13 }
  assert.equal(slideAtCaret(parseSlides(range.value), selectionCaret({ ...range, selectionDirection: 'forward' })), 1)
  assert.equal(slideAtCaret(parseSlides(range.value), selectionCaret({ ...range, selectionDirection: 'backward' })), 0)
})

test('deleting a newline can change slides at the same caret offset', () => {
  const source = 'First\n---\nSecond\n---\nThird'
  const caret = source.indexOf('\nSecond')
  assert.equal(slideAtCaret(parseSlides(source), caret), 1)
  const edited = source.slice(0, caret) + source.slice(caret + 1)
  assert.equal(slideAtCaret(parseSlides(edited), caret), 0)
})

test('a partial line at the caret cannot create a slide break', () => {
  const source = '# First\n---not a break\n---\n# Second'
  assert.equal(slideAtCaret(parseSlides(source), source.indexOf('not')), 0)
  assert.equal(slideAtCaret(parseSlides(source), source.indexOf('# Second')), 1)
})

test('ignore empty slides and accept whitespace after a separator', () => {
  const source = '---\nFirst\n---  \n---\nSecond'
  assert.equal(slideAtCaret(parseSlides(source), source.indexOf('First')), 0)
  assert.equal(slideAtCaret(parseSlides(source), source.length), 1)
})

test('keep rich paragraphs above a break, even with CRLF and no blank line', () => {
  const source = '# One\r\n**Bold** and *italic*\r\n---\r\n## Two'
  const [first, second] = parseSlides(source)
  assert.deepEqual(first.blocks.map(b => b.type), ['heading', 'paragraph'])
  assert.deepEqual(first.blocks[1].children.map(c => c.type), ['strong', 'text', 'emphasis'])
  assert.equal(second.blocks[0].depth, 2)
  assert.equal(slideAtCaret([first, second], source.indexOf('##')), 1)
})

test('preserve fenced code, indentation and cursor position around literal separators', () => {
  for (const fence of ['```', '~~~']) {
    const source = [fence + 'js', '  x', '---', fence, '---', 'next'].join('\n')
    const slides = parseSlides(source)
    assert.equal(slides.length, 2)
    assert.equal(slides[0].blocks[0].value, '  x\n---')
    assert.equal(slides[0].blocks[0].lang, 'js')
    assert.equal(slideAtCaret(slides, source.indexOf('---') + 3), 0)
  }
})

test('keep ordered and unordered list semantics and nested formatting', () => {
  const [slide] = parseSlides('3. Three\n4. Four\n\n- **Bold**')
  const [ordered, bullets] = slide.blocks
  assert.equal(ordered.start, 3)
  assert.equal(ordered.children.length, 2)
  assert.equal(bullets.ordered, false)
  assert.equal(bullets.children[0].children[0].children[0].type, 'strong')
})

test('headings, other rules and nested breaks do not split slides', () => {
  const source = '# One\n## Two\n\n***\n\n----\n\n- a\n  ---\n\n> ---\n\n    ---'
  assert.equal(parseSlides(source).length, 1)
  assert.deepEqual(parseSlides('---\n\n---\n'), [])
  assert.equal(parseSlides('a\n---\n---\nb\n---').length, 2)
})

test('reference definitions alone do not create blank slides', () => {
  const source = 'A\n---\n[a]: example.com\n---\nC'
  const slides = parseSlides(source)
  assert.equal(slides.length, 2)
  assert.equal(slideAtCaret(slides, source.length), 1)
})

test('recognize breaks across large decks with different line endings', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const source = Array.from({ length: 200 }, (_, i) => 'Slide ' + i).join(newline + '---' + newline)
    const slides = parseSlides(source)
    assert.equal(slides.length, 200)
    assert.equal(slideAtCaret(slides, source.indexOf('Slide 199')), 199)
  }
})
