import { fileURLToPath } from "node:url";
import {
  type ExtensionAPI,
  type ExtensionContext,
  getMarkdownTheme,
  initTheme,
  type MarkdownTransformContext,
  type ParsedSkillBlock,
  SessionManager,
  SkillInvocationMessageComponent,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import type * as Common from "@htwang-contrib/common";
import type * as CommonKeyText from "@htwang-contrib/common/key-text";
import { afterEach, describe, expect, test, vi } from "vitest";
import type * as UserMessageConfig from "../src/config.ts";
import extension from "../src/index.ts";

const mocks = vi.hoisted(() => ({ expandKey: "", warn: vi.fn() }));

vi.mock("../src/config.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof UserMessageConfig>()),
  loadConfig: () => ({ classifierModel: "magpie/jev-latest", complexityAssessment: false }),
  registerUserMessageConfigItems: vi.fn(),
}));

vi.mock("@htwang-contrib/common/extension-disable", async (importOriginal) => ({
  ...(await importOriginal<typeof Common>()),
  isExtensionDisabled: () => false,
}));

vi.mock("@htwang-contrib/common/key-text", async (importOriginal) => ({
  ...(await importOriginal<typeof CommonKeyText>()),
  keyText: () => mocks.expandKey,
}));

vi.mock("@htwang-contrib/common/log", async (importOriginal) => ({
  ...(await importOriginal<typeof Common>()),
  createLogger: () => ({ warn: mocks.warn }),
}));

process.env.PI_PACKAGE_DIR = fileURLToPath(
  new URL("../../../node_modules/@earendil-works/pi-coding-agent", import.meta.url),
);
initTheme("dark", false);

const COLORS: Record<string, number> = { toolTitle: 208, success: 114 };
const theme = {
  fg: (color: string, text: string) => `\x1b[38;5;${COLORS[color] ?? 244}m${text}\x1b[39m`,
  bg: (_color: string, text: string) => text,
  bold: (text: string) => `\x1b[1m${text}\x1b[22m`,
  italic: (text: string) => text,
} as unknown as Theme;

const NOTICE = "References are relative to /skills/pdf-tools.\n\n";
const BODY = "# PDF tools\n\nRead `references/formats.md` before converting a document.\n";

function skill(
  content = `${NOTICE}${BODY}`,
  transformers: readonly ((markdown: string, context: MarkdownTransformContext) => string)[] = [],
) {
  const block: ParsedSkillBlock = {
    name: "pdf-tools",
    location: "/skills/pdf-tools/SKILL.md",
    content,
    userMessage: undefined,
  };
  return new SkillInvocationMessageComponent(
    block,
    getMarkdownTheme(),
    1,
    transformers,
    "entry-1",
    "2026-12-01T00:00:00.000Z",
  );
}

function mouse(type: string, button: string): TuiMouseEvent {
  return {
    type,
    button,
    x: 0,
    y: 0,
    screenX: 0,
    screenY: 0,
    width: 80,
    height: 1,
    shift: false,
    alt: false,
    ctrl: false,
  } as TuiMouseEvent;
}

function activate(startSession = true) {
  const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => unknown>();
  const ui = { children: [], requestRender: vi.fn(), invalidate: vi.fn() };
  const ctx = {
    mode: "tui",
    sessionManager: SessionManager.inMemory("/project"),
    getSystemPrompt: () => "",
    signal: new AbortController().signal,
    modelRegistry: { getModelsOfType: () => [], getModelOfType: () => undefined, classify: vi.fn() },
    ui: { theme, setWidget: (_name: string, factory: (tui: unknown) => unknown) => factory(ui) },
  } as unknown as ExtensionContext;
  const pi = {
    on: (event: string, handler: (event: unknown, ctx: ExtensionContext) => unknown) => handlers.set(event, handler),
    getThinkingLevel: () => "high",
  } as unknown as ExtensionAPI;
  extension(pi);
  if (startSession) handlers.get("session_start")?.({}, ctx);
  return () => handlers.get("session_shutdown")?.({}, ctx);
}

const stripped = (component: SkillInvocationMessageComponent, width: number) =>
  component.render(width).map((line) => stripTerminalSequences(line).trimEnd());

afterEach(() => {
  vi.clearAllMocks();
  mocks.expandKey = "";
});

describe("skill invocation rendering", () => {
  test("keeps Pi's stock rendering until the session theme is known", () => {
    activate(false);
    const component = skill();
    const stock = component.render(80).map((line) => stripTerminalSequences(line));
    expect(stock.join("\n")).toContain("[skill]");
    expect(stock.join("\n")).toContain("pdf-tools");
    expect(component.handleMouse?.(mouse("click", "left"))).toEqual({ handled: true });
  });

  test("renders a collapsed rail row with the line count and the host expand key", () => {
    mocks.expandKey = "ctrl+o";
    activate();
    const lines = skill().render(80);
    expect(lines).toHaveLength(1);
    expect(stripTerminalSequences(lines[0] ?? "")).toBe("  ┃  ◆ pdf-tools · 3 lines (ctrl+o to expand)");
    expect(lines[0]).toContain(`\x1b[38;5;114m◆\x1b[39m`);
    expect(lines[0]).toContain(`\x1b[38;5;208m\x1b[1mpdf-tools\x1b[22m\x1b[39m`);
  });

  test("omits the hint when the host reports no expand key", () => {
    activate();
    expect(stripped(skill(), 80)).toEqual(["  ┃  ◆ pdf-tools · 3 lines"]);
  });

  test("drops the hint, then the line count, when the row is narrow", () => {
    mocks.expandKey = "ctrl+o";
    activate();
    const component = skill();
    expect(stripped(component, 45)).toEqual(["  ┃  ◆ pdf-tools · 3 lines (ctrl+o to expand)"]);
    expect(stripped(component, 44)).toEqual(["  ┃  ◆ pdf-tools · 3 lines"]);
    expect(stripped(component, 20)).toEqual(["  ┃  ◆ pdf-tools"]);
    expect(stripped(component, 12)).toEqual(["  ┃  ◆ pdf-…"]);
  });

  test("expands to the skill body inside the rail without the references notice", () => {
    activate();
    const component = skill();
    component.setExpanded(true);
    const lines = stripped(component, 100);
    expect(lines[0]).toBe("  ┃  ◆ pdf-tools");
    expect(lines).toContain("  ┃    PDF tools");
    expect(lines.join("\n")).toContain("Read references/formats.md before converting a document.");
    expect(lines.join("\n")).not.toContain("References are relative to");
    expect(lines.at(-1)).not.toBe("  ┃");
  });

  test("keeps every line within the requested width", () => {
    activate();
    const long = `第一行很长的中文说明，用来验证宽字符不会被截断错误。${"x".repeat(120)}\n\n- a\n- b\n`;
    for (const expanded of [false, true]) {
      const component = skill(`${NOTICE}${long}`);
      component.setExpanded(expanded);
      for (const width of [1, 8, 30, 80]) {
        for (const line of component.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  test("toggles on left click and leaves other events alone", () => {
    activate();
    const component = skill();
    expect(component.handleMouse?.(mouse("click", "right"))).toBeUndefined();
    expect(component.handleMouse?.(mouse("move", "left"))).toBeUndefined();
    expect(component.render(80)).toHaveLength(1);
    expect(component.handleMouse?.(mouse("click", "left"))).toEqual({ handled: true });
    expect(component.render(80).length).toBeGreaterThan(1);
    expect(component.handleMouse?.(mouse("click", "left"))).toEqual({ handled: true });
    expect(component.render(80)).toHaveLength(1);
  });

  test("reuses rendered lines until the width, the expansion, or invalidation changes", () => {
    activate();
    const component = skill();
    const collapsed = component.render(80);
    expect(component.render(80)).toBe(collapsed);
    component.setExpanded(true);
    const expanded = component.render(80);
    expect(expanded).not.toBe(collapsed);
    expect(component.render(80)).toBe(expanded);
    component.invalidate();
    expect(component.render(80)).not.toBe(expanded);
    expect(component.render(80)).toEqual(expanded);
  });

  test("passes the skill body through custom Markdown transformers", () => {
    activate();
    const contexts: MarkdownTransformContext[] = [];
    const transformers = [
      (markdown: string, context: MarkdownTransformContext) => {
        contexts.push(context);
        return markdown.replace("Read", "READ");
      },
      () => {
        throw new Error("broken transformer");
      },
    ];
    const component = skill(`${NOTICE}${BODY}`, transformers);
    component.setExpanded(true);
    const lines = stripped(component, 80).join("\n");
    expect(lines).toContain("READ references/formats.md");
    expect(lines).not.toContain("  ┃    Read");
    expect(contexts.map((context) => context.messageType)).toEqual(["custom"]);
    expect(contexts[0]).toMatchObject({
      isStreaming: false,
      messageId: "entry-1",
      timestamp: "2026-12-01T00:00:00.000Z",
    });
  });
});
