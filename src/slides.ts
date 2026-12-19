export const slideBreak = /^---[ \t]*$/gm

export function slideForSelection(field: Pick<HTMLTextAreaElement,
  'value' | 'selectionStart' | 'selectionEnd' | 'selectionDirection'>) {
  const caret = field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd
  return slideAtCaret(field.value, caret)
}

export function slideAtCaret(source: string, caret: number) {
  let start = 0
  let index = 0
  // Match whole lines before comparing offsets so a partial line can't become a break.
  for (const match of source.matchAll(slideBreak)) {
    if (match.index + 3 > caret) break
    if (source.slice(start, match.index).trim()) index++
    start = match.index + match[0].length
  }
  return index
}
