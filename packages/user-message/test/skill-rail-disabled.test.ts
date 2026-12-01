import { fileURLToPath } from "node:url";
import {
  type ExtensionAPI,
  getMarkdownTheme,
  initTheme,
  type ParsedSkillBlock,
  SkillInvocationMessageComponent,
} from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import type * as Common from "@htwang-contrib/common";
import { expect, test, vi } from "vitest";
import extension from "../src/index.ts";

vi.mock("@htwang-contrib/common/extension-disable", async (importOriginal) => ({
  ...(await importOriginal<typeof Common>()),
  isExtensionDisabled: () => true,
}));

process.env.PI_PACKAGE_DIR = fileURLToPath(
  new URL("../../../node_modules/@earendil-works/pi-coding-agent", import.meta.url),
);
initTheme("dark", false);

test("leaves Pi's stock skill block untouched when the extension is disabled", () => {
  extension({ on: vi.fn(), getThinkingLevel: () => "off" } as unknown as ExtensionAPI);
  const block: ParsedSkillBlock = {
    name: "pdf-tools",
    location: "/skills/pdf-tools/SKILL.md",
    content: "Read the file.",
    userMessage: undefined,
  };
  const component = new SkillInvocationMessageComponent(block, getMarkdownTheme());
  const collapsed = stripTerminalSequences(component.render(80).join("\n"));
  expect(collapsed).toContain("[skill] pdf-tools");
  component.setExpanded(true);
  const expanded = stripTerminalSequences(component.render(80).join("\n"));
  expect(expanded).toContain("[skill]");
  expect(expanded).toContain("pdf-tools");
  expect(expanded).toContain("Read the file.");
});
