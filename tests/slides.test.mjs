import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { slideAtCaret, selectionCaret, parseSlides, imageInsertionOffset } from '../src/slides.ts'
import { slideImageSources } from '../src/images.ts'

test('unsupported GFM task and footnote syntax retains its previous content', () => {
  const [tasks, notes] = parseSlides('- [x] **Shipped**\n- [ ] Pending\n- [X] Uppercase\n\n---\nText[^n]\n\n[^n]: First paragraph.\n\n    Second paragraph.')
  const items = tasks.blocks[0].children
  assert.equal(items[0].children[0].children[0].value, '[x] ')
  assert.equal(items[0].children[0].children[1].type, 'strong')
  assert.equal(items[1].children[0].children[0].value, '[ ] Pending')
  assert.equal(items[2].children[0].children[0].value, '[X] Uppercase')
  assert.deepEqual(notes.blocks.map(block => block.type), ['paragraph', 'paragraph', 'code'])
  assert.equal(notes.blocks[0].children[0].value, 'Text[^n]')
  assert.equal(notes.blocks[1].children[0].value, '[^n]: First paragraph.')
  assert.equal(notes.blocks[2].value, 'Second paragraph.')
})

test('cell images become alt text without consuming the slide image budget', () => {
  const [slide] = parseSlides('![Visible](visible.png)\n\n| Images |\n| --- |\n| **![Caption](cell.png)** and ![][ref] |\n\n[ref]: reference.png')
  assert.deepEqual(slideImageSources(slide), ['visible.png'])
  const children = slide.blocks[1].children[1].children[0].children
  assert.equal(children[0].children[0].value, 'Caption')
  assert.equal(children[2].value, 'Image unavailable')
})

test('table delimiters stay within slides and uneven cells preserve content', () => {
  const source = '| Left | Right |\n| :--- | ---: |\n| **one** | `two` |\n| short |\n| a | b | extra |\n\n---\nAfter'
  const slides = parseSlides(source)
  assert.equal(slides.length, 2)
  const table = slides[0].blocks[0]
  assert.equal(table.type, 'table')
  assert.deepEqual(table.align, ['left', 'right'])
  assert.deepEqual(table.children.map(row => row.children.length), [3, 3, 3, 3])
  assert.equal(table.children[1].children[0].children[0].type, 'strong')
  assert.equal(table.children[1].children[1].children[0].type, 'inlineCode')
  assert.equal(table.children[3].children[2].children[0].value, 'extra')
  assert.equal(slideAtCaret(slides, source.indexOf('After')), 1)
})

test('inline and reference links preserve formatting inside tables and across slides', () => {
  const slides = parseSlides('[**Site**][doc]\n\n---\n| Link |\n| --- |\n| [*Read*][DOC] |\n\n[doc]: https://example.com "Guide"')
  const first = slides[0].blocks[0].children[0]
  const cell = slides[1].blocks[0].children[1].children[0].children[0]
  assert.equal(first.type, 'link')
  assert.equal(first.children[0].type, 'strong')
  assert.equal(cell.type, 'link')
  assert.equal(cell.url, 'https://example.com')
  assert.equal(cell.title, 'Guide')
  assert.equal(cell.children[0].type, 'emphasis')
})

// Dragging the same range in opposite directions should preview opposite slides.
test('preview follows the active end of a selection across slides', () => {
  const range = { value: 'First\n---\nSecond', selectionStart: 2, selectionEnd: 13 }
  assert.equal(slideAtCaret(parseSlides(range.value), selectionCaret({ ...range, selectionDirection: 'forward' })), 1)
  assert.equal(slideAtCaret(parseSlides(range.value), selectionCaret({ ...range, selectionDirection: 'backward' })), 0)
})

// Forward Delete can merge two slides without moving the cursor.
test('deleting a newline can change slides at the same caret offset', () => {
  const source = 'First\n---\nSecond\n---\nThird'
  const caret = source.indexOf('\nSecond')
  assert.equal(slideAtCaret(parseSlides(source), caret), 1)
  const edited = source.slice(0, caret) + source.slice(caret + 1)
  assert.equal(slideAtCaret(parseSlides(edited), caret), 0)
})

// The cursor may sit between the dashes and the next word on an ordinary line.
test('a partial line at the caret cannot create a slide break', () => {
  const source = '# First\n---not a break\n---\n# Second'
  assert.equal(slideAtCaret(parseSlides(source), source.indexOf('not')), 0)
  assert.equal(slideAtCaret(parseSlides(source), source.indexOf('# Second')), 1)
})

// Leading and repeated separators must not introduce phantom slide numbers.
test('ignore empty slides and accept whitespace after a separator', () => {
  const source = '---\nFirst\n---  \n---\nSecond'
  assert.equal(slideAtCaret(parseSlides(source), source.indexOf('First')), 0)
  assert.equal(slideAtCaret(parseSlides(source), source.length), 1)
})

// Standard Markdown would interpret this underline as a heading instead of a slide break.
test('keep rich paragraphs above a break, even with CRLF and no blank line', () => {
  const source = '# One\r\n**Bold** and *italic*\r\n---\r\n## Two'
  const [first, second] = parseSlides(source)
  assert.deepEqual(first.blocks.map(b => b.type), ['heading', 'paragraph'])
  assert.deepEqual(first.blocks[1].children.map(c => c.type), ['strong', 'text', 'emphasis'])
  assert.equal(second.blocks[0].depth, 2)
  assert.equal(slideAtCaret([first, second], source.indexOf('##')), 1)
})

// Backtick and tilde fences protect literal slide breaks and preserve the language tag.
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

// The renderer needs the original starting number and the formatting inside each list item.
test('keep ordered and unordered list semantics and nested formatting', () => {
  const [slide] = parseSlides('3. Three\n4. Four\n\n- **Bold**')
  const [ordered, bullets] = slide.blocks
  assert.equal(ordered.start, 3)
  assert.equal(ordered.children.length, 2)
  assert.equal(bullets.ordered, false)
  assert.equal(bullets.children[0].children[0].children[0].type, 'strong')
})

// Only a top-level three-dash separator should create a new slide.
test('headings, other rules and nested breaks do not split slides', () => {
  const source = '# One\n## Two\n\n***\n\n----\n\n- a\n  ---\n\n> ---\n\n    ---'
  assert.equal(parseSlides(source).length, 1)
  assert.deepEqual(parseSlides('---\n\n---\n'), [])
  assert.equal(parseSlides('a\n---\n---\nb\n---').length, 2)
})

// Link definitions store metadata without drawing visible slide content.
test('reference definitions alone do not create blank slides', () => {
  const source = 'A\n---\n[a]: example.com\n---\nC'
  const slides = parseSlides(source)
  assert.equal(slides.length, 2)
  assert.equal(slideAtCaret(slides, source.length), 1)
})

// Exercise the same boundaries for Unix, Windows and legacy Mac line endings.
test('recognize breaks across large decks with different line endings', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const source = Array.from({ length: 200 }, (_, i) => 'Slide ' + i).join(newline + '---' + newline)
    const slides = parseSlides(source)
    assert.equal(slides.length, 200)
    assert.equal(slideAtCaret(slides, source.indexOf('Slide 199')), 199)
  }
})

// Keep the example readable by preserving blank lines and nested indentation.
test('the starter deck preserves JavaScript formatting', () => {
  const sample = readFileSync(new URL('../src/sample.md', import.meta.url), 'utf8')
  const slides = parseSlides(sample)
  assert.equal(slides.length, 4)
  const code = slides[3].blocks.at(-1)
  assert.equal(code.type, 'code')
  assert.equal(code.lang, 'javascript')
  assert.match(code.value, /\n\nfunction printRoute/)
  assert.match(code.value, /\n    console\.log/)
})

test('adjacent images get separate rows without a blank paragraph', () => {
  const [slide] = parseSlides('Before\n![One][one]  \n![Two](two.png)\n![Three](three.png)\nAfter\n\n[one]: one.png')
  assert.deepEqual(slide.blocks.map(block => block.children.map(node =>
    node.type === 'image' ? node.url : node.value)), [['Before'], ['one.png'], ['two.png'], ['three.png'], ['After']])
})

test('an empty heading remains a heading in the slide model', () => {
  const [slide] = parseSlides('#\n\nText')
  assert.equal(slide.blocks[0].type, 'heading')
  assert.equal(slide.blocks[0].depth, 1)
})

test('image row boundaries drop hard breaks while caption text retains its breaks', () => {
  const [slide] = parseSlides('Before  \n![Photo](photo.png)  \nCaption line one  \nCaption line two')
  assert.deepEqual(slide.blocks.map(block => block.children.map(node => node.type)), [
    ['text'], ['image'], ['text', 'break', 'text'],
  ])
  const [formatted] = parseSlides('![Photo](photo.png) **\\\nCaption line one  \nCaption line two**')
  const caption = formatted.blocks[1].children[0]
  assert.equal(caption.type, 'strong')
  assert.deepEqual(caption.children.map(node => node.type), ['text', 'break', 'text'])
})

test('image insertion stays outside fenced code and preserves its indentation', () => {
  for (const code of [
    '```js\nconst x = 1',
    '~~~\nexample\n```',
    '````\nexample\n```',
    '  ```\n  example',
    '~~~',
  ]) {
    const source = 'Intro\n\n' + code
    assert.equal(imageInsertionOffset(source, parseSlides(source)[0], source.length), 7)
  }
  for (const code of ['```js\nconst x = 1\n```', '~~~\nexample\n  ~~~~  ', '    indented code']) {
    assert.equal(imageInsertionOffset(code, parseSlides(code)[0], code.length), code.length)
  }
})
