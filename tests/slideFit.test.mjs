import test from 'node:test'
import assert from 'node:assert/strict'
import { fitSlide } from '../src/slideFit.ts'

test('uses the largest configured size that fits', () => {
  assert.deepEqual(fitSlide(() => false), { scale: 1, overflows: false })
  assert.deepEqual(fitSlide(scale => scale > .9), { scale: .9, overflows: false })
})

test('reports overflow if text does not fit at the minimum size', () => {
  assert.deepEqual(fitSlide(() => true), { scale: .8, overflows: true })
})
