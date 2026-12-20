import type { ListItem, Nodes } from 'mdast'

// Blockquotes are transparent in the slide preview. A leading list inside
// one still needs a separate marker for its parent list item.
export function needsMarker(item: ListItem) {
  let first: Nodes | undefined = item.children[0]
  while (first?.type === 'blockquote') first = first.children[0]
  return !first || first.type === 'list' || first.type === 'thematicBreak'
}
