# Changelog

## [Unreleased]

### Added

- Multi-harness sharing (see `docs/multi-harness/`): former prompt commands became User-Invoked Skills under `skills/` (`disable-model-invocation`, resources in `references/`), removing `prompts/`, `prompts-resource/`, and the per-harness command shells; a Magpie OpenCode plugin for the opencode2 plugin API (`generate_image` tool plus self-registered `magpie` provider with the dynamic `/v1/models` catalog: labels, limits, pricing, modalities, tool support, and reasoning-effort variants from `supported_reasoning_levels`, sent as `reasoning_effort`) under `harness/opencode/`, deployed as a direct source-file symlink with no build step and no OpenCode config edits; and an idempotent `just deploy-harness` recipe (`scripts/deploy-harness.mjs`) that maintains the `~/.agents/skills` and `~/.cursor/skills` links and prunes links left by retired layouts.

### Changed

- Every extension package now declares `pi.extensions: ["./index.ts"]` pointing at a one-line `export { default } from "./src/index.ts";` re-export, so Pi's startup extension list shows the bare package name instead of `<name>/src`. Pi derives that label from the entry file path: it strips a trailing `index.ts` and then takes the shortest path suffix unique across all loaded extensions, and `src` was never unique.

### Removed

- `moshi-hooks-extra` extension, including its Moshi client, session payload, and summarizer code, plus the `ask_user_question:blocked` event contract in `@htwang-contrib/common` that only it consumed.

### Fixed

- `/implement-many`: detects Rex by `REX_BLOCK` alone and resolves the source session through `rex whoami --json` when `REX_SESSION` is absent, instead of stopping as if no pane environment matched.

## [0.7.0] - 2026-10-30

### Changed

- Upgrade the Pi packages from 0.85.1 to 0.99.1, including native virtual model and classifier APIs.
- `/implement-with-pr`: stops after opening the PR. The babysitting loop (state/CI polling, rebase handling, review-comment reactions and replies) is removed; `/implement-many` descriptions updated to match.

### Added

- `/implement-many`: support Rex sessions with one dedicated tab per worktree and a separate Pi agent pane inside each tab, using explicit session and block IDs for startup and verification.

### Removed

- `herdr`, `gondolin-sandbox`, `permission-system`, `virtual-model`, and `htw-producer` extensions, including their workspace dependencies and extension-specific support code.
- `zai-coding-plan` and `loop-guard` extensions, including Z.AI quota display, Moshi quota forwarding, and shared quota contracts.

## [0.6.1] - 2026-09-01

### Added

- `/land` prompt template: land the current branch from any state — resume detection (uncommitted / pushed / PR open), then commit, push, `gh pr create`, watch CI, rebase on conflicts or base-branch moves, and wait (polling, no busy-loop) until the human merges. Reusable in half-finished sessions; agents never merge or enable auto-merge.

### Changed

- `/implement-many`: pane agents now land their work unattended. After `/implement` they commit and push non-interactively, open a PR via `gh pr create`, watch CI (`gh pr checks --watch`), rebase onto the base branch on conflicts or required updates (`push --force-with-lease` on their own branch only), and keep the PR green until the user merges it — agents never merge or enable auto-merge. The contract is injected at seed time via `--append-system-prompt <file>`.

## [0.2.4] - 2026-07-09

## [0.2.3] - 2026-07-09

## [0.2.2] - 2026-07-07

## [0.2.1] - 2026-07-06

## [0.2.0] - 2026-07-06

### Added

- `experience` extension scaffold (empty entry point reserved for upcoming experience-related tooling).
- `experience` `hide-models`: hide providers/models from the model picker via `/hide-models add|remove|reset|help` or `/config` -> experience; patches `ModelRegistry.prototype.getAvailable`/`getAll` against persisted rules, reads live config so `/config` edits apply immediately, `reset` temporarily unpatches at runtime.
- `scripts/worktree-merged.sh`: report which git worktrees' branches have been merged into a mainline and can be deleted safely; supports `--json` for machine-readable output and `--prune` for removal (see `docs/scripts/worktree-merged.md`).

---
