import type { ListItem } from 'mdast'

// Only ordinary paragraphs can safely carry a list marker in their own
// PowerPoint text box. Other items need a marker styled like the parent li,
// independent of nested content, invisible definitions or code formatting.
export function needsMarker(item: ListItem) {
  return item.children.find(child => child.type !== 'definition')?.type !== 'paragraph'
}
