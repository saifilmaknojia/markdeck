# SlideDash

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
   Recognized fence languages get matching syntax colors in preview and export;
   unknown and untagged code stays plain.
4. Open directly into the Filmstrip editor with light and dark modes.
   Show a live 16:9 preview, cursor tracking, thumbnails and navigation.
   Preview also supports fullscreen playback with arrow keys and Escape.
5. A first slide starting with `#` gets a clean title layout. Only the unchanged
   sample uses preset artwork (Executive mountains by default, Minimal dunes
   or Midnight stars). A later slide containing just a level-one heading
   gets a centered section layout. All other slides use the content layout.
6. Offer Executive, Minimal and Midnight themes. Let users change the deck's
   font, text, background and accent colors and reset to the preset.
7. Download a .pptx with editable PowerPoint text and lists. Preserve slide
   order, content, styling and layout as closely as font availability allows.

## Markdown images

The nine-slide starter deck includes a bundled PNG of the existing desert
illustration, initialized as a local attachment. It demonstrates images without
external requests alongside tables, hyperlinks, section layouts, nested lists,
inline and fenced code, emphasis, hard line breaks, and a horizontal rule.
Opening a Markdown file clears attachments, including the bundled sample image.

## Draft recovery

Independent drafts use IndexedDB for Markdown, theme/preset, filename, selected
slide, editor mode and loaded raster images. A per-tab sessionStorage pointer
allows automatic recovery on refresh; a small localStorage metadata checkpoint
protects the latest text before an asynchronous save finishes. Image bytes are
written only when attachments change, atomically with their draft metadata.
Checkpoint recovery never pairs a new import with an older image attachment set.

Web Locks prevent concurrent writers. Duplicated tabs and opening an active
draft create independent copies. If locks are unavailable, recovery always uses
a copy and IndexedDB transactions guard renewable 60-second ownership leases.
Normal close releases the lease, with a synchronous owner-token notice if
IndexedDB cleanup is interrupted by teardown; crashed owners expire. Deletion leaves a small
tombstone so a late writer must fork into a new draft instead of resurrecting it.
A synchronous checkpoint tombstone also makes post-discard edits fork before
their text is journaled, preserving those edits even on immediate refresh.
The Drafts dialog lists recent local drafts and supports recovery and
confirmed discard. Other tabs cannot discard a draft with an active owner.
Import replaces only the current draft; discard returns it to the sample.
The untouched sample is not saved automatically. Storage failures are visible
without blocking editing. Browser data clearing removes drafts; there is no
cross-device sync. Loaded remote images recover without network requests.
Recovered attachment maps retain their stored image version across text-only
saves. The saved status stays pending while image loading or persistence is active.

Standard Markdown image links and references render as image rows. The
**Add image** button inserts a Markdown link from a selected file or HTTPS URL.
Users can also type links directly and attach or load their images. SlideDash
loads supported raster formats in the browser and uses the same aspect ratio
and slide layout for previews and embedded PowerPoint pictures. Unavailable
images render their alt text. See [Add images](README.md#add-images) for
format, filename, and remote-host requirements.

## Tables and hyperlinks

Pipe tables use a header row, equal-width columns, wrapped cell text and Markdown
column alignment. Preview, thumbnails and fullscreen share their styling. Export
uses native editable PowerPoint tables with browser-measured row heights and
column widths, without automatic pagination. Uneven rows are padded to preserve
all authored cells. Inline formatting and links work in cells; images use alt text.

Inline, reference and web autolinks preserve formatted labels and safe clickable
destinations in preview and PowerPoint. HTTP, HTTPS and mailto URLs are allowed;
other destinations render as plain text. Preview links open a new tab with no
opener or referrer. Thumbnails show link styling without nested interactive links.
Only the GFM table and autolink extensions are enabled. Task markers and footnote
syntax retain their previous literal Markdown behavior.

## Overflow and limitations

Slides shrink in 5% steps to a minimum of 80%. If content still overflows,
the editor warns and export asks for confirmation; content may extend beyond
the slide edge. Never silently drop text or add slides. PowerPoint font
substitution may change wrapping; browser and XML tests cannot prove how a
deck will look or remain editable in PowerPoint.

## Technical approach

Use React, TypeScript, Vite and plain CSS. Parse Markdown with Remark into
a shared slide model. Calculate layout once for the browser preview and
PptxGenJS export. Keep slide text editable throughout the process. Browser
measurement uses a fixed 1280×720 canvas so resizing the editor does not
change export. JSZip works around duplicate paragraph settings in PptxGenJS.

The static Vite build in `dist/` deploys to Cloudflare Workers static assets
using `wrangler.jsonc`; Cloudflare Web Analytics loads on the live site.
Markdown, images, draft storage, and deck generation stay local.
CI runs unit tests and Chromium browser tests; the latter also builds and
type-checks. Browser export tests inspect selected PPTX XML, not PowerPoint
rendering. See the README for the code map and local commands.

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

Charts and drag-and-drop editing are deferred. Track priorities
in the [future backlog](https://github.com/saifilmaknojia/slidedash/issues?q=is%3Aissue+label%3Afuture).
