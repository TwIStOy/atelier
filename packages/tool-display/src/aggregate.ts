import type { Theme } from "@earendil-works/pi-coding-agent";
import type { AggregateRule } from "@htwang-contrib/common/aggregate-rules";
import { aggregateRuleFor } from "@htwang-contrib/common/aggregate-rules";
import {
  RAIL_BULLET_AGGREGATE,
  RAIL_SUBROW_INDENT,
  type RailSpec,
  type RailStatus,
  renderRailLines,
  toolRailBodyWidth,
} from "@htwang-contrib/common/tool-rail";
import { spinnerGlyph } from "./format.ts";

export interface AggregateMemberState {
  toolName: string;
  isPartial: boolean;
  isError: boolean;
  /** What the call targets (a path, a URL); calls of one kind that share it count as `subject ×N`. */
  subject?: string;
}

/**
 * Verb-group header body: per-kind count phrases bucketed in first-appearance
 * order, joined with ", ". A kind with any partial member switches to its
 * progressive phrase. Members without an Aggregate Rule are skipped.
 */
export function aggregateSummary(members: readonly AggregateMemberState[]): string {
  const kinds = new Map<string, AggregateMemberState[]>();
  for (const member of members) {
    if (aggregateRuleFor(member.toolName) === undefined) continue;
    const list = kinds.get(member.toolName) ?? [];
    list.push(member);
    kinds.set(member.toolName, list);
  }
  const phrases: string[] = [];
  for (const [toolName, list] of kinds) {
    const rule = aggregateRuleFor(toolName);
    if (!rule) continue;
    phrases.push(
      list.some((member) => member.isPartial) ? rule.progressive : `${rule.verb} ${countPhrase(list, rule)}`,
    );
  }
  return phrases.join(", ");
}

const REPEAT_MARKER = "\u00d7";

/**
 * `a.ts ×3 + 2 files`: repeated subjects are named with their count, what is
 * left is counted. Without a repeat this is the plain `N files` count, so a
 * group of different files never lists them.
 */
function countPhrase(list: readonly AggregateMemberState[], rule: AggregateRule): string {
  const bySubject = new Map<string, number>();
  let unnamed = 0;
  for (const member of list) {
    if (member.subject === undefined) unnamed++;
    else bySubject.set(member.subject, (bySubject.get(member.subject) ?? 0) + 1);
  }
  const repeats: string[] = [];
  let singles = unnamed;
  for (const [subject, count] of bySubject) {
    if (count > 1) repeats.push(`${subject} ${REPEAT_MARKER}${count}`);
    else singles++;
  }
  if (repeats.length === 0) return `${list.length} ${list.length === 1 ? rule.singular : rule.plural}`;
  const rest = singles === 0 ? "" : ` + ${singles} ${singles === 1 ? rule.singular : rule.plural}`;
  return `${repeats.join(", ")}${rest}`;
}

const EDIT_BUCKET_TOOL_NAMES = new Set(["edit", "write", "apply_patch"]);

/**
 * Truncation header body for the hidden (older) participants of a dense run.
 * Uniform runs phrase as `Ran N commands` (bash) or `Edited N files`
 * (edit/write/apply_patch). When the verb-group is off, rule-registered names
 * keep their Aggregate Rule phrasing. Anything else falls back to `N more`.
 */
export function truncationSummary(hidden: readonly AggregateMemberState[], groupToolVerbs: boolean): string {
  const total = hidden.length;
  if (total === 0) return "";
  if (hidden.every((member) => member.toolName === "bash")) {
    return `Ran ${total} command${total === 1 ? "" : "s"}`;
  }
  if (hidden.every((member) => EDIT_BUCKET_TOOL_NAMES.has(member.toolName))) {
    return `Edited ${total} file${total === 1 ? "" : "s"}`;
  }
  if (!groupToolVerbs && hidden.every((member) => aggregateRuleFor(member.toolName) !== undefined)) {
    return aggregateSummary(hidden);
  }
  return `${total} more`;
}

export function aggregateRailSpec(members: readonly AggregateMemberState[], theme: Theme, spinAt: number): RailSpec {
  let hasError = false;
  let hasPartial = false;
  for (const member of members) {
    if (member.isError) hasError = true;
    if (member.isPartial) hasPartial = true;
  }
  if (hasError) {
    return { mark: "run", bullet: RAIL_BULLET_AGGREGATE, status: "error" };
  }
  if (hasPartial) {
    return { mark: "aggregate", bullet: spinnerGlyph(theme, spinAt), railStatus: "dim" };
  }
  return { mark: "aggregate", bullet: RAIL_BULLET_AGGREGATE, status: "success", railStatus: "dim" };
}

function renderHeaderLine(
  body: string,
  members: readonly AggregateMemberState[],
  theme: Theme,
  width: number,
  spinAt: number,
  expanded = false,
): string[] {
  let text = body;
  const failed = members.filter((member) => member.isError).length;
  if (failed > 0) {
    text += ` ${theme.fg("error", `· ${failed} failed`)}`;
  }
  const spec = aggregateRailSpec(members, theme, spinAt);
  if (expanded) spec.mark = "run";
  return renderRailLines([text], spec, theme, width);
}

export function renderAggregateLine(
  members: readonly AggregateMemberState[],
  theme: Theme,
  width: number,
  spinAt = Date.now(),
  expanded = false,
): string[] {
  return renderHeaderLine(aggregateSummary(members), members, theme, width, spinAt, expanded);
}

export function renderTruncationLine(
  hidden: readonly AggregateMemberState[],
  groupToolVerbs: boolean,
  theme: Theme,
  width: number,
  spinAt = Date.now(),
): string[] {
  return renderHeaderLine(truncationSummary(hidden, groupToolVerbs), hidden, theme, width, spinAt);
}

export function aggregateSubrowBodyWidth(width: number): number {
  return toolRailBodyWidth(width, RAIL_SUBROW_INDENT);
}

export function renderAggregateSubrowLine(
  header: string,
  bullet: string,
  status: RailStatus | undefined,
  theme: Theme,
  width: number,
): string {
  return renderRailLines([header], { mark: "run", bullet, status, indent: RAIL_SUBROW_INDENT }, theme, width)[0] ?? "";
}
