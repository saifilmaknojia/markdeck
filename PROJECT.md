# MarkDeck

**Write in Markdown. Present beautifully.**

Help anyone who knows basic Markdown turn an outline into a polished,
editable PowerPoint deck in the browser. Keep the workflow local and simple.
No account, backend, database or AI service is required.

## MVP

1. Start with an editable sample, paste text or open a local .md file.
2. Separate slides with a standalone top-level `---` line. Headings alone
   never split slides. Ignore empty slides and preserve separators inside
   fenced code blocks.
3. Support headings, paragraphs, bulleted and numbered lists, bold, italic
   and fenced code. Preserve code indentation and use a monospace font.
4. Open directly into the Filmstrip editor with light and dark modes.
   Show a live 16:9 preview, cursor tracking, thumbnails and navigation.
   Fullscreen preview supports arrow keys and Escape to return.
5. A first slide starting with `#` gets a clean title layout. Only the unchanged
   sample uses preset artwork (Executive mountains by default, Minimal dunes
   or Midnight stars). A later slide containing just a level-one heading
   gets a centered section layout. All other slides use the content layout.
6. Offer Minimal, Executive and Midnight themes. Let users change the deck's
   font, text, background and accent colors and reset to the preset.
7. Download a .pptx with editable PowerPoint text and lists. Preserve slide
   order, content, styling and layout as closely as font availability allows.

## Design decisions still open

- For overflow, try modest font reduction with a readable minimum, then warn.
  Confirm the threshold and export behavior. Never silently drop text or add slides.

## Technical approach

Use React, TypeScript, Vite and plain CSS. Parse Markdown with Remark into
a shared slide model. Calculate layout once for the browser preview and
PptxGenJS export. Keep slide text editable throughout the process.

## MVP acceptance example

````markdown
# Release notes
December

---

## Changes
- **Faster** preview
- *Editable* slides

```text
---
```
````

Expect two slides. The second retains a literal three-dash code line.
Changing the theme should update both previews and the downloaded deck.
Open the file in PowerPoint and edit a heading to verify editability.

## Later

Draft recovery, images, tables, charts, drag-and-drop editing and syntax
highlighting are deferred. Track priorities in the [future backlog](https://github.com/saifilmaknojia/markdeck/issues?q=is%3Aissue+label%3Afuture).
