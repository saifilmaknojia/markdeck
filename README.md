# MarkDeck

**Write in Markdown. Present beautifully.**

MarkDeck is a browser workspace for turning Markdown into slides. Write, paste
or open a local `.md` file. Separate slides with `---` on its own line.
Your content stays in your browser. Refreshing resets the sample deck.

## Status

The preview and thumbnails support headings, paragraphs, lists, bold, italic
and fenced code. A line of `---` inside code stays on the same slide.
Fullscreen and PowerPoint export are planned.
See the [MVP issues](https://github.com/saifilmaknojia/markdeck/issues?q=is%3Aissue+label%3Amvp) for progress.

## Run locally

With Node.js 26 and npm, run `npm ci` once, then `npm run dev` and open
the local address Vite prints. Run `npm test` for the parser and cursor checks
and `npm run build` to type-check and build.

- [Product requirements and sample deck](PROJECT.md)
- [Development workflow](AGENTS.md)
