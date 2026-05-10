/**
 * Thin wrapper around the uPic CLI.
 *
 * Responsibilities:
 *   1. Locate the uPic binary (configurable via settings).
 *   2. Spawn it with `-u <path> -o url` — never invoke a shell.
 *   3. Stage paths that uPic's sandbox can't read (files outside its
 *      Security-Scoped Bookmark whitelist) into ~/.upic-staging/.
 *   4. Parse URL from stdout via extractUrl / isHttpUrl.
 *   5. Return a structured UploadResult (or throw with stdout+stderr).
 *
 * Mirrors the logic in the sibling `upic-mcp` Python project — kept in lock
 * step so fixes in one inform the other.
 */
import { spawn } from "child_process";
import { createHash } from "crypto";
import { existsSync, mkdirSync, copyFileSync, statSync } from "fs";
import { homedir } from "os";
import { basename, resolve, sep } from "path";

import { extractUrl, isHttpUrl } from "./utils/url-extract";

export const DEFAULT_UPIC_BINARY = "/Applications/uPic.app/Contents/MacOS/uPic";
export const STAGING_DIR = resolve(homedir(), ".upic-staging");
export const UPLOAD_TIMEOUT_MS = 120_000;

/**
 * Paths whose realpath falls under one of these prefixes do NOT need staging —
 * uPic's sandbox already has bookmarks for them.
 */
export const SANDBOX_OK_PREFIXES: readonly string[] = Object.freeze([
  homedir(),
  "/Users/",
  "/Applications/",
  "/System/",
  "/opt/",
  "/Volumes/",
  "/cores/",
]);

export interface UploadOptions {
  /** Override binary location (e.g. for a dev build of uPic). */
  upicBinary?: string;
  /** Override timeout. Defaults to 120 s. */
  timeoutMs?: number;
}

export interface UploadResult {
  url: string;
  source: string;
  stagedFrom: string | null;
  sizeBytes: number;
  elapsedMs: number;
}

export class UpicUploadError extends Error {
  constructor(
    msg: string,
    public readonly stdout: string = "",
    public readonly stderr: string = "",
  ) {
    super(msg);
    this.name = "UpicUploadError";
  }
}

/** Whether a path lives under one of the sandbox-whitelisted prefixes. */
export function needsStaging(path: string): boolean {
  const resolved = resolve(path);
  return !SANDBOX_OK_PREFIXES.some(
    (p) =>
      resolved === p ||
      resolved.startsWith(p.endsWith(sep) ? p : p + sep),
  );
}

/**
 * Copy the source file into ~/.upic-staging/ under a content-hashed name so
 * repeat uploads of identical bytes dedupe on disk. Returns the staged path.
 */
export function stageFile(src: string): string {
  if (!existsSync(STAGING_DIR)) {
    mkdirSync(STAGING_DIR, { recursive: true });
  }
  // Content-hash prefix (first 8 hex chars of SHA-1).
  // SHA-1 is fine here — pure dedup key, no security guarantee needed.
  const hasher = createHash("sha1");
  hasher.update(require("fs").readFileSync(src));
  const short = hasher.digest("hex").slice(0, 8);
  const dest = resolve(STAGING_DIR, `${short}_${basename(src)}`);
  if (!existsSync(dest)) {
    copyFileSync(src, dest);
  }
  return dest;
}

export interface RunUpicResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * Low-level: spawn uPic with the given file paths and -o url. Never uses a
 * shell. Returns both streams and the exit code. Throws on timeout.
 */
export function runUpic(
  paths: string[],
  opts: UploadOptions = {},
): Promise<RunUpicResult> {
  const binary = opts.upicBinary || DEFAULT_UPIC_BINARY;
  const timeout = opts.timeoutMs ?? UPLOAD_TIMEOUT_MS;
  const args = ["-u", ...paths, "-o", "url"];

  return new Promise((resolveP, rejectP) => {
    const proc = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill("SIGKILL");
      } catch {
        /* noop */
      }
      rejectP(new UpicUploadError(`uPic timed out after ${timeout}ms`, stdout, stderr));
    }, timeout);

    proc.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    proc.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    proc.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectP(new UpicUploadError(`uPic spawn failed: ${err.message}`, stdout, stderr));
    });
    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveP({ stdout, stderr, code });
    });
  });
}

/**
 * High-level: upload a single file. Handles sandbox staging, stdout parsing,
 * and error surfacing. Caller should catch UpicUploadError.
 */
export async function uploadFile(
  path: string,
  opts: UploadOptions = {},
): Promise<UploadResult> {
  if (!existsSync(path)) {
    throw new UpicUploadError(`file not found: ${path}`);
  }
  const st = statSync(path);
  if (!st.isFile()) {
    throw new UpicUploadError(`not a regular file: ${path}`);
  }

  const resolvedPath = resolve(path);
  let stagedFrom: string | null = null;
  let uploadPath = resolvedPath;

  // Skip re-staging if the file is already inside STAGING_DIR.
  const stagingResolved = resolve(STAGING_DIR);
  const alreadyInStaging =
    resolvedPath === stagingResolved ||
    resolvedPath.startsWith(stagingResolved + sep);

  if (!alreadyInStaging && needsStaging(resolvedPath)) {
    stagedFrom = resolvedPath;
    uploadPath = stageFile(resolvedPath);
  }

  const started = Date.now();
  const { stdout, stderr } = await runUpic([uploadPath], opts);
  const elapsedMs = Date.now() - started;

  const url = extractUrl(stdout);
  if (!isHttpUrl(url)) {
    throw new UpicUploadError(
      `uPic upload failed: ${url ?? "unknown error"}`,
      stdout,
      stderr,
    );
  }

  return {
    url,
    source: resolvedPath,
    stagedFrom,
    sizeBytes: st.size,
    elapsedMs,
  };
}
