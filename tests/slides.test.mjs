import assert from 'node:assert/strict'
import test from 'node:test'
import { slideAtCaret } from '../src/slides.ts'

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
