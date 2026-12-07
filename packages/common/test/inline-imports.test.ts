import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function collectTsFiles(subdir: "src" | "test"): string[] {
  const results: string[] = [];
  for (const root of ["packages", "extensions"]) {
    const rootPath = join(REPO_ROOT, root);
    if (!existsSync(rootPath)) continue;
    for (const pkg of readdirSync(rootPath).sort()) {
      const target = join(rootPath, pkg, subdir);
      if (!existsSync(target)) continue;
      walkTs(target, results);
    }
  }
  return results;
}

function walkTs(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "lib") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
}

function stripStringsAndComments(line: string): string {
  const withoutComments = line.replace(/\/\/.*$/, "");
  return withoutComments.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
}

describe("inline import invariants", () => {
  it("forbids dynamic import() in runtime source files", () => {
    const violations: string[] = [];
    for (const file of collectTsFiles("src")) {
      const rel = relative(REPO_ROOT, file);
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        const code = stripStringsAndComments(line);
        if (/\bimport\s*\(/.test(code)) {
          violations.push(`${rel}:${index + 1}: use top-level static imports instead of dynamic import()`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('forbids inline import("pkg").Type annotations across src and test files', () => {
    const violations: string[] = [];
    for (const file of [...collectTsFiles("src"), ...collectTsFiles("test")]) {
      const rel = relative(REPO_ROOT, file);
      if (rel === "packages/common/test/inline-imports.test.ts") continue;
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        const match = line.match(/(?<!typeof\s)\bimport\s*\(\s*["']([^"']+)["']\s*\)\./);
        const typeofPkgMatch = line.match(/\btypeof\s+import\s*\(\s*["']([^"'./][^"']*)["']\s*\)\./);
        const specifier = match?.[1] ?? typeofPkgMatch?.[1];
        if (specifier) {
          violations.push(
            `${rel}:${index + 1}: replace inline import("${specifier}").Type with a top-level import type statement`,
          );
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
