import type { TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";

/** Column range `[start, end)` within one rendered row that resolves to `target`. */
export interface ClickSpan<T> {
  start: number;
  end: number;
  target: T;
}

/** Target of the first span containing column `x`, or `undefined` for a click-through cell. */
export function spanAt<T>(spans: readonly ClickSpan<T>[], x: number): T | undefined {
  for (const span of spans) {
    if (x >= span.start && x < span.end) return span.target;
  }
  return undefined;
}

/**
 * Two-phase click handling for a pi-tui component.
 *
 * pi synthesizes the `click` event (a release that did not move) only when the
 * matching `press` was claimed by a component, so a clickable region must claim
 * presses and act on clicks. Claiming a press returns `{ render: false }`: nothing
 * changed yet, and an unrequested render would repaint on every mouse-down.
 *
 * Repeated clicks are ignored (`clickCount > 1`): a double click on a toggle row
 * would otherwise flip it back, and the action already ran on the first click.
 *
 * Events reach components in fullscreen mode only; regular mode leaves pointer input
 * to the terminal, so every clickable region still needs a keyboard path.
 */
export function dispatchClick<T>(
  event: TuiMouseEvent,
  resolve: (x: number, y: number) => T | undefined,
  pick: (target: T) => void,
): TuiMouseEventResult | undefined {
  if (event.button !== "left" || (event.type !== "press" && event.type !== "click")) return undefined;
  if ((event.clickCount ?? 1) > 1) return undefined;
  const target = resolve(event.x, event.y);
  if (target === undefined) return undefined;
  if (event.type === "press") return { handled: true, render: false };
  pick(target);
  return { handled: true };
}

/** SGR mouse report as the fullscreen TUI receives it, before pi decodes it. */
export interface RawMouseEvent {
  /** CB parameter: button in the low two bits, 32 set for motion, 64 for wheel. */
  button: number;
  x: number;
  y: number;
  release?: boolean;
}

export const CLICK_SLOP_CELLS = 1;

export interface ClickSlopState {
  press?: { x: number; y: number; dragging: boolean };
}

function isPrimaryButton(raw: RawMouseEvent): boolean {
  const code = raw.button & 3;
  // Terminals disagree on the release code: xterm and its followers report the
  // left release as button 3, others repeat the button. pi accepts both.
  return code === 0 || (raw.release === true && code === 3);
}

/**
 * The mouse event pi should see, or `undefined` for a motion event to drop.
 *
 * pi synthesizes a `click` only when the press and the release land on the same
 * cell, so a pointer that drifts across a cell edge while clicking (a trackpad
 * press often does) starts a text selection instead. Within
 * {\@link CLICK_SLOP_CELLS} of the press, motion events are dropped and the
 * release is reported where the press was; a farther move is a drag, as before.
 */
export function applyClickSlop(raw: RawMouseEvent, state: ClickSlopState): RawMouseEvent | undefined {
  const wheel = (raw.button & 64) !== 0;
  const motion = (raw.button & 32) !== 0;
  if (wheel || !isPrimaryButton(raw)) return raw;
  if (!motion && !raw.release) {
    state.press = { x: raw.x, y: raw.y, dragging: false };
    return raw;
  }
  const press = state.press;
  if (!press) return raw;
  if (raw.release) state.press = undefined;
  if (press.dragging) return raw;
  const near = Math.abs(raw.x - press.x) <= CLICK_SLOP_CELLS && Math.abs(raw.y - press.y) <= CLICK_SLOP_CELLS;
  if (!near) {
    press.dragging = true;
    return raw;
  }
  if (motion) return undefined;
  return raw.x === press.x && raw.y === press.y ? raw : { ...raw, x: press.x, y: press.y };
}

const clickSlopPatched = new WeakSet<object>();

/**
 * Route every raw mouse event of a fullscreen TUI through {\@link applyClickSlop}.
 * Other TUI modes have no mouse dispatch to patch; patching the same TUI twice
 * is a no-op.
 */
export function patchTuiClickSlop(tui: unknown): void {
  if (!tui || typeof tui !== "object" || clickSlopPatched.has(tui)) return;
  const target = tui as { mode?: unknown; handleMouseEvent?: (raw: RawMouseEvent) => unknown };
  if (target.mode !== "fullscreen" || typeof target.handleMouseEvent !== "function") return;
  const original = target.handleMouseEvent;
  const state: ClickSlopState = {};
  target.handleMouseEvent = function (this: unknown, raw: RawMouseEvent) {
    const adjusted = applyClickSlop(raw, state);
    return adjusted === undefined ? undefined : original.call(this, adjusted);
  };
  clickSlopPatched.add(tui);
}
