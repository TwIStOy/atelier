import { dirname } from "node:path";
import {
  getMarkdownTheme,
  type MarkdownTransformContext,
  type MarkdownTransformer,
  type ParsedSkillBlock,
  SkillInvocationMessageComponent,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  Markdown,
  type MarkdownTheme,
  type TuiMouseEvent,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { trimTrailingEmpty } from "@htwang-contrib/common/format";
import { captureHostKeyText, keyText } from "@htwang-contrib/common/key-text";
import { RAIL_BULLET_SINGLE, renderRailLines, toolRailBodyWidth } from "@htwang-contrib/common/tool-rail";

type SkillInvocationPatchThis = {
  expanded: boolean;
  skillBlock: ParsedSkillBlock;
  markdownTheme?: MarkdownTheme;
  markdownTransformers?: readonly MarkdownTransformer[];
  messageId?: string;
  timestamp?: string;
  setExpanded(expanded: boolean): void;
  invalidate(): void;
};

type SkillRailKey = [
  boolean,
  number,
  Theme,
  MarkdownTheme | undefined,
  readonly MarkdownTransformer[] | undefined,
  string | undefined,
  string | undefined,
];

type SkillInvocationProto = {
  __patched?: boolean;
  __getTheme?: () => Theme | undefined;
  render: (this: SkillInvocationPatchThis, width: number) => readonly string[];
  handleMouse: (this: SkillInvocationPatchThis, event: TuiMouseEvent) => { handled: boolean } | undefined;
  invalidate: (this: SkillInvocationPatchThis) => void;
};

interface SkillRailCacheEntry {
  key: SkillRailKey;
  lines: readonly string[];
}

const skillRailCache = new WeakMap<object, SkillRailCacheEntry>();

function skillBody(block: ParsedSkillBlock): string {
  const notice = `References are relative to ${dirname(block.location)}.\n\n`;
  return block.content.startsWith(notice) ? block.content.slice(notice.length) : block.content;
}

function headerLine(block: ParsedSkillBlock, expanded: boolean, paint: Theme, width: number): string {
  const name = paint.fg("toolTitle", paint.bold(block.name));
  if (expanded) return truncateToWidth(name, width, "…");
  const lines = trimTrailingEmpty(skillBody(block).split("\n")).length;
  const count = paint.fg("dim", ` · ${lines} line${lines !== 1 ? "s" : ""}`);
  const expandKey = keyText("app.tools.expand");
  const hint = expandKey ? paint.fg("muted", ` (${expandKey} to expand)`) : "";
  const candidates = [`${name}${count}${hint}`, `${name}${count}`, name];
  return candidates.find((candidate) => visibleWidth(candidate) <= width) ?? truncateToWidth(name, width, "…");
}

function applyTransformer(
  transformer: MarkdownTransformer,
  markdown: string,
  context: MarkdownTransformContext,
): string {
  try {
    const transformed = transformer(markdown, context);
    return typeof transformed === "string" ? transformed : markdown;
  } catch {
    return markdown;
  }
}

function bodyLines(component: SkillInvocationPatchThis, width: number): readonly string[] {
  const context: MarkdownTransformContext = {
    messageType: "custom",
    isStreaming: false,
    availableWidth: width,
    messageId: component.messageId,
    timestamp: component.timestamp,
  };
  const markdown = (component.markdownTransformers ?? []).reduce(
    (text, transformer) => applyTransformer(transformer, text, context),
    skillBody(component.skillBlock),
  );
  return new Markdown(markdown, 0, 0, component.markdownTheme ?? getMarkdownTheme()).render(width);
}

function renderKey(component: SkillInvocationPatchThis, width: number, active: Theme): SkillRailKey {
  return [
    component.expanded,
    width,
    active,
    component.markdownTheme,
    component.markdownTransformers,
    component.messageId,
    component.timestamp,
  ];
}

function sameKey(a: SkillRailKey, b: SkillRailKey): boolean {
  return a.every((value, index) => value === b[index]);
}

function renderSkillRail(component: SkillInvocationPatchThis, width: number, paint: Theme): string[] {
  const bodyWidth = Math.max(1, toolRailBodyWidth(width));
  const header = headerLine(component.skillBlock, component.expanded, paint, bodyWidth);
  const body = component.expanded ? trimTrailingEmpty(bodyLines(component, bodyWidth)) : [];
  return renderRailLines(
    [header, ...body],
    { mark: "run", bullet: RAIL_BULLET_SINGLE, status: "success" },
    paint,
    width,
  );
}

export function patchSkillInvocationRender(getTheme: () => Theme | undefined): void {
  captureHostKeyText();

  const proto = SkillInvocationMessageComponent.prototype as unknown as SkillInvocationProto;
  proto.__getTheme = getTheme;

  if (proto.__patched) return;

  const originalRender = proto.render;
  const originalInvalidate = proto.invalidate;
  proto.invalidate = function (this: SkillInvocationPatchThis): void {
    skillRailCache.delete(this);
    originalInvalidate.call(this);
  };
  proto.render = function (this: SkillInvocationPatchThis, width: number): readonly string[] {
    const active = proto.__getTheme?.();
    if (!active) return originalRender.call(this, width);
    const key = renderKey(this, width, active);
    const cached = skillRailCache.get(this);
    if (cached && sameKey(cached.key, key)) return cached.lines;
    const lines = renderSkillRail(this, width, active);
    skillRailCache.set(this, { key, lines });
    return lines;
  };
  proto.handleMouse = function (this: SkillInvocationPatchThis, event: TuiMouseEvent) {
    if (event.type !== "click" || event.button !== "left") return undefined;
    this.setExpanded(!this.expanded);
    return { handled: true };
  };
  proto.__patched = true;
}
