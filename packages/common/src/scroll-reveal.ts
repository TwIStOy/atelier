import type { ScrollView } from "@earendil-works/pi-tui";

interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayoutBox {
  component?: unknown;
  rect: LayoutRect;
  children: LayoutBox[];
  scrollView?: ScrollView;
}

interface LayoutFrame {
  root: LayoutBox;
  primaryScrollView?: ScrollView;
}

/** A component whose rendered height changes when it expands. */
export interface RevealRow {
  render(width: number): string[];
}

interface PendingReveal {
  view: ScrollView;
  row: RevealRow;
  rowTop: number | undefined;
  width: number;
  until: number;
}

// The layout pass that follows the click runs within a frame or two; a later
// one belongs to something else and must not be scrolled.
const REVEAL_WINDOW_MS = 1000;

let pendingReveal: PendingReveal | undefined;
const revealPatchedPrototypes = new WeakSet<object>();

/**
 * Scroll position that shows a row that just grew: unchanged when its end is
 * already inside the viewport, otherwise down by exactly the overflow, and
 * never past the row's first line so its header stays on screen.
 */
export function revealScrollTop(rowTop: number, rowHeight: number, scrollTop: number, viewportHeight: number): number {
  if (rowHeight <= 0 || viewportHeight <= 0) return scrollTop;
  const overflow = rowTop + rowHeight - (scrollTop + viewportHeight);
  if (overflow <= 0) return scrollTop;
  return Math.max(scrollTop, Math.min(scrollTop + overflow, rowTop));
}

function findLayoutBox(box: LayoutBox | undefined, matches: (box: LayoutBox) => boolean): LayoutBox | undefined {
  if (!box) return undefined;
  if (matches(box)) return box;
  for (const child of box.children) {
    const found = findLayoutBox(child, matches);
    if (found) return found;
  }
  return undefined;
}

// pi lays a scroll view's content out, then reports its height through
// updateLayout, then shifts the laid-out box by however the scroll moved. That
// is the one moment a scroll adjustment still lands on the frame being built.
function patchReveal(view: ScrollView): void {
  const prototype = Object.getPrototypeOf(view) as {
    updateLayout?: (contentHeight: number, viewportHeight: number, requestRender: () => void) => void;
  } | null;
  if (!prototype || revealPatchedPrototypes.has(prototype) || typeof prototype.updateLayout !== "function") return;
  const original = prototype.updateLayout;
  prototype.updateLayout = function (
    this: ScrollView,
    contentHeight: number,
    viewportHeight: number,
    requestRender: () => void,
  ) {
    original.call(this, contentHeight, viewportHeight, requestRender);
    const reveal = pendingReveal;
    if (!reveal || reveal.view !== this) return;
    pendingReveal = undefined;
    if (Date.now() > reveal.until) return;
    if (reveal.rowTop !== undefined) {
      const height = reveal.row.render(reveal.width)?.length ?? 0;
      const target = revealScrollTop(reveal.rowTop, height, this.scrollTop, viewportHeight);
      if (target !== this.scrollTop) this.scrollTo(target);
    }
    // The row fit below, or did not grow: keep following the end, so new output
    // keeps scrolling in and no "jump to latest" prompt appears.
    const maxScrollTop = Math.max(0, contentHeight - viewportHeight);
    if (this.scrollTop >= maxScrollTop && this.isFollowingEnd !== true) this.scrollTo(maxScrollTop);
  };
  revealPatchedPrototypes.add(prototype);
}

/**
 * Call right before a click expands `row`. The transcript stops following its
 * end, so the row stays where it was clicked, and after the next layout pass
 * the view scrolls just far enough to show the expanded row without passing
 * its first line. Without a fullscreen layout there is nothing to keep.
 */
export function keepRowInPlace(tui: unknown, row: RevealRow, width: number): void {
  const frame = (tui as { currentLayout?: LayoutFrame } | null | undefined)?.currentLayout;
  const view = frame?.primaryScrollView;
  if (!view || typeof view.scrollTo !== "function" || typeof view.updateLayout !== "function") return;
  const viewBox = findLayoutBox(frame.root, (box) => box.scrollView === view);
  const rowBox = findLayoutBox(frame.root, (box) => box.component === row);
  if (view.isFollowingEnd) view.scrollTo(view.scrollTop, { disableFollow: true });
  patchReveal(view);
  pendingReveal = {
    view,
    row,
    width,
    rowTop: viewBox && rowBox ? view.scrollTop + (rowBox.rect.y - viewBox.rect.y) : undefined,
    until: Date.now() + REVEAL_WINDOW_MS,
  };
}
