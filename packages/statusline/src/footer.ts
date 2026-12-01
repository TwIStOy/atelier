import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fitSegmentsByPriority, type PrioritizedSegment } from "@htwang-contrib/common/format";
import { ExtensionStatusComponent } from "./components/extension-status.ts";
import { GitComponent, type GitStatus, isGitDirty } from "./components/git.ts";
import { TokensComponent } from "./components/tokens.ts";
import { loadConfig } from "./config.ts";

export interface FooterComponent extends Component {
  dispose?(): void;
  /** Re-read the working tree now (agent run settled, branch changed, config changed). */
  refreshGit?(immediate?: boolean): void;
}

const GIT_COUNTS = [
  ["conflicted", "="],
  ["deleted", "\u2715"],
  ["modified", "!"],
  ["renamed", "\u00bb"],
  ["staged", "+"],
  ["untracked", "?"],
  ["stashed", "$"],
  ["ahead", "\u2191"],
  ["behind", "\u2193"],
] as const;

function countBlock(status: GitStatus): string {
  const parts: string[] = [];
  for (const [key, glyph] of GIT_COUNTS) {
    if (status[key] > 0) parts.push(`${glyph}${status[key]}`);
  }
  return parts.length === 0 ? "" : `[${parts.join(" ")}]`;
}

function branchLabel(status: GitStatus): string {
  if (status.detached) return (status.longHash ?? "detached").slice(0, 7);
  return status.branch ?? "";
}

/**
 * One line: git segment, token totals, then extension statuses. Each segment
 * shrinks to the part that still carries its meaning before the line is cut.
 */
export function renderFooterLine(
  width: number,
  theme: Theme,
  gitStatus: GitStatus | null,
  tokensLine: string | undefined,
  extensionStatusLine: string | undefined,
): string[] {
  const segments: PrioritizedSegment[] = [];

  if (gitStatus) {
    const marker = isGitDirty(gitStatus) ? theme.fg("error", "\u2717") : theme.fg("success", "\u2713");
    const label = branchLabel(gitStatus);
    const counters = countBlock(gitStatus);
    const head = counters ? `${counters} ` : "";
    const branch = theme.fg("muted", label);
    segments.push({
      text: `${head}${branch} ${marker}`,
      compactText: `${head}${theme.fg("muted", label.slice(0, 12))} ${marker}`,
      priority: 1,
      // The branch name is the only part worth cutting: the counters and the
      // marker are what the segment exists for.
      truncate: (_text, maxWidth, ellipsis) => {
        const markerWidth = visibleWidth(marker);
        if (maxWidth < markerWidth) return ellipsis;
        return maxWidth - markerWidth - 1 >= visibleWidth(counters) ? `${counters} ${marker}` : marker;
      },
    });
  }

  if (tokensLine) segments.push({ text: tokensLine, priority: 2 });
  if (extensionStatusLine) segments.push({ text: extensionStatusLine, priority: 0 });
  if (segments.length === 0) return [];

  return [
    fitSegmentsByPriority(segments, width, {
      separator: theme.fg("dim", " | "),
      ellipsis: theme.fg("dim", "\u2026"),
      measure: visibleWidth,
    }),
  ];
}

export function makeFooter(
  ctx: ExtensionContext,
): (tui: TUI, theme: Theme, footerData: ReadonlyFooterDataProvider) => FooterComponent {
  const config = loadConfig();
  const git = config.showGitBranch ? new GitComponent(ctx.cwd) : null;
  const tokens = new TokensComponent(ctx);

  return (tui, theme, footerData) => {
    const extensionStatus = config.showExtensionStatus ? new ExtensionStatusComponent(footerData) : null;
    git?.bindRender(() => tui.requestRender());
    // Pi already watches the HEAD file; a checkout or rebase lands here without
    // polling the working tree ourselves.
    const unsubscribeBranch = footerData.onBranchChange(() => {
      git?.refresh(true);
      tui.requestRender();
    });

    return {
      refreshGit(immediate = false) {
        git?.refresh(immediate);
      },
      dispose() {
        unsubscribeBranch();
        git?.dispose();
      },
      render(width: number): string[] {
        const [tokensLine] = tokens.render(width, theme);
        const [statusLine] = extensionStatus ? extensionStatus.render(width, theme) : [];
        return renderFooterLine(width, theme, git?.current ?? null, tokensLine, statusLine);
      },
      invalidate() {},
    };
  };
}
