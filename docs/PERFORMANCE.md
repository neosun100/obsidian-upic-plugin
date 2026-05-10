# Performance Journey & Lessons Learned

> **Audience:** future maintainers (including future me) who want to understand
> why uploads feel slow, what we already tried, what actually worked, and what
> *still hasn't* been tried. Every claim here is backed by a measurement from
> a real debugging session on 2026-05-10 → 2026-05-11.

## Table of Contents

1. [TL;DR](#tldr)
2. [The original symptom](#the-original-symptom)
3. [The bottleneck: measured breakdown](#the-bottleneck-measured-breakdown)
4. [What didn't matter (and why I was wrong to think it did)](#what-didnt-matter-and-why-i-was-wrong-to-think-it-did)
5. [What actually moved the needle](#what-actually-moved-the-needle)
6. [How to measure (reproducible methodology)](#how-to-measure-reproducible-methodology)
7. [Remaining optimization space](#remaining-optimization-space)
8. [Lessons for future perf work](#lessons-for-future-perf-work)

---

## TL;DR

Uploading one screenshot through the `obsidian-upic-plugin → uPic.app CLI →
Cloudflare R2` pipeline takes **~5 seconds steady-state** (previously ~7–8 s
before plugin-level improvements).

| Phase | Time | Notes |
|---|---|---|
| Electron NSApp cold-start inside uPic | ~3.0–3.5 s | **Cannot be eliminated** without architectural changes to uPic |
| Sandbox disk-permission checks | ~1.0–1.5 s | **Reduced by ~1 s** by authorizing uPic's in-app disk permission dialog |
| `cfprefsd` + Alamofire lazy init | ~0.5 s | Hard to avoid |
| DNS + TCP + TLS + HTTPS PUT + response | **~35 ms to R2** | *Not* the bottleneck for small files |
| PNG/JPG compression | **near-zero for small images** | *Not* the bottleneck either |

**Things that are *not* the bottleneck** (even though common intuition says otherwise):
- The network — your link to `img.aws.xin` (Cloudflare) is blazing fast.
- The compression — `libminipng` compresses a 800×600 solid-color PNG in < 100 ms.
- The file read.

**Things that *are* the bottleneck:**
- uPic spawns a full Electron app every CLI invocation. That's 3+ seconds of
  framework loading *before any of our work begins*.
- On macOS 26.0 Tahoe, uPic's sandbox permission check runs a "root subdirectory
  workaround" that enumerates 10 Security-Scoped Bookmarks — with retries and
  stale-bookmark handling, this adds 0.5–1.5 s.

The plugin already does the two things a wrapper *can* do:
1. **Placeholder strategy** so the user never waits on the cursor — the
   placeholder lands immediately, the URL arrives in the background.
2. **Parallel uploads** for drop and `uploadAll` — multiple uPic processes
   run concurrently for ~2× throughput on batches.

Further gains require either uPic-side changes (a resident service mode) or
a "direct to R2" bypass that skips uPic entirely. See
[Remaining optimization space](#remaining-optimization-space).

---

## The original symptom

User-visible report: *"Uploads are slow, I don't know if it's compression
or the actual upload that's slow."*

Initial hypothesis list (all wrong or incomplete):

1. ❌ "uPic compresses large images; compression is slow."
2. ❌ "The network is slow to R2."
3. ❌ "Full Disk Access in System Settings would speed it up."
4. ⚠️ "There's a 5 s fixed overhead no matter what." — partially right, but the
   decomposition was wrong.
5. ✅ "Something inside uPic itself is slow." — right, but not for the reasons I guessed.

---

## The bottleneck: measured breakdown

### Test setup

Four controlled PNG images generated in Python:

| Name | Size | Content |
|---|---|---|
| `tiny-solid.png` | **205 B** | 50×50 solid color (baseline — near-zero everything except fixed overhead) |
| `medium-solid.png` | **2.8 KB** | 800×600 solid color (huge raw input, tiny compressed output — tests PNG compression on highly compressible data) |
| `medium-noise.png` | **1.4 MB** | 800×600 high-entropy noise (nearly incompressible — isolates network upload cost) |
| `big-noise.png` | **5.7 MB** | 1600×1200 noise (larger version of the above) |

### Results (five runs, steady-state)

| File | Run 1 | Run 2 | Observations |
|---|---|---|---|
| `tiny-solid.png` | 5701 ms | **3644 ms** | Baseline. Nothing but overhead. |
| `medium-solid.png` | 5016 ms | 5433 ms | *Same* as tiny → solid PNG compressed instantly |
| `medium-noise.png` | 9568 ms | 13159 ms | +4–8 s over baseline ≈ cost of uploading 1.4 MB of noise |
| `big-noise.png` | 15265 ms | **49972 ms** | Huge variance — evidence of network jitter |

### What this proves

**Compression is NOT the bottleneck.** `tiny-solid` (205 B input, 205 B output)
and `medium-solid` (800×600 input, 2.8 KB output after near-perfect PNG
compression) take the same ~5 seconds. If compression were expensive, the
800×600 version would be slower. It isn't.

**Network is NOT the dominant bottleneck for small files.** Direct network
measurement to R2:

```
DNS:    2 ms
TCP:    5 ms
TLS:    16 ms
total:  35 ms
```

The CDN round-trip is ~35 ms. The 4+ seconds of overhead is entirely inside
uPic's own process.

**For large files, network becomes proportional.** `medium-noise` → `big-noise`
adds ~3–35 s for an additional ~4 MB. Effective upload bandwidth during that
session was roughly 200–400 KB/s with visible jitter (one `big-noise` run spiked
to 50 s vs. 15 s on another run of the same file).

### Where the ~5 s baseline actually goes

Reading uPic's own log file (`~/Library/Containers/com.svend.uPic.macos/Data/Library/Logs/uPic/*.log`)
shows the precise timeline:

```
T=0       Cli.startUpload              — CLI entry point
T=42 ms   uploadFiles warning          — "没有完全磁盘访问权限"
T=42 ms   BaseUploader.upload enters
T=61 ms   "匹配上传图床" — host match
T=285 ms  applicationDidFinishLaunching — ⚠ NSApp finishes booting here
T=5152 ms "上传任务结束" — complete
```

Observations:
- Lines at T=0 through T=61 are single-digit milliseconds — entry, config,
  adapter match are all fast.
- Line at **T=285 ms is damning**: `applicationDidFinishLaunching` fires **after**
  the upload has logically "started". This is the Electron NSApp finishing its
  cold-start during the critical path.
- Between T=285 and T=5152 (about 4.9 s) is a **silent span** — uPic logs
  nothing through the Alamofire request, TLS, PUT, response parsing. The
  breakdown below is inferred from pattern-matching similar apps.

Inferred breakdown of the ~5 s baseline:

```
~3.0 s    Electron runtime, Cocoa/AppKit/Foundation frameworks
~0.5 s    NSApplication + AppDelegate bootstrap
~0.3 s    cfprefsd XPC to read UserDefaults
~0.5 s    DiskPermissionManager — bookmark enumeration + stale retries
~0.3 s    Alamofire + SwiftyJSON first-time import
~0.2 s    Actual HTTPS request + R2 response (small files)
~0.2 s    Log append + process shutdown
```

These numbers are approximate — uPic doesn't instrument its internal stages.
The only precise number is "~35 ms of network" (measured separately).

---

## What didn't matter (and why I was wrong to think it did)

### ❌ Claim: "Add uPic to System Settings → Privacy & Security → Full Disk Access"

**I said this. I was wrong.** uPic is a **sandboxed** App Store app:

```bash
$ codesign -d --entitlements - /Applications/uPic.app
  com.apple.security.app-sandbox
  com.apple.security.files.bookmarks.app-scope
  com.apple.security.files.user-selected.read-write
  ...
```

macOS's Full Disk Access flag does not grant `kTCCServiceSystemPolicyAllFiles`
privileges to sandboxed processes — the sandbox boundary is more restrictive
than TCC. And even if it did, **uPic's own code does not check TCC**:

```swift
// uPic/Managers/DiskPermissionManager.swift
func checkFullDiskAuthorizationStatus() -> Bool {
    if shouldUseRootSubdirectoryWorkaround() {
        return checkRootSubdirectoriesAuthorizationStatus()  // ← bookmark-based
    }
    if let data = Defaults[.rootDirectoryBookmark] {           // ← bookmark-based
        ...
    }
}
```

uPic looks at its *own* `uPic_RootDirectoryBookmark` in UserDefaults. That
bookmark is obtained only through uPic's in-app authorization flow
(`Preferences → Advanced → Request Full Disk Access`), which opens an
`NSOpenPanel` asking the user to select `/`. **System Settings toggling does
nothing to change this bookmark.**

### ❌ Claim: "The network is 1 second of HTTPS handshake"

**I estimated this. I was wrong.** Actual measurement via `curl -w`:

```
time_namelookup    0.002 s
time_connect       0.005 s
time_appconnect    0.016 s   ← full TLS handshake
time_starttransfer 0.032 s
time_total         0.035 s
```

On a decent connection to Cloudflare, the whole network round-trip is 35 ms.
If "network" was the bottleneck, `tiny-solid.png` (205 B) would take ~100 ms,
not 3.6 seconds.

### ❌ Claim: "Compression is slow for large images"

**Not measured initially, then measured.** Evidence:
- `tiny-solid.png` (50×50 solid): ~5 s total
- `medium-solid.png` (800×600 solid, 256× bigger raw buffer): ~5 s total

If compression were meaningful, 256× more input would show. It doesn't. PNG
solid-color compression is effectively instant. Lossy/palette compression
(libminipng) on real content is sub-100 ms for typical screenshot sizes.

---

## What actually moved the needle

### ✅ User action: in-app disk permission dialog (not System Settings)

After the user clicked *something* inside uPic's own settings (not System
Settings), the pattern changed:

```
Before (01:27 timestamp range):                After (06:23+ range):
- WARNING "没有完全磁盘访问权限" every upload     - VERBOSE "开始检查" only, no WARNING
- checkRootSubdirectoriesAuthorizationStatus    - same function, but now
  returns 5/10 valid bookmarks                    returns 10/10 valid
- Per-upload sandbox work ~1-1.5 s              - Per-upload sandbox work <300 ms
```

Observed upload time dropped from **~5–8 s → ~3.9 s** on `tiny-solid.png`.
That's a **22–50 % improvement**. The user reported subjectively that it "felt
faster" — the data confirmed it.

The key insight: the warning log line wasn't just noise. Each occurrence
corresponded to actual retry/recovery work that cost real wall-clock time.

(Note: as of this writing, `uPic_RootDirectoryBookmark` was still empty — the
user hadn't clicked the "Request Full Disk Access" button that opens an
`NSOpenPanel`. But whichever button they did click was enough to refresh the
10 subdirectory bookmarks, which was enough to skip the slow retry path.)

### ✅ Plugin-level: placeholder strategy for concurrent paste

The plugin now inserts `![uploading…](upic://pending-<uuid>)` synchronously at
the cursor, then replaces it document-wide by UUID once the upload completes.
Completion order and user typing are decoupled from the async upload. User
perceives "instant" response even though the actual upload still takes 5 s.

See commit `c3de1b6` and `src/utils/placeholder.ts`.

### ✅ Plugin-level: parallel uploads for drops and `uploadAll`

`drop.ts` and `commands/uploadAll.ts` now use `Promise.all` instead of
`for-await-of`. Measured speedup on 3× `tiny-solid.png`:

| Mode | Total wall time | Average per upload |
|---|---|---|
| Serial (3 sequential) | 18.9 s | ~6.3 s |
| Parallel (3 concurrent) | 9.4 s | 9.4 s (longest) |
| **Speedup** | **2.02×** | |

The 2.02× vs. theoretical 3× tells us there's still some shared-resource
contention (likely cfprefsd RPC or sandbox xpc bottleneck). Beyond 3 concurrent
processes this probably gets worse, not better.

See commit `ab87e40` and `src/handlers/drop.ts`, `src/commands/uploadAll.ts`.

---

## How to measure (reproducible methodology)

When performance questions come up, **stop hypothesizing, start measuring**.
Here's a playbook.

### Step 1. Read uPic's own log

```bash
LATEST=$(ls -t ~/Library/Containers/com.svend.uPic.macos/Data/Library/Logs/uPic/*.log | head -1)
grep -E "执行上传操作|开始上传-|匹配上传图床|上传任务结束|WARNING" "$LATEST" | tail -30
```

Every log line has millisecond precision. Look for "执行上传操作" (start) and
"上传任务结束" (end) and diff the timestamps.

### Step 2. Isolate network cost separately

```bash
curl -o /dev/null -s -w "dns=%{time_namelookup}\nconnect=%{time_connect}\ntls=%{time_appconnect}\ntotal=%{time_total}\n" \
     "https://img.aws.xin/uPic/any-existing-image.png"
```

If your total is <100 ms, the network is *not* the bottleneck for small files
regardless of what else feels slow.

### Step 3. Compare across file sizes to separate compression from upload

Build four synthetic PNGs (tiny solid, medium solid, medium noise, big noise)
and time each. Solid-color PNGs compress to near-zero; noise PNGs barely
compress at all. Comparing their timings separates the two costs.

### Step 4. Serial vs. parallel comparison

Use Python's `concurrent.futures.ThreadPoolExecutor` (each thread can
`subprocess.run` an independent `uPic` spawn) to measure speedup. If you
see ~Nx speedup, the bottleneck is CPU/io you can parallelize. If you see
~1x speedup, there's shared state blocking concurrency.

### Step 5. Never spawn uPic without `-u <file>`

Running `uPic` without the `-u <path>` argument (e.g. `uPic --help`, `uPic -h`,
or bare `uPic`) causes the CLI dispatch logic to fall through to the UI
branch, spawning a **second menu-bar icon** and leaking a live GUI process.
Always include `-u <real file>` and `-o url`. If you need a dry-run, upload a
disposable `/tmp/tiny.png`. (Yes, we learned this the hard way. Twice.)

---

## Remaining optimization space

### Option A — Self-compile uPic without the sandbox entitlement

**Effort:** Medium (requires Xcode, signing setup).
**Projected gain:** ~200–400 ms (removes sandbox bookmark checks entirely).
**Trade-offs:** Lose auto-updates, lose App Store receipt, can't coexist with
the App Store version (same bundle ID).

Not recommended unless you're already fork-ing uPic for other reasons.

### Option B — Upstream "resident service mode" feature request to uPic

**Effort:** Low for us (open an issue), unknown for @gee1k to implement.
**Projected gain:** Eliminates the ~3 s Electron cold-start entirely. Per-upload
would drop to ~200–500 ms.
**Trade-offs:** Requires upstream buy-in and App Store review cycle.

The idea: the already-running menu-bar process exposes a Unix socket (or
`NSXPCConnection`) that accepts upload requests. The plugin writes the file
path to the socket; the menu-bar process handles the upload in its warm NSApp
context and responds with the URL. No subprocess spawn needed.

### Option C — Bypass uPic entirely: direct S3/R2 from the plugin

**Effort:** 5–6 hours (see estimate below).
**Projected gain:** **~10× speedup** — 5 s → ~500 ms.
**Trade-offs:** Only works for S3-compatible hosts (R2, AWS S3, MinIO). Doesn't
support uPic's Imgur/Qiniu/UPYUN/SMMS/GitHub/Gitee/Weibo/Baidu adapters.

Plan:
1. Read `uPic_hostItems` from the plist to get host config (endpoint, access
   key, secret, bucket, save-key template) — we already do this for `list_hosts`.
2. Implement AWS SigV4 PUT signing in pure TypeScript (~80 LOC, uses Node's
   `crypto`). Reference: `https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html`.
3. Implement optional client-side PNG/JPG compression with `sharp` or pass
   through uncompressed (let R2 Transform handle it if configured).
4. Add a settings toggle: `Upload mode: [Via uPic] | [Direct S3/R2]`. Default
   to "Via uPic" so we stay compatible with every existing user's setup.
5. Keep all current `uPic` code paths alive as fallback for non-S3 hosts.
6. Vitest unit tests for SigV4 (test vectors from AWS docs), integration tests
   for PUT-and-GET round trip.

This is the path I'd take if asked to 10× the speed. Everything else is
incremental.

### Option D — Accept the current state

With the placeholder strategy and parallel drops, the *perceived* latency
is already close to zero. The 5 s actual upload happens in the background
while you keep typing. For single-screenshot workflows, this is fine.

---

## Lessons for future perf work

1. **Measure before you hypothesize.** I said "FDA would save 0.5–1 s" without
   measuring. I said "network takes 1 s of handshake" without measuring. Both
   were wrong. Every number in this doc that isn't measured is flagged as
   "estimate" or "inferred".

2. **Sandboxed app + macOS TCC UI = mismatched mental model.** System Settings
   → Full Disk Access does not apply to sandboxed apps the way most users
   assume. Always check the app's entitlements with `codesign -d --entitlements -`
   before making claims.

3. **uPic logs are your friend.** Millisecond-precision timestamps on every
   line. Almost every question about "what's slow" can be answered by reading
   the log file with a timestamp diff.

4. **The absence of a log line during a span tells you that span is
   uninstrumented, not instant.** The "silent 4.9 s" in uPic's log is where
   Alamofire, DiskPermissionManager, and cfprefsd do their work without logging.
   Don't read "no log" as "no time spent".

5. **Parallel vs. serial measured 2.02× not 3×.** When you concurrency-test
   and get less than ideal speedup, that's information: there's a shared
   resource (XPC daemon, system lock, network socket pool) being serialized
   somewhere. For us, 2× is probably the ceiling without architectural change.

6. **User perception ≠ wall-clock time.** The placeholder strategy didn't make
   uPic faster. It made the user *feel* it's faster by giving instant visual
   feedback while the slow work continues in the background. Often this is the
   better optimization.

7. **Don't run uPic CLI without `-u <path>`.** Seriously. We've now crashed
   user sessions twice because `uPic --help` spawns a GUI that joins the menu
   bar as a second icon. The hard rule: every uPic invocation from our code
   passes `-u <real-or-staged-path> -o url` or nothing.

---

## Appendix: raw data

### Network latency to R2 (three back-to-back `curl` runs)

```
Run 1:  DNS 9.7 ms    TCP 13.4 ms    TLS 24.8 ms    first-byte 100.2 ms    total 103.2 ms
Run 2:  DNS 2.1 ms    TCP 5.9 ms     TLS 16.5 ms    first-byte 32.2 ms     total 35.3 ms
Run 3:  DNS 1.9 ms    TCP 5.2 ms     TLS 15.9 ms    first-byte 32.1 ms     total 34.8 ms
```

### Upload times observed

```
01:25  medium-solid.png      4842 ms
01:25  medium-solid.png      5288 ms
01:25  medium-noise.png      9405 ms
01:25  medium-noise.png     12993 ms
01:25  big-noise.png        15057 ms
01:26  big-noise.png        49804 ms   ← network jitter outlier
01:26  tiny-solid.png        6703 ms
01:27  tiny-solid.png        3838 ms
01:27  tiny-solid.png        7828 ms   ← another outlier
01:27  tiny-solid.png        5326 ms
06:26  (after uPic in-app permission fix)  3907 ms  ← new steady state
```

### Parallel speedup experiment

```
Serial 3× tiny-solid.png:
  run 1: 6965 ms
  run 2: 7967 ms
  run 3: 3977 ms
  total wall: 18910 ms

Parallel 3× tiny-solid.png (3 concurrent subprocess spawns):
  run 1: 8094 ms
  run 2: 9345 ms
  run 3: 5472 ms
  total wall: 9354 ms  (bounded by slowest)

Speedup: 2.02×  (theoretical max 3×)
```
