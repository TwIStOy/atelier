import { fileURLToPath } from "node:url";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { initTheme } from "@earendil-works/pi-coding-agent";
import type * as Common from "@htwang-contrib/common";
import { keepRowInPlace } from "@htwang-contrib/common/scroll-reveal";
import { describe, expect, it, vi } from "vitest";
import extension from "../src/index.ts";
import { makeComponent, withResult } from "./helpers.ts";

vi.mock("@htwang-contrib/common/config", async (importOriginal) => {
  const actual = await importOriginal<typeof Common>();
  return {
    ...actual,
    registerConfigItems: vi.fn(),
  };
});

vi.mock("@htwang-contrib/common/extension-disable", async (importOriginal) => {
  const actual = await importOriginal<typeof Common>();
  return {
    ...actual,
    isExtensionDisabled: () => false,
  };
});

vi.mock("@htwang-contrib/common/scroll-reveal", () => ({ keepRowInPlace: vi.fn() }));

process.env.PI_PACKAGE_DIR = fileURLToPath(
  new URL("../../../node_modules/@earendil-works/pi-coding-agent", import.meta.url),
);
initTheme("dark", false);

const PLAIN_THEME: Theme = {
  fg: (_c: string, text: string) => text,
  bg: (_c: string, text: string) => text,
  bold: (text: string) => text,
  italic: (text: string) => text,
} as Theme;

type FakeRoot = { children: unknown[] };

type PatchedComponent = {
  expanded: boolean;
  render(width: number): string[];
  handleMouse(event: { type: string; button: string; width: number; y?: number }): unknown;
};

function asPatched(component: ReturnType<typeof makeComponent>): PatchedComponent {
  return component as unknown as PatchedComponent;
}

function activateExtension(): unknown {
  const handlers = new Map<string, Array<(event: unknown, ctx: unknown) => void>>();
  const widgets = new Map<string, (tui: unknown) => unknown>();
  extension({
    events: { on: vi.fn(), emit: vi.fn() },
    on: vi.fn((name: string, handler: (event: unknown, ctx: unknown) => void) => {
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    }),
  } as unknown as ExtensionAPI);
  const sessionStart = handlers.get("session_start")?.[0];
  sessionStart?.(undefined, {
    mode: "tui",
    ui: {
      theme: PLAIN_THEME,
      setWidget: (id: string, factory: (tui: unknown) => unknown) => widgets.set(id, factory),
    },
  });
  const tui = { requestRender: vi.fn() };
  widgets.get("tool-display:render-handle")?.(tui);
  return tui;
}

describe("expanding a row keeps it in place", () => {
  it("expanding a group from its header asks for the leader to stay put", () => {
    const tui = activateExtension();
    const root: FakeRoot = { children: [] };
    const read1 = withResult(makeComponent("read", root, { path: "packages/a.ts" }));
    const read2 = withResult(makeComponent("read", root, { path: "packages/b.ts" }));
    root.children.push(read1, read2);

    const leader = asPatched(read1);
    leader.render(80);
    leader.handleMouse({ type: "click", button: "left", width: 80, y: 1 });
    expect(keepRowInPlace).toHaveBeenCalledExactlyOnceWith(tui, read1, 80);

    vi.mocked(keepRowInPlace).mockClear();
    leader.handleMouse({ type: "click", button: "left", width: 80, y: 1 });
    expect(leader.expanded).toBe(false);
    expect(keepRowInPlace).not.toHaveBeenCalled();
  });

  it("expanding a single member asks for that member to stay put", () => {
    const tui = activateExtension();
    const root: FakeRoot = { children: [] };
    const read1 = withResult(makeComponent("read", root, { path: "packages/a.ts" }));
    const read2 = withResult(makeComponent("read", root, { path: "packages/b.ts" }));
    root.children.push(read1, read2);

    const leader = asPatched(read1);
    leader.render(80);
    leader.handleMouse({ type: "click", button: "left", width: 80, y: 1 });
    vi.mocked(keepRowInPlace).mockClear();

    const member = asPatched(read2);
    member.render(80);
    member.handleMouse({ type: "click", button: "left", width: 80, y: 0 });
    expect(member.expanded).toBe(true);
    expect(keepRowInPlace).toHaveBeenCalledExactlyOnceWith(tui, read2, 80);

    member.handleMouse({ type: "click", button: "left", width: 80, y: 2 });
    expect(member.expanded).toBe(false);
    expect(keepRowInPlace).toHaveBeenCalledTimes(1);
  });

  it("expanding a standalone tool row asks for that row to stay put", () => {
    const tui = activateExtension();
    const root: FakeRoot = { children: [] };
    const bash1 = withResult(makeComponent("bash", root, { command: "npm test" }));
    root.children.push(bash1);

    const row = asPatched(bash1);
    row.render(80);
    row.handleMouse({ type: "click", button: "left", width: 60, y: 0 });
    expect(row.expanded).toBe(true);
    expect(keepRowInPlace).toHaveBeenCalledExactlyOnceWith(tui, bash1, 60);
  });
});
