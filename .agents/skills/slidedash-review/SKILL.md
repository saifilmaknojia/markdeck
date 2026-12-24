---
name: slidedash-review
description: Independently review a SlideDash diff for defects, regressions and missing tests before merge.
---

# Review a SlideDash change

Read PROJECT.md and the issue. Inspect the actual diff against the supplied
base, including pending edits when requested. Trace affected callers and tests.
Work read-only. Leave fixes and GitHub comments to the lead.

Focus on risks introduced by this change. Check relevant paths only.

- Parsing: a top-level separator must work after text without consuming
  code fences, treating a heading as a break or creating blank slides.
- Rendering: compare the model consumed by preview and export. Look for
  divergent coordinates, units, font scaling, wrapping or lost formatting.
- Export: flag rasterized slide text, lost indentation and silent clipping.
- Input: trace untrusted content to DOM sinks and network requests.
- Scope: flag unnecessary dependencies or abstractions with concrete costs.

Report actionable findings in severity order. Include file and line, triggering
input, impact and a suggested fix or regression test. Skip style preferences.
If clear, say so and identify any important unexamined paths.
