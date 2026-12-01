import { keyText as importedKeyText, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureHostKeyText, keyText } from "../src/key-text.ts";

const host = ToolExecutionComponent.prototype as unknown as {
  getRenderContext: () => { keyText?: (keybinding: "app.tools.expand") => string };
};

describe("key text", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("falls back to the imported keyText before a host capture", () => {
    expect(keyText("app.tools.expand")).toBe(importedKeyText("app.tools.expand"));
  });

  it("resolves through the pi-owned tool render context once captured", () => {
    vi.spyOn(host, "getRenderContext").mockReturnValue({ keyText: () => "ctrl+x" });
    captureHostKeyText();
    expect(keyText("app.tools.expand")).toBe("ctrl+x");
  });

  it("returns to the fallback when the host exposes no render context", () => {
    vi.spyOn(host, "getRenderContext").mockReturnValue({});
    captureHostKeyText();
    expect(keyText("app.tools.expand")).toBe(importedKeyText("app.tools.expand"));
  });
});
