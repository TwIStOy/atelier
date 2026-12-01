import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, test, vi } from "vitest";

let showGitBranch = true;
let showExtensionStatus = true;
let gitInstances = 0;
let refreshCalls = 0;

vi.mock("../src/config.ts", () => ({
  loadConfig: () => ({ showGitBranch, showExtensionStatus }),
}));

vi.mock("../src/components/git.ts", () => {
  class FakeGitComponent {
    current = { branch: "main", detached: false, longHash: null } as never;
    constructor() {
      gitInstances++;
    }
    bindRender() {}
    refresh() {
      refreshCalls++;
    }
    dispose() {}
  }
  return {
    GitComponent: FakeGitComponent,
    isGitDirty: (status: { staged?: number; modified?: number; untracked?: number }) =>
      (status.staged ?? 0) + (status.modified ?? 0) + (status.untracked ?? 0) > 0,
  };
});

const { makeFooter } = await import("../src/footer.ts");

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

function fakeTheme(): Theme {
  return {
    fg: (_color: string, text: string) => text,
  } as unknown as Theme;
}

function fakeCtx(): ExtensionContext {
  return {
    cwd: process.cwd(),
    model: { provider: "other", id: "m" },
    sessionManager: { getBranch: () => [] },
  } as unknown as ExtensionContext;
}

function fakeFooterData(statuses: Map<string, string> = new Map()): ReadonlyFooterDataProvider {
  return {
    getGitBranch: () => null,
    getExtensionStatuses: () => statuses,
    getAvailableProviderCount: () => 0,
    onBranchChange: () => () => {},
  } as unknown as ReadonlyFooterDataProvider;
}

function fakeTui(): TUI {
  return { requestRender: () => {} } as unknown as TUI;
}

afterEach(() => {
  showGitBranch = true;
  showExtensionStatus = true;
  gitInstances = 0;
  refreshCalls = 0;
});

describe("makeFooter git branch toggle", () => {
  test("creates the git component when enabled", () => {
    const comp = makeFooter(fakeCtx())(fakeTui(), fakeTheme(), fakeFooterData());
    expect(gitInstances).toBe(1);
    const line = comp.render(80).join(" ");
    expect(stripAnsi(line)).toContain("main");
    expect(stripAnsi(line)).toMatch(/[\u2713\u2717]/);
    comp.dispose?.();
  });

  test("does not create the git component when disabled", () => {
    showGitBranch = false;
    const comp = makeFooter(fakeCtx())(fakeTui(), fakeTheme(), fakeFooterData());
    expect(gitInstances).toBe(0);
    for (const line of comp.render(80)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
      expect(stripAnsi(line)).not.toMatch(/[\u2713\u2717]/);
    }
    comp.dispose?.();
  });

  test("refreshes the working tree on demand", () => {
    const comp = makeFooter(fakeCtx())(fakeTui(), fakeTheme(), fakeFooterData());
    comp.refreshGit?.(true);
    expect(refreshCalls).toBe(1);
    comp.dispose?.();
  });
});

describe("makeFooter extension status", () => {
  test("renders ctx.ui.setStatus values", () => {
    showGitBranch = false;
    const comp = makeFooter(fakeCtx())(fakeTui(), fakeTheme(), fakeFooterData(new Map([["ext:x", "\u25C6 2"]])));
    expect(stripAnsi(comp.render(80).join(" "))).toContain("\u25C6 2");
    comp.dispose?.();
  });

  test("renders nothing extra when no extension has set a status", () => {
    const comp = makeFooter(fakeCtx())(fakeTui(), fakeTheme(), fakeFooterData(new Map()));
    expect(stripAnsi(comp.render(80).join(" "))).toContain("main");
    comp.dispose?.();
  });

  test("can be disabled via config", () => {
    showExtensionStatus = false;
    const comp = makeFooter(fakeCtx())(fakeTui(), fakeTheme(), fakeFooterData(new Map([["ext:x", "\u25C6 2"]])));
    expect(stripAnsi(comp.render(80).join(" "))).not.toContain("\u25C6");
    comp.dispose?.();
  });

  test("never exceeds the terminal width", () => {
    const comp = makeFooter(fakeCtx())(
      fakeTui(),
      fakeTheme(),
      fakeFooterData(new Map([["ext:x", "a very long extension status that must not overflow"]])),
    );
    for (const width of [80, 40, 20, 10, 4, 1]) {
      for (const line of comp.render(width)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
    comp.dispose?.();
  });
});
