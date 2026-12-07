import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  emptyGitStatus,
  GitComponent,
  type GitStatus,
  GitStatusReader,
  isGitDirty,
  parseGitPorcelain,
  readGitStatus,
} from "../src/components/git.ts";
import { renderFooterLine } from "../src/footer.ts";

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

function fakeTheme(): Theme {
  return {
    fg: (_color: string, text: string) => text,
  } as unknown as Theme;
}

function statusOf(overrides: Partial<GitStatus> = {}): GitStatus {
  return { ...emptyGitStatus(), branch: "main", ...overrides };
}

const git = promisify(execFile);
let repo = "";

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), "statusline-git-"));
  await git("git", ["init", "-b", "main"], { cwd: repo });
  await git("git", ["config", "user.email", "statusline@example.com"], { cwd: repo });
  await git("git", ["config", "user.name", "Statusline Test"], { cwd: repo });
  await git("git", ["commit", "--allow-empty", "-m", "init"], { cwd: repo });
});

afterAll(async () => {
  if (repo !== "") await rm(repo, { recursive: true, force: true });
});

describe("parseGitPorcelain", () => {
  test("parses clean branch with upstream", () => {
    const s = parseGitPorcelain("## main...origin/main\n");
    expect(s.branch).toBe("main");
    expect(s.ahead).toBe(0);
    expect(s.behind).toBe(0);
    expect(isGitDirty(s)).toBe(false);
  });

  test("parses ahead and behind", () => {
    const s = parseGitPorcelain("## main...origin/main [ahead 2, behind 1]\n");
    expect(s.ahead).toBe(2);
    expect(s.behind).toBe(1);
  });

  test("detects detached HEAD", () => {
    const s = parseGitPorcelain("## HEAD (no branch)\n");
    expect(s.detached).toBe(true);
    expect(s.branch).toBeNull();
  });

  test("counts staged, modified, untracked, conflicted", () => {
    const s = parseGitPorcelain(
      [
        "## main",
        "# stash 2",
        "M  staged-only.js",
        "MM staged-and-modified.js",
        " M worktree-modified.js",
        "?? untracked.txt",
        "UU conflict.txt",
      ].join("\n"),
    );
    expect(s.staged).toBe(2);
    expect(s.modified).toBe(2);
    expect(s.untracked).toBe(1);
    expect(s.conflicted).toBe(1);
    expect(s.stashed).toBe(2);
    expect(isGitDirty(s)).toBe(true);
  });

  test("counts renames and deletions", () => {
    const s = parseGitPorcelain(["## main", "R  old.js -> new.js", " D removed.js"].join("\n"));
    expect(s.renamed).toBe(1);
    expect(s.deleted).toBe(1);
    // A rename is not also a plain staged change.
    expect(s.staged).toBe(0);
  });

  test("counts an unstaged deletion as deleted, not modified", () => {
    const s = parseGitPorcelain(["## main", " D gone.js"].join("\n"));
    expect(s.deleted).toBe(1);
    expect(s.modified).toBe(0);
  });

  test("ignores malformed short lines", () => {
    const s = parseGitPorcelain(["## main", "M"].join("\n"));
    expect(isGitDirty(s)).toBe(false);
  });
});

describe("readGitStatus", () => {
  test("returns null outside a repository", async () => {
    expect(await readGitStatus("/nonexistent")).toBeNull();
  });

  test("reads a repository", async () => {
    const status = await readGitStatus(repo);
    expect(status).not.toBeNull();
    expect(status?.branch).toBe("main");
    expect(status?.detached).toBe(false);
  });
});

describe("GitStatusReader", () => {
  test("coalesces a burst of requests into at most one trailing read", async () => {
    const reader = new GitStatusReader(0);
    let reads = 0;
    for (let i = 0; i < 3; i++) {
      reader.request(repo, () => {
        reads++;
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(reads).toBeGreaterThanOrEqual(1);
    expect(reads).toBeLessThanOrEqual(2);
  });

  test("drops queued work after reset", async () => {
    const reader = new GitStatusReader(50);
    let reads = 0;
    reader.request(repo, () => {
      reads++;
    });
    reader.reset();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(reads).toBe(0);
  });

  test("keeps at least the minimum interval between reads", async () => {
    const reader = new GitStatusReader(60);
    const stamps: number[] = [];
    const record = () => {
      stamps.push(Date.now());
    };
    for (const wait of [100, 100, 150]) {
      reader.request(repo, record);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    expect(stamps.length).toBe(3);
    for (let i = 1; i < stamps.length; i++) {
      expect(stamps[i]! - stamps[i - 1]!).toBeGreaterThanOrEqual(55);
    }
  });
});

describe("GitComponent", () => {
  test("reports the current branch", async () => {
    const component = new GitComponent(repo);
    await new Promise<void>((resolve) => {
      component.bindRender(resolve);
    });
    expect(component.current?.branch).toBe("main");
  });

  test("ignores refreshes and late results after dispose", async () => {
    const component = new GitComponent(repo);
    component.dispose();
    component.refresh(true);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(component.current).toBeNull();
  });
});

describe("footer git segment", () => {
  test("renders branch, counters and marker", () => {
    const [line] = renderFooterLine(80, fakeTheme(), statusOf({ modified: 2, untracked: 1 }), "↑1 ↓2", undefined);
    expect(stripAnsi(line!)).toContain("main");
    expect(stripAnsi(line!)).toContain("[!2 ?1]");
    expect(stripAnsi(line!)).toContain("✗");
    expect(stripAnsi(line!)).toContain("↑1 ↓2");
  });

  test("keeps counters and marker when the branch no longer fits", () => {
    const width = 14;
    const [line] = renderFooterLine(
      width,
      fakeTheme(),
      statusOf({ branch: "feature/very-long-branch-name", modified: 3 }),
      undefined,
      undefined,
    );
    expect(visibleWidth(line!)).toBeLessThanOrEqual(width);
    expect(stripAnsi(line!)).toContain("[!3]");
    expect(stripAnsi(line!)).toContain("✗");
    expect(stripAnsi(line!)).not.toContain("very-long-branch-name");
  });

  test("never exceeds the given width", () => {
    const git = statusOf({ branch: "feature/nested/name", added: 0 } as Partial<GitStatus>);
    for (const width of [80, 40, 24, 16, 10, 6, 3, 1]) {
      for (const line of renderFooterLine(width, fakeTheme(), git, "↑12.3k ↓4.5k", "◆ 2 injections")) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  test("drops extension statuses before the git segment", () => {
    const [line] = renderFooterLine(12, fakeTheme(), statusOf(), "↑1 ↓2", "◆ 2");
    expect(stripAnsi(line!)).toContain("✓");
    expect(stripAnsi(line!)).not.toContain("◆");
  });
});
