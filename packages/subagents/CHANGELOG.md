# Changelog

## [Unreleased]

### Added

- Mouse support in the `/view-subagents` viewer overlay: the wheel scrolls the popup body instead of the chat behind it, and press/click/move are forwarded to the tool rows under the cursor so expand/collapse, aggregate-group toggling, and hover markers behave like they do in the main chat.

### Changed

- Refactor: split the largest `subagent` package functions (tool execution phases, viewer overlay key handling and conversation rendering, batch orchestration and text formatting, input validation, `git_clone` execution, and background finalize/settings helpers) into small helpers to clear `fallow health` complexity findings with no behavior changes.

### Fixed

- The viewer body cache stores `Container.render` as `readonly string[]`. pi-tui 1.6 reuses that array across frames, so the overlay scrolls a copy instead of treating the cache as mutable.
- The viewer popup now renders subagent conversations the same way the host chat does: tool rows resolve their siblings through the overlay (`component-tree` lookups cover a TUI's `overlayStack`), so verb groups, truncation folds, group spacing, and rail markers appear in the popup. Explicit spacers between messages are gone because the message components emit their own leading blanks, matching `chatContainer` layout.
- The viewer duplicated its footer hint row directly below the conversation whenever the transcript was shorter than the viewport: the scroll window sliced the composed header+body+footer array instead of the body alone.

### Removed

- Dead exports found by static analysis: the `SubagentAgentFileOptions` / `SubagentAgentEntry` / `SubagentAgentType` aliases, `SUBAGENT_FALLBACK_AGENT_ID`, `normalizeSubagentAgentId`, `subagentSystemPromptFromCatalog`, `getBackgroundJob`, `readSubagentConcurrencyLimits`, `SUBAGENT_TOOL_UI_TICK_MS`, and the redundant `export type { Component }` re-exports in `viewer/`.

## [0.7.0] - 2026-10-30

### Added

- Configurable `cheap`, `middle`, and `flagship` model tiers and per-persona model selection in `/config` → Subagents (`modelTiers` / `agentModels` in `extensions.json`). The shared child runner applies them to single, batch, background, and workflow calls; explicit call models take precedence, and unset tiers or an empty model selection inherit the current session model. See `docs/subagents/MODELS.md`.
- `subagent`, `subagent_status`, and `git_clone` declare MCP-style annotations (`subagent_status` read-only; `subagent`/`git_clone` open-world). `subagent_status` declares an `outputSchema` and returns its status payload as `structuredContent` for programmatic callers; the payload type is now exported as `SubagentStatusPayload`.

### Fixed

- Type fixes required by the repo-wide `@earendil-works/pi-*` dev-dependency unification to `^0.85.1` ([#150](https://github.com/TwIStOy/pi-extensions/issues/150)): `ReportableUsage` now accepts partial usage snapshots (matching `toPiUsage`'s existing `?? 0` defaults) so `SubagentRunDetails` can be pooled for background usage reporting, `fallbackAgent` is annotated `: string` because `FALLBACK_PERSONA_ID`'s literal type no longer widens, and the schema test's cast includes `type?: unknown` for the current typebox shape.

### Changed

- Model-tier settings now use searchable selectors populated from the live available-model registry, like Summary Model, with a Current session option.
- Shipped personas reference model tiers: `explore` uses `cheap`, `scout` uses `middle`, and `plan` uses `flagship`. `general-purpose` keeps its current-session model default. `/subagents-agents` displays tier resolution and configured persona overrides.
- Child sessions no longer hardcode their extension list (the old `CHILD_SESSION_EXTENSION_FACTORIES` with `protect-secrets` / `extra-tools` / `web-tools` / `toori` / `git-clone` is gone, along with the corresponding package dependencies). Children now load exactly the factories in the shared child-extension registry (`registerChildExtensionFactory` in `@htwang-contrib/common`): this repo's packages self-register when loaded in the parent session — `protect-secrets`, `extra-tools`, `web-tools` and `toori` in their own default exports, `git-clone` from this extension. Consequences: disabling one of those extensions on the parent also removes it from children (previously `protect-secrets` and `extra-tools` were forced into every child even when absent from the parent), and any extension can now join child sessions without changes here.
- `/view-subagents` is now registered only when pi runs in TUI mode (via `registerTuiCommands` from `@htwang-contrib/common`); its viewer is a `ctx.ui.custom` overlay, which resolves `undefined` in RPC mode. `/subagents-agents` stays available in RPC because `ctx.ui.select`/`ctx.ui.editor` dialogs are wired through the RPC protocol.

## [0.6.1] - 2026-09-01

### Added

- `fallback_agent` setting in `~/.agent/subagents/settings.json`: where an unknown `agent_type` is routed. Omitted keeps the current `general-purpose` fallback; any persona id redirects there; `"none"` (or `false`) fails the call closed with an error listing the available types, so a typo can no longer silently run the wrong agent (upstream tintinweb/pi-subagents#183).
- `reportUsage` extension config (`/config` → Subagents, default off): attaches a pi `Usage` to `subagent` / `subagent_status` tool results so pi folds child token + cost spend into the parent session's `getSessionStats()` and `/cost` (under "Tools/summaries"). Background jobs that finish between tool calls accumulate in a per-parent-session pool that drains onto the next `subagent`/`subagent_status` result, so their spend is not lost (upstream tintinweb/pi-subagents#193/#243).
- Malformed persona files now produce a `ctx.ui.notify` warning naming the file when the `subagent` tool builds its catalog, in addition to the catalog's recorded `warnings`.

### Fixed

- The `subagent` parameter schema now requires exactly one of `task` and `tasks`, rejects empty task instructions, and declares every `oneOf` branch as an object for Grok-compatible tool schema validation. Invalid mode parameters still throw a tool execution error, so Pi records `isError: true` and exposes the validation failure clearly.
- `git_clone` abort no longer hangs the subagent run forever. `runGit` previously SIGKILLed only the direct `git` child and waited for the `close` event; a stalled clone leaves `git-remote-http` grandchildren holding the inherited stdio pipes, so `close` never fired, the tool promise never settled, and neither the child session's `abort()` nor the parent's Esc/RPC abort could unblock the run (the parent agent stayed wedged on the pending tool call). `runGit` now spawns `git` in its own process group (`detached: true`), on abort SIGKILLs the whole group, and rejects immediately instead of waiting for pipe closure. Regression test aborts a real clone against a never-responding HTTP server and asserts prompt settlement plus no surviving `git` processes.
- A `subagent` call whose child never started (session setup failure) now fails the tool call instead of returning a success-looking result with error text; pi discards `isError` on returned results, so only a throw is recorded as a failed tool call (upstream tintinweb/pi-subagents#179). Batch mode converts a per-task setup throw into that item's error result so one bad task cannot fail the whole batch.
- The viewer overlay closes on Ctrl+C in addition to Esc, matching pi's `tui.select.cancel` convention (upstream tintinweb/pi-subagents#255).

### Removed

- Removed the `inference-self-host` provider from child-session extension factories.

## [0.6.0] - 2026-08-19

### Changed

- Parent-session feature prompt + persona catalog now register through `@htwang-contrib/common`'s contribution registry (`priority` 100, see `docs/common/SYSTEM-PROMPT-PRIORITIES.md`) instead of returning `{ systemPrompt }` from `before_agent_start`.

## [0.5.0] - 2026-08-12

### Changed

- Shipped personas moved from `packages/subagents/src/agents/` to the monorepo root `agents/` (registered via the root `package.json` `pi.agents`). Discovery is unchanged because `@htwang-contrib/common`'s catalog now includes that shared directory by default; `src/agent-catalog.ts` no longer injects a package-local shipped dir, and this package's `pi.agents` manifest entry was removed.


- Child-session link-record helpers (`recordSubagentStarted`/`appendSubagentLinkRecord`/`subagentParentIndexPath`) moved to `@htwang-contrib/common` (`src/agents/session-links.ts`) as `recordChildSessionStarted`/`recordChildSessionFinished`/`childSessionIndexPath`; `runSubAgent` and the viewer import them from common. `src/paths.ts` now only holds `SUBAGENT_SESSION_DIR`. No behavior change.
- `defaults_by_agent_type` parsing/resolution in `settings.ts` now delegates to `@htwang-contrib/common` (`agents/persona-defaults.ts`); the settings file location and precedence are unchanged.
- The persona catalog (`src/agent-catalog.ts`), child tool allowlists (`src/child-tools.ts`), and the `runSubAgent` execution core (`src/run-agent.ts`) moved to `@htwang-contrib/common` (`agents/agent-personas.ts`, `agents/child-tools.ts`, `agents/child-agent.ts` as `runChildAgent`) so the new `workflow` extension shares the same runner. `src/agent-catalog.ts` remains as a thin wrapper that injects this package's shipped `agents/` directory and keeps the existing `Subagent*` names; `run-agent.ts` keeps its exported surface (`runSubAgent`, `RunSubAgentInput`, `SubagentRunDetails`, message helpers) as a delegating alias. Child sessions now also exclude the `workflow` tool alongside `subagent`/`subagent_status`. No behavior change for `subagent` callers.

## [0.4.0] - 2026-07-31

### Changed

- The extension now skips all registration (tools, commands, event handlers, providers) when disabled via the file-based disable flag (`isExtensionDisabled` from `@htwang-contrib/common`). See `docs/extension-disable/` for file locations and schema.

## [0.3.1] - 2026-07-30

### Fixed

- Accept `thinking: "max"` for subagents. The `THINKING_LEVELS` set in `run-agent.ts` stopped at `xhigh`, so `parseThinking` silently rejected `max` (added to pi's `ThinkingLevel` in 0.80) and the run fell back to the default — even though `inference-self-host`'s GLM-5.2 and DeepSeek thinking-level maps already handle `max`. `max` is now admitted, and both `thinking` tool-parameter descriptions enumerate the valid levels.
- Report a failed final assistant turn as an error instead of a silent success. `extractAssistantText` walked back past an empty failed final turn and returned an *earlier* turn's text as the answer, so a run whose final turn hit a provider error (`stopReason "error"`) or the output-token ceiling with no text (`stopReason "length"`) surfaced as `completed` with a stale or empty result. A new `finalTurnError()` flags those two stop shapes; `runSubAgent` now sets `isError`/`errorMessage` accordingly, and any text the run did produce is still surfaced as partial output (single + batch paths). A clean stop, a tool-call-only/thinking-only ending, and a `length` stop that *did* produce text all stay `completed`.

## [0.3.0] - 2026-07-23

### Fixed

- Register the `inference-self-host` and `inference-v2-self-host` providers inside child (subagent) sessions. Child sessions build a fresh `ModelRuntime` with `noExtensions: true` and only a fixed set of extension factories, so providers registered in the parent were never available to subagents, and personas hardcoding `inference-self-host/deepseek-v4-flash` failed with `No API key found for inference-self-host`.

## [0.2.4] - 2026-07-09

## [0.2.3] - 2026-07-09

## [0.2.2] - 2026-07-07

## [0.2.1] - 2026-07-06

## [0.2.0] - 2026-07-06

### Added

- Added `git_clone` tool (child-session only): clones a remote Git repository (HTTPS or git protocol only) into a managed cache under `/tmp/scout-cache/<owner>-<repo>`. Shallow by default (`--depth 1`); reuses an existing cache as-is. Rejects `file://`, `git+ssh://`, and `ssh://` URLs and runs with `GIT_TERMINAL_PROMPT=0` (no interactive auth). Registered only inside child (subagent) sessions via `CHILD_SESSION_EXTENSION_FACTORIES`, so the primary agent never exposes it.
- Added `scout` subagent persona: read-only agent for external docs and dependency research. Investigates third-party libraries, upstream repositories, and external documentation by cloning repositories into the managed cache (via `git_clone`) or reading docs with `web_search`/`web_fetch`. Counterpart to the local `explore` agent. Runs `isolated: true` with an explicit tool allowlist.

### Changed

- `resolveChildToolNames` now lets a persona declare non-built-in tools (e.g. `git_clone`) that are added on top of the allowed set, while still forbidding `bash`/`edit`/`write` when `isolated: true`. Previously any persona-declared tool not in the built-in read-only/full set was dropped.
