# Changelog

All notable changes to this project will be documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **Concurrent paste race condition.** When the user pasted multiple images
  in quick succession, the async uploads would complete in an unpredictable
  order and each `editor.replaceSelection` call would land at the current
  cursor position — producing out-of-order URLs, runs of concatenated links,
  and URLs that appeared in unrelated parts of the note if the user kept
  typing while uploads were in flight.

  The fix introduces a **placeholder strategy** (see [`src/utils/placeholder.ts`](./src/utils/placeholder.ts)):
  paste / drop synchronously insert a unique placeholder
  (`![uploading…](upic://pending-<uuid>)`) at the cursor *before* starting
  the upload, and completion does a document-wide search-and-replace anchored
  on the UUID. Uploads can now finish in any order without racing; the user
  can keep typing and the placeholders stay pinned where they were inserted.

  Additional benefits:
  - Temp-file names use the placeholder's UUID instead of `Date.now()`,
    eliminating a theoretical same-millisecond collision.
  - On upload failure the placeholder is rewritten in place to a vault
    wikilink fallback (no data loss, and broken uploads are visibly marked).
  - Drop handler retains a single progress notice ("Uploading 3/5...") while
    still benefiting from the placeholder anchoring.

### Added

- `src/utils/placeholder.ts` — 111-line placeholder module with
  `createPlaceholder` / `replacePlaceholder` / `findPlaceholders` /
  `isPendingUrl` helpers.
- 17 new `tests/placeholder.test.ts` cases covering id uniqueness, alt
  preservation, idempotence when the placeholder was deleted, and four
  concurrency scenarios (reverse-order completion, typing between pastes,
  one-fails-others-unaffected, 10-placeholder shuffled replace).
- **Test count: 46 → 63** (all passing, runs in ~300 ms offline).

### Documentation

- **`docs/PERFORMANCE.md`** — full performance journey and lessons learned
  from a deep 2026-05-10 → 05-11 debugging session. Covers measurement
  methodology, the ~5 s fixed overhead breakdown (Electron cold-start +
  sandbox bookmark checks dominate; compression and network are *not* the
  bottleneck), common misconceptions (macOS Full Disk Access does not apply
  to sandboxed apps!), and three optimization paths for future work
  including a ~10× speedup via direct S3/R2 bypass. Includes raw data from
  network latency measurements and serial vs. parallel upload experiments.
- Three hand-drawn SVG architecture diagrams in `docs/`, rendered at 2×
  resolution and hosted on the CDN for inline use in README and docs:
  - `architecture.svg` — four-layer system diagram (Obsidian editor → TS
    plugin → uPic.app CLI → image host) with every internal module labeled.
  - `event-flow.svg` — three-trigger pipeline (paste / drag / command)
    funneling through frontmatter + sandbox gates into a single spawn call.
  - `ecosystem.svg` — relationship between uPic.app, `upic-mcp`, and this
    plugin, highlighting the shared design.
- README now embeds these diagrams in the Features, How It Works, and
  Related Projects sections so they render correctly on GitHub, Notion, and
  any Markdown viewer.
- README gained a new "Performance" section linking to the deep-dive doc.

### Changed

- **Parallelized batch uploads.** `drop.ts` and `commands/uploadAll.ts` now
  use `Promise.all` instead of serial `for-await-of`, measured at ~2.02×
  speedup for 3-file batches. Combined with the placeholder strategy this
  is fully race-safe — concurrent uploads can't clobber each other's
  cursor positions. See commit `ab87e40`.
- README "How It Works" section rewritten: ASCII-art diagram replaced by the
  `architecture.png` CDN image, and a new **Event Flow** subsection added
  with the `event-flow.png` diagram showing both decision gates
  (frontmatter and sandbox).
- README "Related Projects" renamed and illustrated with the ecosystem
  diagram, making the two-wrapper relationship explicit at a glance.
- Project layout table updated to include the new `docs/` directory.

## [0.1.0] — 2026-05-11

Initial public release. TypeScript Obsidian plugin that uploads images via the
installed [uPic.app](https://github.com/gee1k/uPic) and rewrites links inline.

### Added

- **Paste image auto-upload.** When you paste an image from the clipboard
  (`Cmd+V`), the plugin intercepts it, uploads via uPic, and inserts
  `![](https://img.aws.xin/uPic/...)` at the cursor. If the upload fails,
  the image falls back to a local vault attachment so your content isn't lost.
- **Drag-and-drop auto-upload.** Drag an image file from Finder into the
  editor and it uploads automatically instead of becoming a local attachment.
- **"Upload all local images in current note" command.** Scans the active note
  for both `![alt](path.png)` and `![[path.png]]` syntaxes, uploads every
  local image it finds, and rewrites the links to CDN URLs in one atomic
  operation. Network URLs are left untouched. Optional toggle to delete the
  local vault copy after successful upload.
- **"Download all network images in current note to local" command.** The
  inverse: fetches every `![](https://...)` image and saves it to the vault
  as a wikilink, using Obsidian's `requestUrl` so proxy / CORS settings
  are respected.
- **Context-menu "Upload image to uPic".** Right-click a local image in edit
  mode to upload it in-place (the match under the cursor is the target).
- **Settings tab.** Configure uPic binary path, per-event toggles
  (paste / drag), "delete local after upload" preference, success toasts,
  and per-upload timeout.
- **Frontmatter override.** Add `upic-auto-upload: false` to a note's
  frontmatter to disable automatic upload for that file only. Commands still
  work manually.
- **Sandbox path workaround.** Files outside uPic's Security-Scoped Bookmark
  whitelist (`~/`, `/Users/`, `/Applications/`, `/System/`, `/opt/`,
  `/Volumes/`, `/cores/`) are transparently staged into `~/.upic-staging/`
  using a SHA-1 content hash so uploads work for any path. Idempotent:
  identical bytes reuse the same staged file.
- **Test suite.** 46 vitest tests across 3 files covering URL extraction,
  markdown/wikilink parsing, frontmatter parsing, sandbox classification,
  and staging dedup.

### Architecture

This plugin is a standalone TypeScript/Obsidian package. It shares design
philosophy (and a near-identical `_run_upic` / `_extract_url` implementation)
with the companion Python project
[`upic-mcp`](https://github.com/neosun100/upic-mcp), which exposes uPic to
AI agents via the Model Context Protocol. Both projects wrap the installed
uPic.app without modifying its source.

### Requirements

- macOS (uPic is macOS-only)
- Obsidian 1.4.0 or later
- [uPic.app](https://apps.apple.com/cn/app/id1549159979) installed and logged
  into at least one host

### Known Limitations

- No host-per-upload selection yet — uploads always use uPic's UI-configured
  default host. Change it via the uPic menu bar.
- No progress bar for large uploads; a persistent toast is shown while in
  flight.
- Timeouts use a simple per-upload deadline; no exponential backoff or retry
  yet.

[0.1.0]: https://github.com/neosun100/obsidian-upic-plugin/releases/tag/0.1.0
