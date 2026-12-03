import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type * as Common from "@htwang-contrib/common";
import type { RawMouseEvent } from "@htwang-contrib/common/tui-click";
import { describe, expect, it, vi } from "vitest";
import extension from "../src/index.ts";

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

const LEFT_PRESS = 0;
const LEFT_DRAG = 32;
const LEFT_RELEASE = 3;

type FakeTui = {
  mode: string;
  seen: RawMouseEvent[];
  doRender(): void;
  handleMouseEvent(event: RawMouseEvent): RawMouseEvent;
};

describe("click slop on the render TUI", () => {
  it("installs the slop on the TUI handed to the render-handle widget", () => {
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
    const seen: RawMouseEvent[] = [];
    const tui: FakeTui = {
      mode: "fullscreen",
      seen,
      doRender() {},
      handleMouseEvent(event) {
        seen.push(event);
        return event;
      },
    };
    sessionStart?.(undefined, {
      mode: "tui",
      ui: {
        theme: { fg: (_c: string, text: string) => text },
        setWidget: (id: string, factory: (t: unknown) => unknown) => widgets.set(id, factory),
      },
    });

    widgets.get("tool-display:render-handle")?.(tui);

    tui.handleMouseEvent({ button: LEFT_PRESS, x: 10, y: 4 });
    expect(tui.handleMouseEvent({ button: LEFT_DRAG, x: 11, y: 5 })).toBeUndefined();
    expect(tui.handleMouseEvent({ button: LEFT_RELEASE, x: 11, y: 5, release: true })).toMatchObject({ x: 10, y: 4 });
    expect(seen).toEqual([
      { button: LEFT_PRESS, x: 10, y: 4 },
      { button: LEFT_RELEASE, x: 10, y: 4, release: true },
    ]);
  });
});
