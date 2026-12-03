import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";
import {
  applyClickSlop,
  type ClickSlopState,
  dispatchClick,
  patchTuiClickSlop,
  type RawMouseEvent,
  spanAt,
} from "../src/tui-click.ts";

function event(overrides: Partial<TuiMouseEvent> = {}): TuiMouseEvent {
  return {
    type: "click",
    button: "left",
    x: 0,
    y: 0,
    screenX: 0,
    screenY: 0,
    width: 80,
    height: 10,
    shift: false,
    alt: false,
    ctrl: false,
    ...overrides,
  };
}

describe("spanAt", () => {
  const spans = [
    { start: 0, end: 3, target: "a" },
    { start: 3, end: 6, target: "b" },
  ];

  it("resolves the span containing the column", () => {
    expect(spanAt(spans, 0)).toBe("a");
    expect(spanAt(spans, 2)).toBe("a");
    expect(spanAt(spans, 3)).toBe("b");
    expect(spanAt(spans, 5)).toBe("b");
  });

  it("returns undefined outside every span", () => {
    expect(spanAt(spans, -1)).toBeUndefined();
    expect(spanAt(spans, 6)).toBeUndefined();
    expect(spanAt([], 0)).toBeUndefined();
  });
});

describe("dispatchClick", () => {
  const resolve = (x: number, y: number) => (x === 1 && y === 2 ? "hit" : undefined);

  it("claims a press without acting on it", () => {
    const pick = vi.fn();
    expect(dispatchClick(event({ type: "press", x: 1, y: 2 }), resolve, pick)).toEqual({
      handled: true,
      render: false,
    });
    expect(pick).not.toHaveBeenCalled();
  });

  it("acts on the synthesized click", () => {
    const pick = vi.fn();
    expect(dispatchClick(event({ type: "click", x: 1, y: 2 }), resolve, pick)).toEqual({ handled: true });
    expect(pick).toHaveBeenCalledExactlyOnceWith("hit");
  });

  it("leaves cells without a target click-through", () => {
    const pick = vi.fn();
    expect(dispatchClick(event({ type: "press", x: 0, y: 0 }), resolve, pick)).toBeUndefined();
    expect(dispatchClick(event({ type: "click", x: 0, y: 0 }), resolve, pick)).toBeUndefined();
    expect(pick).not.toHaveBeenCalled();
  });

  it("ignores non-left buttons, drags, moves, releases, and wheels", () => {
    const pick = vi.fn();
    for (const type of ["drag", "move", "release", "wheel"] as const) {
      expect(dispatchClick(event({ type, x: 1, y: 2 }), resolve, pick)).toBeUndefined();
    }
    expect(dispatchClick(event({ button: "right", x: 1, y: 2 }), resolve, pick)).toBeUndefined();
    expect(pick).not.toHaveBeenCalled();
  });

  it("ignores repeat clicks so a double click cannot flip a toggle back", () => {
    const pick = vi.fn();
    expect(dispatchClick(event({ clickCount: 2, x: 1, y: 2 }), resolve, pick)).toBeUndefined();
    expect(pick).not.toHaveBeenCalled();
  });
});

const LEFT_PRESS = 0;
const LEFT_DRAG = 32;
const LEFT_RELEASE_XTERM = 3;
const LEFT_RELEASE_SGR = 0;
const MOVE = 35;
const RIGHT_PRESS = 2;
const WHEEL = 64;

function raw(button: number, x: number, y: number, release = false): RawMouseEvent {
  return { button, x, y, release };
}

describe("applyClickSlop", () => {
  it("passes a left press through and remembers where it landed", () => {
    const state: ClickSlopState = {};
    const press = raw(LEFT_PRESS, 10, 4);
    expect(applyClickSlop(press, state)).toBe(press);
    expect(state.press).toEqual({ x: 10, y: 4, dragging: false });
  });

  it("drops motion within one cell of the press so no drag starts", () => {
    const state: ClickSlopState = {};
    applyClickSlop(raw(LEFT_PRESS, 10, 4), state);
    expect(applyClickSlop(raw(LEFT_DRAG, 11, 4), state)).toBeUndefined();
    expect(applyClickSlop(raw(LEFT_DRAG, 10, 3), state)).toBeUndefined();
  });

  it("reports a release within one cell at the press cell", () => {
    const state: ClickSlopState = {};
    applyClickSlop(raw(LEFT_PRESS, 10, 4), state);
    expect(applyClickSlop(raw(LEFT_DRAG, 11, 4), state)).toBeUndefined();
    expect(applyClickSlop(raw(LEFT_RELEASE_XTERM, 11, 4, true), state)).toEqual({
      button: LEFT_RELEASE_XTERM,
      x: 10,
      y: 4,
      release: true,
    });
    expect(state.press).toBeUndefined();
  });

  it("accepts the release code of terminals that repeat the button", () => {
    const state: ClickSlopState = {};
    applyClickSlop(raw(LEFT_PRESS, 10, 4), state);
    expect(applyClickSlop(raw(LEFT_RELEASE_SGR, 9, 5, true), state)).toMatchObject({ x: 10, y: 4, release: true });
  });

  it("leaves a same-cell release untouched", () => {
    const state: ClickSlopState = {};
    applyClickSlop(raw(LEFT_PRESS, 10, 4), state);
    const release = raw(LEFT_RELEASE_XTERM, 10, 4, true);
    expect(applyClickSlop(release, state)).toBe(release);
  });

  it("turns a farther move into a drag and stops adjusting", () => {
    const state: ClickSlopState = {};
    applyClickSlop(raw(LEFT_PRESS, 10, 4), state);
    const far = raw(LEFT_DRAG, 13, 4);
    expect(applyClickSlop(far, state)).toBe(far);
    expect(applyClickSlop(raw(LEFT_DRAG, 11, 4), state)).toEqual(raw(LEFT_DRAG, 11, 4));
    const release = raw(LEFT_RELEASE_XTERM, 11, 4, true);
    expect(applyClickSlop(release, state)).toBe(release);
  });

  it("never adjusts other buttons, plain moves, wheels, or an orphan release", () => {
    const state: ClickSlopState = {};
    for (const event of [
      raw(RIGHT_PRESS, 1, 1),
      raw(MOVE, 1, 1),
      raw(WHEEL, 1, 1),
      raw(LEFT_RELEASE_XTERM, 1, 1, true),
    ]) {
      expect(applyClickSlop(event, state)).toBe(event);
    }
    expect(state.press).toBeUndefined();
  });
});

describe("patchTuiClickSlop", () => {
  function fakeTui(mode: string) {
    const seen: RawMouseEvent[] = [];
    return {
      mode,
      seen,
      handleMouseEvent(event: RawMouseEvent) {
        seen.push(event);
        return event;
      },
    };
  }

  it("feeds the fullscreen TUI adjusted events and drops tiny moves", () => {
    const tui = fakeTui("fullscreen");
    patchTuiClickSlop(tui);
    tui.handleMouseEvent(raw(LEFT_PRESS, 10, 4));
    expect(tui.handleMouseEvent(raw(LEFT_DRAG, 11, 5))).toBeUndefined();
    expect(tui.handleMouseEvent(raw(LEFT_RELEASE_XTERM, 11, 5, true))).toMatchObject({ x: 10, y: 4 });
    expect(tui.seen).toEqual([raw(LEFT_PRESS, 10, 4), raw(LEFT_RELEASE_XTERM, 10, 4, true)]);
  });

  it("patches a TUI only once", () => {
    const tui = fakeTui("fullscreen");
    patchTuiClickSlop(tui);
    const patched = tui.handleMouseEvent;
    patchTuiClickSlop(tui);
    expect(tui.handleMouseEvent).toBe(patched);
  });

  it("leaves TUIs without fullscreen mouse dispatch alone", () => {
    const regular = fakeTui("regular");
    const original = regular.handleMouseEvent;
    patchTuiClickSlop(regular);
    expect(regular.handleMouseEvent).toBe(original);
    expect(patchTuiClickSlop(undefined)).toBeUndefined();
  });
});
