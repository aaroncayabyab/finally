# Review of changes since HEAD

Reviewed all tracked changes and all four untracked files present at review time: the README, Claude settings, reviewer agent, marketplace manifest, plugin manifest, and Stop hook. No application implementation exists yet.

## Findings

### [P2] Give the automated reviewer explicit permission to write its report

**Location:** `independent-reviewer/hooks/hooks.json:8`; also `.claude/agents/change-reviewer.md:12`.

Both entry points invoke plain `codex exec` while asking the agent to write `planning/REVIEW.md`. With the default Codex configuration, non-interactive execution uses a read-only sandbox, so the review can run but cannot create or update its promised report. The Claude Bash allow rule does not configure the child Codex sandbox. This can work on a machine with a writable user configuration but is not reproducible on a default installation.

Pass `--sandbox workspace-write` in both commands, or change the prompt to return the complete report and capture it using `--output-last-message planning/REVIEW.md`. See the [Codex non-interactive permissions documentation](https://learn.chatgpt.com/docs/non-interactive-mode#permissions-and-safety).

### [P2] Register the marketplace before enabling its plugin

**Location:** `.claude/settings.json:7-8`.

The shared settings enable `independent-reviewer@ac-tools`, but do not register the `ac-tools` marketplace. Merely including `.claude-plugin/marketplace.json` in the checkout does not register it with a fresh Claude Code installation. A contributor without the author's existing marketplace registration therefore will not get the intended Stop hook from these settings alone.

Add a suitable `extraKnownMarketplaces` entry for the repository's marketplace, or document the marketplace registration and plugin installation commands as prerequisites. Validate the setup with an installation that has no existing `ac-tools` registration. See the [Claude Code marketplace settings documentation](https://code.claude.com/docs/en/settings-reference#extraknownmarketplaces).

### [P2] Label the quick start as future instructions until its files exist

**Location:** `README.md:17-41`.

The Quick start presents commands as runnable now, but neither start script, neither stop script, nor the Dockerfile exists in this checkout. A reader following either startup path immediately fails. The general planning status note does not explicitly explain that all of these commands are unavailable. The direct Docker alternative also assumes `.env` exists, although its creation is described only as a side effect of the missing start script.

Rename this section to indicate that it describes the planned startup flow and state locally that the commands will work only after the packaging milestone. Until then, give readers the currently available action: consult `planning/PLAN.md`. When publishing a runnable Docker path, include an explicit `.env.example` to `.env` copy step for users who skip the scripts.

## Validation

- Compared tracked changes against `HEAD` and inspected every untracked file.
- Checked the README against `planning/PLAN.md` and `.env.example`; its architecture and configuration summaries otherwise match the specification.
- Parsed all four changed/new JSON files successfully.
- Confirmed the documented scripts, Dockerfile, frontend, backend, and test directory are absent.
- Ran `git diff --check`: passed.
- Checked the installed `codex exec --help` and the linked vendor documentation for the execution and marketplace behavior above.
- No application tests or Docker build could run because their implementation files do not exist. The Stop hook was inspected rather than invoked, to avoid launching a second review.
