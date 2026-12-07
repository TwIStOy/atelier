import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

function listWorkspaceDirs(): string[] {
  const dirs: string[] = [];
  for (const base of ["packages", "extensions"]) {
    const basePath = join(REPO_ROOT, base);
    if (!existsSync(basePath)) continue;
    for (const name of readdirSync(basePath).sort()) {
      const fullPath = join(basePath, name);
      if (statSync(fullPath).isDirectory()) {
        dirs.push(`${base}/${name}`);
      }
    }
  }
  return dirs;
}

describe("workspace invariants", () => {
  it("registers every package tsconfig in the root tsconfig.json project references", () => {
    const rootTs = readJson<{ references?: Array<{ path: string }> }>(join(REPO_ROOT, "tsconfig.json"));
    const refs = (rootTs.references ?? []).map((ref) => ref.path);
    const refSet = new Set(refs);

    const missing = listWorkspaceDirs().filter(
      (dir) => existsSync(join(REPO_ROOT, dir, "tsconfig.json")) && !refSet.has(dir),
    );
    const dangling = refs.filter((ref) => !existsSync(join(REPO_ROOT, ref, "tsconfig.json")));

    expect(
      missing,
      `Add missing project references to root tsconfig.json so tsc --build typechecks them: ${missing.join(", ")}`,
    ).toEqual([]);
    expect(dangling, `Remove nonexistent project references from root tsconfig.json: ${dangling.join(", ")}`).toEqual(
      [],
    );
  });

  it("gives every extension in root pi.extensions a root index.ts re-export, tsconfig, and changelog", () => {
    const rootPkg = readJson<{ pi?: { extensions?: string[] } }>(join(REPO_ROOT, "package.json"));
    const extensions = rootPkg.pi?.extensions ?? [];
    const violations: string[] = [];

    for (const entry of extensions) {
      const fullPath = join(REPO_ROOT, entry);
      if (!existsSync(fullPath)) {
        violations.push(`${entry}: listed in root package.json pi.extensions but path does not exist`);
        continue;
      }
      if (!statSync(fullPath).isDirectory()) continue;

      const pkgPath = join(fullPath, "package.json");
      if (!existsSync(pkgPath)) {
        violations.push(`${entry}: missing package.json`);
      } else {
        const pkg = readJson<{ pi?: { extensions?: string[] } }>(pkgPath);
        if (JSON.stringify(pkg.pi?.extensions) !== JSON.stringify(["./index.ts"])) {
          violations.push(`${entry}/package.json: set pi.extensions to ["./index.ts"]`);
        }
      }

      const indexPath = join(fullPath, "index.ts");
      if (!existsSync(indexPath)) {
        violations.push(`${entry}/index.ts: create one-line re-export 'export { default } from "./src/index.ts";'`);
      } else if (readFileSync(indexPath, "utf8").trim() !== 'export { default } from "./src/index.ts";') {
        violations.push(`${entry}/index.ts: expected 'export { default } from "./src/index.ts";'`);
      }

      if (!existsSync(join(fullPath, "tsconfig.json"))) {
        violations.push(`${entry}/tsconfig.json: missing tsconfig.json`);
      }
      if (!existsSync(join(fullPath, "CHANGELOG.md"))) {
        violations.push(`${entry}/CHANGELOG.md: missing CHANGELOG.md`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps every CHANGELOG.md free of duplicate Unreleased sections or subsections", () => {
    const changelogPaths = ["CHANGELOG.md", ...listWorkspaceDirs().map((dir) => `${dir}/CHANGELOG.md`)].filter(
      (relPath) => existsSync(join(REPO_ROOT, relPath)),
    );
    const violations: string[] = [];

    for (const relPath of changelogPaths) {
      const content = readFileSync(join(REPO_ROOT, relPath), "utf8");
      const unreleasedMatches = [...content.matchAll(/^## \[Unreleased\]$/gm)];
      if (unreleasedMatches.length > 1) {
        violations.push(`${relPath}: has ${unreleasedMatches.length} "## [Unreleased]" headings; merge into one`);
        continue;
      }
      if (unreleasedMatches.length === 0) continue;

      const start = (unreleasedMatches[0].index ?? 0) + unreleasedMatches[0][0].length;
      const rest = content.slice(start);
      const nextRelease = rest.search(/^## \[/m);
      const unreleasedBody = nextRelease === -1 ? rest : rest.slice(0, nextRelease);
      const seen = new Set<string>();
      for (const match of unreleasedBody.matchAll(/^### (.+)$/gm)) {
        const heading = match[1].trim();
        if (seen.has(heading)) {
          violations.push(`${relPath}: duplicate "### ${heading}" subsection under "## [Unreleased]"`);
        }
        seen.add(heading);
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps documentation out of per-package docs/ directories", () => {
    const forbidden = listWorkspaceDirs().filter((dir) => existsSync(join(REPO_ROOT, dir, "docs")));
    expect(
      forbidden,
      `Move package docs under repo-root docs/<topic>/ instead of per-package docs/: ${forbidden.join(", ")}`,
    ).toEqual([]);
  });

  it("aligns @earendil-works/pi-* dependency ranges across workspace manifests", () => {
    const rangesByDep = new Map<string, Map<string, string[]>>();
    for (const dir of listWorkspaceDirs()) {
      const pkgPath = join(REPO_ROOT, dir, "package.json");
      if (!existsSync(pkgPath)) continue;
      const pkg = readJson<{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(
        pkgPath,
      );
      for (const section of [pkg.dependencies, pkg.devDependencies]) {
        if (!section) continue;
        for (const [dep, range] of Object.entries(section)) {
          if (!dep.startsWith("@earendil-works/pi-")) continue;
          let byRange = rangesByDep.get(dep);
          if (!byRange) {
            byRange = new Map();
            rangesByDep.set(dep, byRange);
          }
          const dirs = byRange.get(range) ?? [];
          dirs.push(dir);
          byRange.set(range, dirs);
        }
      }
    }

    const drift: string[] = [];
    for (const [dep, byRange] of rangesByDep) {
      if (byRange.size > 1) {
        const summary = [...byRange.entries()].map(([range, dirs]) => `${range} (${dirs.join(", ")})`).join(" vs ");
        drift.push(`${dep}: unify version range across workspaces: ${summary}`);
      }
    }

    expect(drift).toEqual([]);
  });
});
