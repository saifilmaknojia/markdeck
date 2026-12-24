---
name: slidedash-validate
description: Test SlideDash behavior against acceptance criteria, including browser preview and editable PPTX export.
---

# Validate SlideDash behavior

Use the issue and PROJECT.md as expected behavior. Run relevant available
checks and exercise affected flows independently. Keep test downloads in
temporary storage. Leave source files, Git and GitHub unchanged.

Choose checks according to the change.

- Start with the sample in PROJECT.md. Confirm two slides and a literal
  separator in the code block. Try empty input, repeated breaks, CRLF,
  headings without breaks and indented code inside fences.
- In the browser, edit both slides. Check cursor tracking, navigation,
  theme reset, and long lines or lists that trigger overflow.
- Export the same deck. Compare order, text, styling and positions with
  the preview. Inspect ppt/presentation.xml and its relationships for order,
  then slide XML for native text runs, list properties and code whitespace.
- When PowerPoint is available, open the deck, check wrapping and edit a
  heading. XML inspection alone cannot verify appearance or interactive edits.

Report passes, failures and unverified checks separately. Give minimal
reproduction steps and expected versus actual results for failures.
