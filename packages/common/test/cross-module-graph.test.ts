import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { ScrollView } from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";

const COMMON_SRC_DIR = resolve(import.meta.dirname, "../src");

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(fullPath, out);
    else if (entry.name.endsWith(".ts")) out.push(fullPath);
  }
  return out;
}

describe("packages/common cross-module-graph invariants", () => {
  it("forbids module-level mutable state and direct globalThis access in packages/common/src", () => {
    const violations: string[] = [];
    for (const file of walkTsFiles(COMMON_SRC_DIR).sort()) {
      const rel = relative(COMMON_SRC_DIR, file);
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        const lineNo = index + 1;
        if (/^(export\s+)?(let|var)\s+/.test(line)) {
          violations.push(
            `${rel}:${lineNo}: module-level mutable binding (${line.trim()}) — move state into getGlobalState(key, init) because Pi loads each extension in an isolated jiti module graph`,
          );
        }
        if (
          /^(export\s+)?const\s+\w+[^=]*=\s*new\s+(Map|Set|WeakMap|WeakSet)\b/.test(line) &&
          !/:\s*Readonly(Map|Set)</.test(line)
        ) {
          violations.push(
            `${rel}:${lineNo}: module-level mutable collection (${line.trim()}) — store mutable shared state in getGlobalState(key, init), or type constant lookup tables as ReadonlySet/ReadonlyMap`,
          );
        }
        if (/\bglobalThis\b/.test(line) && rel !== "global-state.ts") {
          violations.push(`${rel}:${lineNo}: direct globalThis access — use getGlobalState/clearGlobalState instead`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it("shares frame epoch and patches a TUI only once across separate module graphs", async () => {
    vi.resetModules();
    const graphA = await import("../src/frame-epoch.ts");
    vi.resetModules();
    const graphB = await import("../src/frame-epoch.ts");
    vi.resetModules();
    const graphC = await import("../src/frame-epoch.ts");

    const before = graphA.currentFrameEpoch();
    const tui = { doRender() {} };
    graphA.patchTuiFrameEpoch(tui);
    const wrappedAfterA = tui.doRender;
    graphB.patchTuiFrameEpoch(tui);
    tui.doRender();

    expect(tui.doRender).toBe(wrappedAfterA);
    expect(graphA.currentFrameEpoch()).toBe(before + 1);
    expect(graphB.currentFrameEpoch()).toBe(before + 1);
    expect(graphC.currentFrameEpoch()).toBe(before + 1);
  });

  it("shares captured host keyText across separate module graphs", async () => {
    const { ToolExecutionComponent } = await import("@earendil-works/pi-coding-agent");
    const host = ToolExecutionComponent.prototype as unknown as {
      getRenderContext: () => { keyText?: (keybinding: "app.tools.expand") => string };
    };
    const spy = vi.spyOn(host, "getRenderContext").mockReturnValue({ keyText: () => "ctrl+k" });
    try {
      vi.resetModules();
      const graphA = await import("../src/key-text.ts");
      vi.resetModules();
      const graphB = await import("../src/key-text.ts");

      graphA.captureHostKeyText();
      expect(graphB.keyText("app.tools.expand")).toBe("ctrl+k");
    } finally {
      spy.mockRestore();
      vi.resetModules();
      const cleanup = await import("../src/key-text.ts");
      vi.spyOn(host, "getRenderContext").mockReturnValue({});
      cleanup.captureHostKeyText();
      vi.restoreAllMocks();
    }
  });

  it("patches fullscreen click slop only once across separate module graphs", async () => {
    vi.resetModules();
    const graphA = await import("../src/tui-click.ts");
    vi.resetModules();
    const graphB = await import("../src/tui-click.ts");

    const seen: unknown[] = [];
    const tui = {
      mode: "fullscreen",
      handleMouseEvent(raw: unknown) {
        seen.push(raw);
      },
    };
    graphA.patchTuiClickSlop(tui);
    const wrappedAfterA = tui.handleMouseEvent;
    graphB.patchTuiClickSlop(tui);

    expect(tui.handleMouseEvent).toBe(wrappedAfterA);
    tui.handleMouseEvent({ button: 0, x: 5, y: 5 });
    expect(seen).toHaveLength(1);
  });

  it("shares scroll-reveal state and patches ScrollView prototype only once across separate module graphs", async () => {
    vi.resetModules();
    const graphA = await import("../src/scroll-reveal.ts");
    vi.resetModules();
    const graphB = await import("../src/scroll-reveal.ts");

    const view = new ScrollView(
      { render: () => Array.from({ length: 30 }, (_, i) => `line ${i}`), invalidate: () => {} },
      { follow: "end", primary: true },
    );
    view.updateLayout(30, 10, () => {});
    const row = { render: vi.fn(() => ["collapsed"]) };
    const tui = {
      currentLayout: {
        root: {
          rect: { x: 0, y: 0, width: 80, height: 10 },
          children: [
            {
              rect: { x: 0, y: 0, width: 80, height: 10 },
              scrollView: view,
              children: [{ component: row, rect: { x: 0, y: 9, width: 80, height: 1 }, children: [] }],
            },
          ],
        },
        primaryScrollView: view,
      },
    };

    const proto = Object.getPrototypeOf(view) as { updateLayout: unknown };
    graphA.keepRowInPlace(tui, row, 80);
    const wrappedAfterA = proto.updateLayout;
    graphB.keepRowInPlace(tui, row, 80);

    expect(proto.updateLayout).toBe(wrappedAfterA);
  });

  it("shares extension config cache version across separate module graphs", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "common-split-graph-cfg-"));
    vi.stubEnv("XDG_CONFIG_HOME", tmpDir);
    mkdirSync(join(tmpDir, "pi"), { recursive: true });
    try {
      vi.resetModules();
      const writerGraph = await import("../src/config/extension-config.ts");
      vi.resetModules();
      const readerGraph = await import("../src/config/extension-config.ts");

      const schema = { defaults: { value: 0 } };
      readerGraph.readConfig("split-test", schema);
      const versionBefore = readerGraph.getConfigFileVersion();

      writerGraph.writeConfig("split-test", { value: 42 });

      expect(readerGraph.getConfigFileVersion()).toBeGreaterThan(versionBefore);
      expect(readerGraph.readConfig("split-test", schema)).toEqual({ value: 42 });
    } finally {
      vi.unstubAllEnvs();
      if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true });
    }
  });
});
