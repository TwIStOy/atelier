import { execFile } from "node:child_process";

export const GIT_TIMEOUT_MS = 2000;
/** Throttle between two working-tree reads, so a burst of tool calls coalesces. */
export const GIT_MIN_INTERVAL_MS = 500;

export interface GitStatus {
  branch: string | null;
  detached: boolean;
  longHash: string | null;
  ahead: number;
  behind: number;
  stashed: number;
  staged: number;
  modified: number;
  untracked: number;
  conflicted: number;
  renamed: number;
  deleted: number;
}

export function emptyGitStatus(): GitStatus {
  return {
    branch: null,
    detached: false,
    longHash: null,
    ahead: 0,
    behind: 0,
    stashed: 0,
    staged: 0,
    modified: 0,
    untracked: 0,
    conflicted: 0,
    renamed: 0,
    deleted: 0,
  };
}

export function isGitDirty(status: GitStatus): boolean {
  return status.staged + status.modified + status.untracked + status.conflicted + status.renamed + status.deleted > 0;
}

function parseBranchHeader(header: string, status: GitStatus): void {
  if (header.startsWith("HEAD (no branch)")) {
    status.detached = true;
    return;
  }
  const branchMatch = header.match(/^(\S+?)(?:\.\.\.\S+)?(?:\s+\[([^\]]+)\])?$/);
  if (branchMatch) status.branch = branchMatch[1];
  if (branchMatch?.[2]) applyAheadBehind(branchMatch[2], status);
}

function applyAheadBehind(bracket: string, status: GitStatus): void {
  for (const part of bracket.split(", ")) {
    const ahead = part.match(/^ahead (\d+)$/);
    if (ahead) status.ahead = parseInt(ahead[1], 10);
    const behind = part.match(/^behind (\d+)$/);
    if (behind) status.behind = parseInt(behind[1], 10);
  }
}

function isConflicted(x: string, y: string): boolean {
  return x === "U" || y === "U" || (x === "C" && y === "C") || (x === "A" && y === "A") || (x === "D" && y === "D");
}

// Index (X) and work-tree (Y) columns of one `git status --porcelain` entry.
// A rename moves the source path into the entry, so it is counted as a rename
// instead of a plain staged change.
function countEntryFlags(x: string, y: string, status: GitStatus): void {
  if (isConflicted(x, y)) {
    status.conflicted++;
    return;
  }
  if (x === "?" && y === "?") {
    status.untracked++;
    return;
  }
  if (x === "R") status.renamed++;
  if (x === "D" || y === "D") status.deleted++;
  if (x !== " " && x !== "?" && x !== "R" && x !== "D") status.staged++;
  if (y === "M") status.modified++;
}

/**
 * Parse `git status --porcelain=v1 --branch --show-stash` output into a
 * structured status. Branch header forms handled:
 *   `## main` · `## main...origin/main` · `## main...origin/main [ahead 2]`
 *   `## main [ahead 2, behind 1]` · `## HEAD (no branch)` (detached)
 */
export function parseGitPorcelain(stdout: string): GitStatus {
  const status = emptyGitStatus();
  for (const line of stdout.split("\n")) {
    if (line === "") continue;
    if (line.startsWith("## ")) {
      parseBranchHeader(line.slice(3), status);
      continue;
    }
    if (line.startsWith("# stash ")) {
      status.stashed = parseInt(line.slice(8).trim(), 10) || 0;
      continue;
    }
    if (line.length >= 2) countEntryFlags(line[0] ?? " ", line[1] ?? " ", status);
  }
  return status;
}

/** One long-lived serialized reader; every request is coalesced into a trailing read. */
export class GitStatusReader {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private generation = 0;
  private lastStartedAt = -Infinity;
  private pending: { cwd: string; onStatus: (status: GitStatus | null) => void } | null = null;
  private readonly minimumIntervalMs: number;

  constructor(minimumIntervalMs = 500) {
    this.minimumIntervalMs = minimumIntervalMs;
  }

  /** Ask for a read; `immediate` bypasses the throttle (session start, config change). */
  request(cwd: string, onStatus: (status: GitStatus | null) => void, immediate = false): void {
    this.pending = { cwd, onStatus };
    if (this.inFlight || this.timer !== null) return;
    const delay = immediate ? 0 : Math.max(0, this.minimumIntervalMs - (Date.now() - this.lastStartedAt));
    if (delay === 0) {
      void this.read();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.read();
    }, delay);
    this.timer.unref?.();
  }

  /** Drop queued work and invalidate results already on their way. */
  reset(): void {
    this.generation++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.lastStartedAt = -Infinity;
  }

  private async read(): Promise<void> {
    const request = this.pending;
    if (this.inFlight || !request) return;
    this.pending = null;
    this.inFlight = true;
    this.lastStartedAt = Date.now();
    const generation = this.generation;
    try {
      const status = await readGitStatus(request.cwd);
      if (generation !== this.generation) return;
      request.onStatus(status);
    } finally {
      this.inFlight = false;
      if (this.pending) this.scheduleTrailing();
    }
  }

  /** A request arrived while reading: run once more, never before the minimum interval. */
  private scheduleTrailing(): void {
    if (this.timer !== null) return;
    const delay = Math.max(0, this.minimumIntervalMs - (Date.now() - this.lastStartedAt));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.read();
    }, delay);
    this.timer.unref?.();
  }
}

function gitArgs(args: string[], cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, encoding: "utf-8", timeout: GIT_TIMEOUT_MS }, (err, stdout) => {
      resolve(err ? null : stdout);
    });
  });
}

/** Full branch + working-tree read. Returns null when git itself is unavailable. */
export async function readGitStatus(cwd: string): Promise<GitStatus | null> {
  const stdout = await gitArgs(["status", "--porcelain=v1", "--branch", "--show-stash"], cwd);
  if (stdout === null) return null;
  const status = parseGitPorcelain(stdout);
  if (status.detached) {
    const hash = await gitArgs(["rev-parse", "HEAD"], cwd);
    status.longHash = hash?.trim() || null;
  }
  return status;
}

export class GitComponent {
  private status: GitStatus | null = null;
  private readonly reader: GitStatusReader;
  private requestRender: (() => void) | null = null;
  private disposed = false;
  private cwd: string;

  constructor(cwd: string, reader: GitStatusReader = new GitStatusReader(GIT_MIN_INTERVAL_MS)) {
    this.cwd = cwd;
    this.reader = reader;
  }

  get current(): GitStatus | null {
    return this.status;
  }

  /** Bind the render callback and take the first read. */
  bindRender(fn: () => void) {
    this.requestRender = fn;
    this.refresh(true);
  }

  /** Re-read on demand (agent run settled, branch changed, config changed). */
  refresh(immediate = false) {
    if (this.disposed) return;
    this.reader.request(
      this.cwd,
      (status) => {
        if (this.disposed) return;
        this.status = status;
        this.requestRender?.();
      },
      immediate,
    );
  }

  dispose() {
    this.disposed = true;
    this.reader.reset();
    this.requestRender = null;
  }
}
