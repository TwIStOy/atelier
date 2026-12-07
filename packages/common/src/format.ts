export function truncateDisplay(text: string, maxLen: number, ellipsis = "…"): string {
  if (typeof text !== "string") return "";
  if (text.length <= maxLen) return text;
  const e = ellipsis.length;
  const take = Math.max(0, maxLen - e);
  return text.slice(0, take) + ellipsis;
}

export function shortenPath(path: string): string {
  if (typeof path !== "string") return "";
  const home = process.env.HOME;
  if (home && path.startsWith(home)) return `~${path.slice(home.length)}`;
  return path;
}

export function formatTokens(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

export function formatTokenUsageArrows(input: number, output: number): string {
  return `↑${formatTokens(input)} ↓${formatTokens(output)}`;
}

export type UsageStressLevel = "high" | "medium" | "low";

export function usagePercentStressLevel(percent: number): UsageStressLevel {
  if (percent > 80) return "high";
  if (percent > 50) return "medium";
  return "low";
}

export function formatTokenUsageSummaryLine(input: number, output: number, contextPercent?: number | null): string {
  let line = `Tokens: ${formatTokenUsageArrows(input, output)}`;
  if (contextPercent != null) {
    line += ` · context ${Math.round(contextPercent)}%`;
  }
  return line;
}

export function formatElapsedSeconds(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h < 24) return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh > 0 ? `${d}d ${rh}h` : `${d}d`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

export function formatCwd(cwd: string): string {
  return shortenPath(cwd);
}

export function formatProgressBar(usagePct: number, width: number): string {
  const pct = Math.max(0, Math.min(100, usagePct));
  const filled = Math.round((pct / 100) * width);
  const empty = width - filled;
  return `[${"█".repeat(filled)}${"░".repeat(empty)}]`;
}

export function trimTrailingEmpty(lines: readonly string[]): string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1] === "") end--;
  return lines.slice(0, end);
}

export interface PrioritizedSegment {
  text: string;
  /** Higher values survive longer when the line must shrink. */
  priority: number;
  /**
   * Shorter form swapped in before any segment is truncated or dropped, in
   * ascending priority order. Fitting uses it only when it actually narrows
   * the segment: `measure(compactText)` must be smaller than `measure(text)`.
   */
  compactText?: string;
  /**
   * Segment-aware truncation replacing the generic one. To truncate the
   * segment's own prefix (branch name, path) instead of its tail.
   */
  truncate?: (text: string, maxWidth: number, ellipsis: string) => string;
}

export interface SegmentFitOptions {
  separator?: string;
  ellipsis?: string;
  /** Measure a segment's visible width. Defaults to character length. */
  measure?: (text: string) => number;
  /** Truncate a segment to a width. Defaults to {@link truncateDisplay}. */
  truncate?: (text: string, maxWidth: number, ellipsis: string) => string;
  /**
   * Order in which compact forms are tried. `"input"` (default) follows the
   * display order, `"priority"` spends the shortest forms on the most
   * important segments first.
   */
  compactOrder?: "input" | "priority";
  /**
   * Visible width of the gap between two surviving segments, which may differ
   * from the separator width when a row renders its sides differently.
   */
  gapWidth?: (previousIndex: number, nextIndex: number) => number;
}

interface FitSlot {
  index: number;
  text: string;
  compactText?: string;
  priority: number;
  truncate?: PrioritizedSegment["truncate"];
  width: number;
}

/**
 * Join prioritized segments into a single line that fits `maxWidth`. Segments
 * are compacted first, then the lowest-priority ones are shrunk, then dropped,
 * and only a lone survivor is hard-truncated. Display order follows the input
 * order; dropped or shrunk slots come back as empty strings at their index.
 *
 * Provide `measure`/`truncate` when segments carry ANSI colors or wide (CJK)
 * characters — the defaults operate on raw character length.
 */
export function fitSegmentsByPriority(
  segments: readonly PrioritizedSegment[],
  maxWidth: number,
  options?: SegmentFitOptions,
): string {
  if (segments.length === 0 || maxWidth <= 0) return "";
  const separator = options?.separator ?? " | ";
  const ellipsis = options?.ellipsis ?? "…";
  const measure = options?.measure ?? ((text: string) => text.length);
  const truncate = options?.truncate ?? truncateDisplay;
  const sepWidth = measure(separator);

  const items: FitSlot[] = segments.map((seg, index) => ({
    index,
    text: seg.text,
    compactText: seg.compactText,
    priority: seg.priority,
    truncate: seg.truncate,
    width: measure(seg.text),
  }));
  const totalWidth = () => {
    const active = items.filter((item) => item.text !== "");
    return active.reduce(
      (width, item, position) =>
        width +
        item.width +
        (position === 0 ? 0 : (options?.gapWidth?.(active[position - 1]!.index, item.index) ?? sepWidth)),
      0,
    );
  };

  if (totalWidth() > maxWidth) {
    const compactor =
      options?.compactOrder === "priority"
        ? (a: FitSlot, b: FitSlot) => a.priority - b.priority || a.index - b.index
        : (a: FitSlot, b: FitSlot) => a.index - b.index;
    for (const item of [...items].sort(compactor)) {
      if (item.compactText === undefined) continue;
      const compactWidth = measure(item.compactText);
      if (compactWidth >= item.width) continue;
      item.text = item.compactText;
      item.width = compactWidth;
      item.compactText = undefined;
      if (totalWidth() <= maxWidth) break;
    }
  }

  // Shrink the least important segment that still has room to give. A pass
  // that makes no progress drops the worst segment instead, so a `truncate`
  // that cannot shrink its input can never spin here forever.
  let previousWidth = Number.POSITIVE_INFINITY;
  while (items.filter((item) => item.text !== "").length > 1 && totalWidth() > maxWidth) {
    const active = items.filter((item) => item.text !== "");
    const currentWidth = totalWidth();
    const target = active.reduce((worst, item) => (item.priority < worst.priority ? item : worst));
    const available = maxWidth - (currentWidth - target.width);
    if (currentWidth >= previousWidth || available <= measure(ellipsis)) {
      target.text = "";
      target.width = 0;
      continue;
    }
    if (available >= target.width) break;
    previousWidth = currentWidth;
    const shrunk = target.truncate
      ? target.truncate(target.text, available, ellipsis)
      : truncate(target.text, available, ellipsis);
    target.text = shrunk;
    target.width = measure(shrunk);
  }

  const surviving = items.filter((item) => item.text !== "");
  if (surviving.length === 1 && totalWidth() > maxWidth) {
    const only = surviving[0]!;
    only.text = only.truncate ? only.truncate(only.text, maxWidth, ellipsis) : truncate(only.text, maxWidth, ellipsis);
    only.width = measure(only.text);
  }

  return items
    .map((item) => item.text)
    .filter((text) => text !== "")
    .join(separator);
}
