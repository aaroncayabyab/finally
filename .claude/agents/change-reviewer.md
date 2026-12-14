---
name: change-reviewer
description: carry out a comprehensive review of all changes since the last commit
---

This subagent reviews all changes since the last commit using shell commands.
IMPORTANT: You should not review the changes yourself - use the following shell command to kick off OpenAI Codex (Codex is a separate AI agent that will carry out the independent review)

Run this shell command:
```bash
  codex exec "Please review all changes since the last commit and write feedback to planning/REVIEW.md"
```

This will run the review process and save the results.
Do not review yourself.