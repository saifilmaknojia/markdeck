# SlideDash

**Write in Markdown. Present beautifully.**

[Try SlideDash →](https://slidedash.novaloom.workers.dev)

SlideDash is a browser workspace for turning Markdown into slides. Write, paste
or open a local `.md` file. Separate slides with `---` on its own line.
Markdown, local images, and PowerPoint generation stay in your browser.
Edits are saved locally so refreshing restores the current tab's draft.
The nine-slide sample demonstrates tables, links, a bundled desert image,
section layouts, nested lists, formatting, code, line breaks, and a horizontal rule.
Its image is available immediately without loading anything from an external host.

## Draft recovery

SlideDash protects the current tab across refresh, including force refresh.
It restores Markdown, theme and selected preset, filename, selected slide,
editor light/dark mode, and loaded image bytes without refetching remote images.
Separate tabs stay independent; duplicating a tab copies its current draft.
The untouched sample is not saved until changed.

**Start fresh** clears only this tab's saved draft and returns to the sample,
after confirmation. Opening a Markdown file replaces only this tab's content
and clears its previous image attachments.

Wait for **Draft saved in this browser** before refreshing after adding images.
Text is checkpointed synchronously; image bytes save asynchronously. Storage
failures remain visible and leave editing available. If image recovery fails,
the text still opens with a warning to attach or load the images again.

There is no saved-drafts library or guarantee of recovery after closing a tab
or browser. Download your Markdown for longer-term saving. Recovery stays local
to this browser and site; it does not sync across devices. Image snapshots remain
in browser storage so resetting one tab cannot break another tab's images.
Clearing this site's browser data removes both drafts and cached images.

Click the preview canvas or a thumbnail and press ← or → to change slides.
Click **Preview** for fullscreen playback. Press Escape to return to the editor.
Double-click a thumbnail or press Shift+Enter on it to edit its Markdown. On desktop, drag the divider
or focus it and use ← or →. Double-click or press Enter to reset its position.

Use **Theme** to choose Executive, Minimal or Midnight. Change the deck font,
accent, text and background colors, or reset the selected preset. The sun/moon
switch changes the editor only. Code stays monospace. The untouched sample
opens with Executive mountains. Minimal shows dunes and Midnight shows a
starry sky. Editing the sample or customizing the preset gives a clean title.

## Add images

Click **Add image** beside **Open**. Choose a local file or paste a direct HTTPS
image URL and click **Load and insert**. SlideDash inserts an editable Markdown
image link into the selected slide.

- For a local link you typed, such as `![Trail map](assets/trail.png)`, click
  **Choose files for local image links** and choose `trail.png`. Use a unique
  filename for each distinct path in the deck.
- For a remote image link you typed, click **Load linked image** below the editor toolbar.
  Loading a linked image contacts its host, which can see your IP address.
  SlideDash sends requests without cookies or a referrer. The host must allow
  cross-origin access over HTTPS and serve the image directly.
- PNG, JPEG, GIF, and WebP files up to 10 MB and 16 megapixels are supported. Animated images use
  a still frame. SlideDash reduces images to at most 1,920 pixels on their longest side,
  fits them to the slide while keeping their proportions,
  and embeds the loaded image bytes in the PowerPoint file. Missing or invalid
  images use their alt text, or “Image unavailable” if the alt text is empty.

Reference-style Markdown images also work. An image inside a text line gets
its own row. Add local files again after opening a different Markdown file.

## Status

The preview and thumbnails support headings, paragraphs, lists, bold, italic
and fenced code. A line of `---` inside code stays on the same slide.
Add a language after the opening fence (for example, ` ```js ` or ` ```python `)
to color supported languages in the preview and PowerPoint. Unknown or omitted
languages remain plain text; code is never executed.
Click **Export** to download a 16:9 PowerPoint file. Headings, text, list
items and code stay editable. Export runs locally. SlideDash warns before
exporting content that extends below the slide. Font substitution in
PowerPoint can change wrapping.
See the [MVP issues](https://github.com/saifilmaknojia/slidedash/issues?q=is%3Aissue+label%3Amvp) for progress.

## Tables and hyperlinks

Use pipe tables with a header and a delimiter row. Colons set column alignment:

```markdown
| Resource | Status | Count |
| :--- | :---: | ---: |
| [SlideDash](https://github.com/saifilmaknojia/slidedash) | **Ready** | 3 |
| Documentation | *Draft* | 1 |
```

Tables use equal-width columns and wrap long cells. Bold, italic, inline code,
and links work inside cells. Rows with missing cells are padded; extra cells
add columns so their content is preserved. Images inside cells display their
alt text. Tables remain editable PowerPoint tables, with the preview's measured
column widths and row heights. Crowded tables use the usual slide shrinking
and overflow warnings; SlideDash never splits a table across new slides.

Links such as `[Read more](https://example.com)` and `[Email](mailto:hello@example.com)`
are underlined and clickable in the preview, fullscreen playback, and PowerPoint.
Reference links (`[Read more][docs]` with `[docs]: https://example.com` elsewhere in
the document) and web autolinks also work. Clicking a preview link opens a new
tab. Only absolute HTTP, HTTPS, and mailto destinations are clickable; other
destinations keep their visible text. Relative paths and slide links are not supported.

## Run locally

With Node.js 26 and npm, run `npm ci` once, then `npm run dev` and open
the local address Vite prints. Run `npm test` for the parser, layout and export checks
and `npm run build` to type-check and build.
Run `npm run test:browser` for the Playwright browser checks (install Chromium
with `npx playwright install chromium` first).

## Follow an edit through the code

1. [main.tsx](src/main.tsx) imports [sample.md](src/sample.md) with Vite's
   `?raw` suffix, which reads the file as text. Typing or opening a local
   file updates the same React state. [drafts.ts](src/drafts.ts) saves tab-specific
   text/settings in sessionStorage and immutable image snapshots in IndexedDB.
2. [slides.ts](src/slides.ts) uses Remark to turn the text into a tree of
   headings, paragraphs, lists and other Markdown blocks, with the GFM table
   and autolink extensions. Task markers and footnotes keep their original literal
   syntax. It groups those
   blocks into slides and records where each slide begins in the editor.
3. [Divider.tsx](src/Divider.tsx) handles dragging and keyboard resizing.
4. [layout.ts](src/layout.ts) chooses the layout and sizes in slide units.
5. [Slide.tsx](src/Slide.tsx) renders the blocks for both the preview and
   thumbnails. For example, a `strong` node becomes bold text. Code blocks
   keep their language tag for future highlighting. [images.ts](src/images.ts)
   resolves selected files and approved remote sources into raster images.
6. [style.css](src/style.css) sets layout, colors and fonts. Slide text
   scales with the width of each preview or thumbnail using `cqw` units.
7. [ThemeMenu.tsx](src/ThemeMenu.tsx) edits the shared settings from
   [themes.ts](src/themes.ts). Both preview and export use the same colors.
8. [powerpoint.ts](src/powerpoint.ts) measures a copy of each slide at a
   fixed width so resizing the editor does not change the download. PptxGenJS
   writes editable text boxes and tables, preserves safe hyperlinks, and embeds the measured images.
   [links.ts](src/links.ts) shares destination validation between preview and export. JSZip removes duplicate paragraph settings
   that PptxGenJS 4.0.1 writes on mixed-format lines.

Try adding a line of `---` inside the last slide's code fence, then move it
after the heading. [The tests](tests/slides.test.mjs) cover these slide boundaries.
[GitHub Actions](.github/workflows/ci.yml) installs locked dependencies,
runs the unit and browser tests, and builds the app on pull requests and
pushes to main.

- [Product requirements and sample deck](PROJECT.md)
- [Development workflow](AGENTS.md)
