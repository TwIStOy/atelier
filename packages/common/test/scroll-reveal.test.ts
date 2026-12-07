import { ScrollView } from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";
import { keepRowInPlace, type RevealRow, revealScrollTop } from "../src/scroll-reveal.ts";

describe("revealScrollTop", () => {
  it("leaves the view alone when the grown row still ends inside the viewport", () => {
    expect(revealScrollTop(11, 5, 10, 20)).toBe(10);
  });

  it("scrolls down by exactly the overflow", () => {
    expect(revealScrollTop(28, 4, 10, 20)).toBe(12);
  });

  it("never scrolls past the row's first line", () => {
    expect(revealScrollTop(14, 80, 10, 20)).toBe(14);
  });

  it("ignores a row that starts above the viewport or has no height", () => {
    expect(revealScrollTop(5, 40, 10, 20)).toBe(10);
    expect(revealScrollTop(25, 0, 10, 20)).toBe(10);
    expect(revealScrollTop(25, 10, 10, 0)).toBe(10);
  });
});

const CONTENT_LINES = 30;
const VIEWPORT_LINES = 10;
const LAST_ROW_SCREEN_Y = VIEWPORT_LINES - 1;

function fixture() {
  const content = {
    render: () => Array.from({ length: CONTENT_LINES }, (_, i) => `line ${i}`),
    invalidate: () => {},
  };
  const view = new ScrollView(content, { follow: "end", primary: true });
  view.updateLayout(CONTENT_LINES, VIEWPORT_LINES, () => {});
  const row: RevealRow & { render: ReturnType<typeof vi.fn> } = { render: vi.fn(() => ["collapsed"]) };
  const frame = {
    root: {
      rect: { x: 0, y: 0, width: 80, height: VIEWPORT_LINES },
      children: [
        {
          rect: { x: 0, y: 0, width: 80, height: VIEWPORT_LINES },
          scrollView: view,
          children: [{ component: row, rect: { x: 0, y: LAST_ROW_SCREEN_Y, width: 80, height: 1 }, children: [] }],
        },
      ],
    },
    primaryScrollView: view,
  };
  return { view, row, tui: { currentLayout: frame } };
}

describe("keepRowInPlace", () => {
  it("stops following the end so the clicked row stays where it is", () => {
    const { view, row, tui } = fixture();
    expect(view.isFollowingEnd).toBe(true);
    keepRowInPlace(tui, row, 80);
    expect(view.isFollowingEnd).toBe(false);
    expect(view.scrollTop).toBe(CONTENT_LINES - VIEWPORT_LINES);
  });

  it("scrolls to show the expanded row without passing its first line", () => {
    const { view, row, tui } = fixture();
    keepRowInPlace(tui, row, 80);
    row.render.mockReturnValue(Array.from({ length: 15 }, (_, i) => `open ${i}`));
    view.updateLayout(CONTENT_LINES + 14, VIEWPORT_LINES, () => {});
    expect(row.render).toHaveBeenCalledWith(80);
    expect(view.scrollTop).toBe(CONTENT_LINES - 1);
    expect(view.isFollowingEnd).toBe(false);
  });

  it("follows the end again when the expanded row still fits", () => {
    const { view, row, tui } = fixture();
    keepRowInPlace(tui, row, 80);
    row.render.mockReturnValue(["open 0", "open 1", "open 2"]);
    view.updateLayout(CONTENT_LINES + 2, VIEWPORT_LINES, () => {});
    expect(view.scrollTop).toBe(CONTENT_LINES + 2 - VIEWPORT_LINES);
    expect(view.isFollowingEnd).toBe(true);
  });

  it("follows the end again when the row did not grow", () => {
    const { view, row, tui } = fixture();
    keepRowInPlace(tui, row, 80);
    view.updateLayout(CONTENT_LINES, VIEWPORT_LINES, () => {});
    expect(view.scrollTop).toBe(CONTENT_LINES - VIEWPORT_LINES);
    expect(view.isFollowingEnd).toBe(true);
  });

  it("applies one reveal only to the next layout pass of its own view", () => {
    const { view, row, tui } = fixture();
    keepRowInPlace(tui, row, 80);
    row.render.mockReturnValue(Array.from({ length: 15 }, (_, i) => `open ${i}`));
    const other = new ScrollView({ render: () => ["x"], invalidate: () => {} }, { follow: "none" });
    other.updateLayout(100, VIEWPORT_LINES, () => {});
    expect(other.scrollTop).toBe(0);
    view.updateLayout(CONTENT_LINES + 14, VIEWPORT_LINES, () => {});
    expect(view.scrollTop).toBe(CONTENT_LINES - 1);
    row.render.mockReturnValue(Array.from({ length: 40 }, (_, i) => `open ${i}`));
    view.updateLayout(CONTENT_LINES + 39, VIEWPORT_LINES, () => {});
    expect(view.scrollTop).toBe(CONTENT_LINES - 1);
  });

  it("does nothing without a fullscreen layout", () => {
    const row: RevealRow = { render: () => ["collapsed"] };
    expect(keepRowInPlace(undefined, row, 80)).toBeUndefined();
    expect(keepRowInPlace({}, row, 80)).toBeUndefined();
    expect(
      keepRowInPlace(
        { currentLayout: { root: { rect: { x: 0, y: 0, width: 80, height: 10 }, children: [] } } },
        row,
        80,
      ),
    ).toBeUndefined();
  });
});
