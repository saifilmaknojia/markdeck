import assert from 'node:assert/strict'
import test from 'node:test'
import { safeLink } from '../src/links.ts'

test('web and email destinations are absolute and normalized', () => {
  assert.equal(safeLink('HTTPS://Example.COM/path?q=1#section'), 'https://example.com/path?q=1#section')
  assert.equal(safeLink('http://example.com'), 'http://example.com/')
  assert.equal(safeLink('mailto:hello@example.com?subject=Hi'), 'mailto:hello@example.com?subject=Hi')
})

test('unsafe, relative, malformed and control-character destinations stay inert', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,hello', 'file:///etc/passwd',
    '//example.com', '/relative', '#fragment', 'https://', 'https://[bad', 'mailto:',
    ' https://example.com', 'https://exa\nmple.com', 'java\tscript:alert(1)']) {
    assert.equal(safeLink(url), undefined, url)
  }
})
