import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from "fs";
import { tmpdir, homedir } from "os";
import { resolve, sep } from "path";

import { needsStaging, stageFile, STAGING_DIR } from "../src/upic";

describe("needsStaging", () => {
  it("returns false for $HOME subpaths", () => {
    expect(needsStaging(resolve(homedir(), "photo.png"))).toBe(false);
  });

  it("returns false for /Applications subpaths", () => {
    expect(
      needsStaging("/Applications/uPic.app/Contents/Info.plist"),
    ).toBe(false);
  });

  it("returns true for /private/var/... (outside whitelist)", () => {
    // Vitest tmp directories live under /private/var/folders/...
    const tmp = mkdtempSync(resolve(tmpdir(), "upic-test-"));
    try {
      expect(needsStaging(tmp)).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("returns true for synthetic paths outside the whitelist", () => {
    expect(needsStaging("/private/etc/hostname")).toBe(true);
    expect(needsStaging("/nowhere/really/foo.png")).toBe(true);
  });
});

describe("stageFile", () => {
  let src: string;

  beforeAll(() => {
    src = resolve(tmpdir(), `upic-stage-test-${Date.now()}.txt`);
    writeFileSync(src, "CONTENT-FOR-STAGING");
  });

  afterAll(() => {
    if (existsSync(src)) rmSync(src);
    // We don't clean up STAGING_DIR because other test runs / production uses
    // might have files here. Our content hash is unique enough that we won't clash.
  });

  it("copies the file into STAGING_DIR with a content-hash prefix", () => {
    const staged = stageFile(src);
    expect(staged.startsWith(STAGING_DIR + sep)).toBe(true);
    expect(existsSync(staged)).toBe(true);
    // Filename shape: <8 hex chars>_<original>
    const name = staged.split(sep).pop()!;
    expect(/^[0-9a-f]{8}_/.test(name)).toBe(true);
    // Clean up the staged file so repeat runs don't linger.
    rmSync(staged, { force: true });
  });

  it("is idempotent: same content → same staged path (no duplicate writes)", () => {
    const staged1 = stageFile(src);
    const mtime1 = require("fs").statSync(staged1).mtimeMs;
    const staged2 = stageFile(src);
    const mtime2 = require("fs").statSync(staged2).mtimeMs;
    expect(staged2).toBe(staged1);
    expect(mtime2).toBe(mtime1);
    rmSync(staged1, { force: true });
  });
});
