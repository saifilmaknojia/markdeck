# MarkDeck commit attribution

For every commit that includes work by Codex, keep the human contributor
as the primary Git author. Add the following trailer exactly once at the
end of the commit message, separated from the message by a blank line.

```text
Co-authored-by: Codex <267193182+codex@users.noreply.github.com>
```

When squash-merging a pull request, preserve the trailer in the final
commit message. Omit it for work created entirely by humans.
