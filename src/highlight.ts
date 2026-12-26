import { common, createLowlight } from 'lowlight'
import type { Theme } from './themes'

const highlighter = createLowlight(common)

const palettes = {
  dark: ['#ffb3c1', '#a8d8a8', '#b9c9ff', '#ffd39b'],
  light: ['#9b1740', '#176329', '#254ca0', '#805000'],
}

function luminance(hex: string) {
  const channels = [1, 3, 5].map(i => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
  })
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2]
}

function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (values[1] + .05) / (values[0] + .05)
}

function tokenColor(scope: string, theme: Theme) {
  const index = /keyword|selector|tag|name/.test(scope) ? 0
    : /string|regexp|attr/.test(scope) ? 1
      : /number|literal|symbol|variable/.test(scope) ? 2
        : /comment|title|type|built_in|meta/.test(scope) ? 3 : -1
  if (index < 0) return undefined
  const color = palettes[luminance(theme.text) < .4 ? 'dark' : 'light'][index]
  return contrast(color, theme.text) >= 4.5 ? color : theme.background
}

export function highlightedCode(value: string, language: string | null | undefined, theme: Theme) {
  if (!language || !highlighter.registered(language)) return [{ text: value, color: undefined }]
  const result: { text: string, color: string | undefined }[] = []
  function append(text: string, color: string | undefined) {
    const last = result[result.length - 1]
    if (last && last.color === color) last.text += text
    else result.push({ text, color })
  }
  function visit(node: ReturnType<typeof highlighter.highlight>['children'][number], color?: string) {
    if (node.type === 'text') append(node.value, color)
    else if (node.type === 'element') {
      const classes = Array.isArray(node.properties.className) ? node.properties.className : []
      const scope = classes.map(String).find(name => name.startsWith('hljs-'))?.slice(5) ?? ''
      node.children.forEach(child => visit(child, tokenColor(scope, theme) ?? color))
    }
  }
  highlighter.highlight(language, value).children.forEach(node => visit(node))
  return result
}
