# obsidian-upic-plugin

> **Automatic image uploading in [Obsidian](https://obsidian.md) via [uPic.app](https://github.com/gee1k/uPic).**
> Paste, drag, or batch-upload local images and get back stable CDN URLs inline. Zero servers. Zero config. Inherits everything from your uPic UI settings.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/typescript-5.3-blue.svg)](https://www.typescriptlang.org/)
[![Obsidian](https://img.shields.io/badge/obsidian-1.4+-purple.svg)](https://obsidian.md)
[![Tests: 46 passed](https://img.shields.io/badge/tests-46%20passed-brightgreen.svg)](#testing)
[![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)](#)

## Why

Existing Obsidian image-upload plugins (like [`obsidian-image-auto-upload-plugin`](https://github.com/renmu123/obsidian-image-auto-upload-plugin)) rely on [PicGo](https://github.com/Molunerfinn/PicGo) running as a local HTTP server. That means: another app to keep open, another port to manage, and another auth surface.

**uPic already does everything PicGo does** — and it's a menu-bar app that runs invisibly and supports 12+ hosts (Amazon S3/R2, Qiniu, UPYUN, Aliyun, Tencent, Imgur, GitHub, Gitee, SMMS, Weibo, Baidu BOS, custom). All this plugin does is spawn `uPic -u file -o url` when you need an upload — no server, no network coordination, no config duplication.

## Features

| Feature | Trigger | Behavior |
|---|---|---|
| **Paste auto-upload** | `Cmd+V` an image from clipboard | Upload via uPic → replace paste with `![](cdn_url)` |
| **Drag auto-upload** | Drag image file from Finder into editor | Upload via uPic → insert `![](cdn_url)` |
| **Upload all local images** | Command palette → "Upload all local images in current note" | Scan both `![]()` and `![[]]` syntaxes, upload every local image, rewrite links atomically |
| **Download all network images** | Command palette → "Download all network images in current note to local" | Inverse of the above; fetches `![](https://...)` into the vault |
| **Context-menu upload** | Right-click a local image link | Upload that single image in-place |
| **Frontmatter override** | `upic-auto-upload: false` in note YAML | Disable automatic upload for that note (commands still work) |
| **Settings panel** | Settings → uPic Uploader | Configure binary path, per-event toggles, delete-local-after-upload, timeout |

## Requirements

- macOS (uPic is macOS-only)
- [Obsidian](https://obsidian.md) 1.4.0 or later
- [uPic.app](https://apps.apple.com/cn/app/id1549159979) installed in `/Applications/` and logged into at least one image host
- No Node / Python needed at runtime — the built plugin ships as a single `main.js`

## Installation

### Option A — Community Plugin store (when published)

Not yet listed in the Obsidian Community Plugins catalog. Submission pending.

### Option B — Manual install (available now)

1. Open your vault folder in Finder and navigate to `.obsidian/plugins/`. Create the `plugins` folder if it doesn't exist.
2. Create a subfolder named `obsidian-upic-plugin`.
3. Download the [latest release](https://github.com/neosun100/obsidian-upic-plugin/releases) and drop `main.js` + `manifest.json` into that folder.
4. Restart Obsidian.
5. Settings → Community Plugins → enable **uPic Uploader**.

### Option C — Build from source (for developers)

```bash
git clone https://github.com/neosun100/obsidian-upic-plugin.git
cd obsidian-upic-plugin
npm install
npm run build
# Copy main.js + manifest.json into your vault's .obsidian/plugins/obsidian-upic-plugin/
```

Or symlink directly for hot-reload development:

```bash
ln -s "$(pwd)" /path/to/vault/.obsidian/plugins/obsidian-upic-plugin
npm run dev  # esbuild watch mode
```

## Usage

### Paste an image

Copy any image to the clipboard (screenshot, browser image, etc.) then `Cmd+V` in the editor. You'll see:

```
Uploading pasted image via uPic...
```

and then the Markdown `![](https://img.aws.xin/uPic/...)` appears at the cursor. If upload fails, the image is still saved as a local vault attachment so you don't lose it.

### Drag an image

Drag any `.png` / `.jpg` / `.gif` / `.webp` / etc. from Finder or the desktop into the editor. Same behavior as paste.

### Batch upload existing local images

1. Open a note with local image links like `![](photo.png)` or `![[photo.png]]`.
2. Command palette (`Cmd+P`) → "Upload all local images in current note".
3. Every local image is uploaded and the links are rewritten to CDN URLs atomically. Network URLs (`https://...`) are left alone.

### Batch download external images to local

The inverse operation — useful when you want to archive a note with external images into the vault:

1. Open a note referencing `![](https://some-cdn.com/image.jpg)` links.
2. Command palette → "Download all network images in current note to local".
3. Each network image is fetched via Obsidian's `requestUrl` (respects proxy settings), saved to the vault's attachment folder, and the link becomes `![[image.jpg]]`.

### Right-click to upload a single image

Right-click a local image link in edit mode → **Upload image to uPic**. Same as batch upload but only for the image under the cursor.

### Disable for a specific note

Add to the note's frontmatter:

```yaml
---
upic-auto-upload: false
---
```

Paste / drag auto-upload is now a no-op in this note. Manual commands still work.

## Settings

Settings → Community Plugins → uPic Uploader → ⚙.

| Setting | Default | Purpose |
|---|---|---|
| uPic binary path | `/Applications/uPic.app/Contents/MacOS/uPic` | Absolute path to the uPic executable. Change only for non-standard installs. |
| Auto-upload on paste | ✅ on | Intercept `Cmd+V` for clipboard images. |
| Auto-upload on drag | ✅ on | Intercept dropped image files. |
| Delete local attachment after upload | ❌ off | After successful upload via "Upload all" command, delete the original vault file. Safer off; turn on once you're confident. |
| Show success notifications | ✅ on | Toast on every successful upload. Turn off if too noisy. |
| Upload timeout (seconds) | 120 | Abort uPic if it hangs. |

## How It Works

```
┌─────────────────────────────────────────────────┐
│       Obsidian editor (TypeScript plugin)       │
│                                                 │
│  • Paste / drag / context-menu event handlers  │
│  • "Upload all" / "Download all" commands       │
│  • Markdown + wikilink image parser             │
│  • YAML frontmatter gate                        │
│  • Fallback-to-vault on upload failure          │
└─────────────────┬───────────────────────────────┘
                  │ child_process.spawn(...)
                  │ never uses shell
                  ▼
┌─────────────────────────────────────────────────┐
│   /Applications/uPic.app (unmodified)           │
│                                                 │
│   1. Read UserDefaults (default host, quality)  │
│   2. Compress via BaseUploaderUtil              │
│      (libminipng for PNG, NSBitmap for JPG)     │
│   3. Upload to configured host                  │
│   4. Print URL to stdout                        │
└─────────────────┬───────────────────────────────┘
                  │ HTTPS
                  ▼
┌─────────────────────────────────────────────────┐
│  Image host (S3/R2, Qiniu, Imgur, ... 12 total) │
└─────────────────────────────────────────────────┘
```

### Sandbox Path Staging

uPic is a Sandboxed macOS app. Its CLI mode can only read files under paths with valid Security-Scoped Bookmarks: `~/`, `/Users/`, `/Applications/`, `/System/`, `/opt/`, `/Volumes/`, `/cores/`. Everything else returns `isReadableFile: false` and the upload silently fails.

This plugin detects out-of-whitelist paths and transparently copies them to `~/.upic-staging/<sha1prefix>_<filename>` before invoking uPic. Staging is idempotent — re-uploading the same bytes reuses the existing staged file rather than duplicating.

Clipboard paste images are written to `tmpdir()` first, so they always go through the staging path. This keeps the hot code path simple: *always* stage unless the source is already in the whitelist.

## Testing

```bash
npm test              # 46 tests, runs in <500ms, fully offline
npm run typecheck     # TypeScript strict-null checks
```

### Test breakdown

| File | Count | Covers |
|---|---|---|
| [`tests/url-extract.test.ts`](./tests/url-extract.test.ts) | 10 | uPic stdout parsing: marker detection, CRLF, whitespace handling, error-message fallthrough |
| [`tests/markdown.test.ts`](./tests/markdown.test.ts) | 28 | Markdown + wikilink image parsing, extension detection, network URL detection, rewrite ordering, frontmatter gate |
| [`tests/upic.test.ts`](./tests/upic.test.ts) | 8 | Sandbox whitelist classification, staging dedup, content-hash filename generation |

The tests run fully offline — they don't spawn uPic or touch the network. Event handlers and Obsidian API integration are exercised in a real vault during manual testing; adding Obsidian-app automation tests (via something like [obsidian-tools](https://github.com/lucasoshiro/obsidian-tools)) is on the roadmap.

## Project Layout

```
obsidian-upic-plugin/
├── manifest.json              Obsidian plugin metadata (id, name, version, minAppVersion)
├── main.ts                    Plugin entry: onload() registers handlers + commands
├── main.js                    Built artifact (esbuild output)
├── esbuild.config.mjs         Build: bundle TS → main.js with obsidian externalized
├── src/
│   ├── upic.ts                spawn uPic CLI, sandbox staging, error types
│   ├── settings.ts            SettingsTab UI + persistence
│   ├── handlers/
│   │   ├── paste.ts           editor-paste event → upload → insert markdown
│   │   ├── drop.ts            editor-drop event → upload → insert markdown
│   │   └── contextMenu.ts     editor-menu event → "Upload image to uPic"
│   ├── commands/
│   │   ├── uploadAll.ts       scan + upload + rewrite all local images
│   │   └── downloadAll.ts     scan + download + rewrite all network images
│   └── utils/
│       ├── url-extract.ts     parse uPic stdout → URL
│       ├── markdown.ts        find/rewrite ![]() and ![[]] syntaxes
│       └── frontmatter.ts     per-file upic-auto-upload gate
├── tests/                     vitest unit tests (node env, no Obsidian runtime)
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── CHANGELOG.md
├── LICENSE                    MIT
└── README.md
```

## Roadmap

- [x] Paste / drag / context-menu upload
- [x] "Upload all local images" command
- [x] "Download all network images" command
- [x] Frontmatter `upic-auto-upload: false` override
- [x] Sandbox-path staging with content-hash dedup
- [x] Settings panel with all per-event toggles
- [x] 46 vitest unit tests
- [ ] Submit to Obsidian Community Plugins store
- [ ] Per-upload host selection (requires uPic CLI patch — see related upic-mcp roadmap)
- [ ] Upload progress bar for large files
- [ ] Retry with exponential backoff on transient failures
- [ ] Integration tests driven by a real Obsidian instance

## Related Projects

- **[`upic-mcp`](https://github.com/neosun100/upic-mcp)** — the same uPic integration, but exposed as a Model Context Protocol server so AI agents (Claude, Kiro, Cursor) can upload images via tool calls. Shares the sandbox-path staging design 1:1 with this plugin.
- **[uPic](https://github.com/gee1k/uPic)** — the excellent macOS image uploader both projects wrap. MIT by [Svend Jin](https://github.com/gee1k).
- **[`obsidian-image-auto-upload-plugin`](https://github.com/renmu123/obsidian-image-auto-upload-plugin)** — the PicGo/PicList-based inspiration for this plugin's feature set.

## Contributing

Issues and PRs welcome. Please:

1. Open an issue first for non-trivial changes so we can align on scope.
2. Keep the "no modification to uPic's source" invariant — this plugin wraps uPic, it never patches it.
3. Run `npm run typecheck && npm test` before submitting. Add a test for anything new.
4. Follow existing code style (Prettier-like; I'll add a formatter if this grows).

## License

[MIT](./LICENSE) © 2026 [Neo 孫](https://github.com/neosun100)

uPic itself is MIT-licensed by [Svend Jin](https://github.com/gee1k). This plugin is an independent wrapper and not affiliated with the upstream uPic project.
