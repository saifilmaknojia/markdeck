# Working on MarkDeck

Read [PROJECT.md](PROJECT.md) and the relevant issue before changing behavior.
The user owns product direction and UX. Discuss significant design, architecture
or dependency changes first. Handle routine implementation decisions directly.

## Engineering

- Keep changes focused. Prefer native browser features and existing dependencies.
- Use strict TypeScript, React function components, plain CSS and npm.
- Keep parsing and layout independent of React. Share slide data, positions
  and theme values between preview and export.
- Treat pasted and imported Markdown as untrusted. Never execute embedded HTML
  or scripts, or upload user content.

## Verification

- Test changed behavior and add regression cases for bug fixes when practical.
- Run relevant checks defined in package.json, including type checks, lint,
  tests and production build when available. Inspect UI changes in a browser.
- For small changes, work solo. For substantial logic changes, delegate an
  independent review using $markdeck-review. For user-visible behavior or
  export changes, delegate QA using $markdeck-validate when it adds value.
- Give each subagent the issue, diff scope and acceptance criteria. Run them
  in parallel when independent. Only the lead edits tracked files or GitHub.
- If delegation is unavailable, perform the checks locally and say so.
  Investigate findings, fix confirmed defects and rerun affected checks.

## Overnight tasks

For unattended overnight work on a local Mac, start `caffeinate -i -t 7200`
in the background and track its PID. Stop only that process when the task
finishes, fails or is cancelled. Let the two-hour limit expire without renewal.
Skip this for interactive sessions and cloud tasks.

## GitHub

- Start from current main on codex/<issue>-<topic> or codex/<topic>.
- Keep PRs focused. Link relevant issues, summarize checks and include
  screenshots for visible changes. Group speculative ideas in the backlog.
- Reply inline before resolving review threads. Start with **Fixed by Codex:**
  and the commit and checks, or **Responded by Codex:** and the rationale.
  Check for automatic Copilot review before requesting review or re-review.
- Use descriptive commits. Open ready PRs by default. Start with **Written by Codex:**
  and a plain-language summary of what changed for the user. List every changed
  file with one short explanation each. Include checks and the linked issue.
  Share the preview and a short guide to changed files and one useful lesson.
  Merge only with user authorization, always by squash. Never force-push main.
- Keep the human contributor as primary author. For Codex-assisted commits,
  including the final squash, add this trailer exactly once after a blank line.
  Omit it for entirely human work.

```text
Co-authored-by: Codex <267193182+codex@users.noreply.github.com>
```

Minimize token use, including tool output. Lead with the outcome, checks, risks and any
decision the user needs to make. Skip repeated plans and raw logs.
