import assert from 'node:assert/strict'
import test from 'node:test'
import { slideAtCaret, slideForSelection } from '../src/slides.ts'

test('preview follows the active end of a selection across slides', () => {
  const range = { value: 'First\n---\nSecond', selectionStart: 2, selectionEnd: 13 }
  assert.equal(slideForSelection({ ...range, selectionDirection: 'forward' }), 1)
  assert.equal(slideForSelection({ ...range, selectionDirection: 'backward' }), 0)
})

test('deleting a newline can change slides at the same caret offset', () => {
  const source = 'First\n---\nSecond\n---\nThird'
  const caret = source.indexOf('\nSecond')
  assert.equal(slideAtCaret(source, caret), 1)
  const edited = source.slice(0, caret) + source.slice(caret + 1)
  assert.equal(slideAtCaret(edited, caret), 0)
})

test('a partial line at the caret cannot create a slide break', () => {
  const source = '# First\n---not a break\n---\n# Second'
  assert.equal(slideAtCaret(source, source.indexOf('not')), 0)
  assert.equal(slideAtCaret(source, source.indexOf('# Second')), 1)
})

test('ignore empty slides and accept whitespace after a separator', () => {
  const source = '---\nFirst\n---  \n---\nSecond'
  assert.equal(slideAtCaret(source, source.indexOf('First')), 0)
  assert.equal(slideAtCaret(source, source.length), 1)
})
