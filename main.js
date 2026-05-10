/*
THIS IS A GENERATED FILE. DO NOT EDIT DIRECTLY.
See https://github.com/neosun100/obsidian-upic-plugin
*/

var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// main.ts
var main_exports = {};
__export(main_exports, {
  default: () => UpicPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian7 = require("obsidian");

// src/settings.ts
var import_obsidian = require("obsidian");

// src/upic.ts
var import_child_process = require("child_process");
var import_crypto = require("crypto");
var import_fs = require("fs");
var import_os = require("os");
var import_path = require("path");

// src/utils/url-extract.ts
function extractUrl(stdout) {
  const lines = stdout.split(/\r?\n/).map((l) => l.trimEnd());
  let foundMarker = false;
  for (const line of lines) {
    if (foundMarker) {
      const stripped = line.trim();
      if (!stripped)
        continue;
      return stripped;
    }
    if (line.startsWith("Output URL:")) {
      foundMarker = true;
    }
  }
  return null;
}
function isHttpUrl(s) {
  return !!s && (s.startsWith("http://") || s.startsWith("https://"));
}

// src/upic.ts
var DEFAULT_UPIC_BINARY = "/Applications/uPic.app/Contents/MacOS/uPic";
var STAGING_DIR = (0, import_path.resolve)((0, import_os.homedir)(), ".upic-staging");
var UPLOAD_TIMEOUT_MS = 12e4;
var SANDBOX_OK_PREFIXES = Object.freeze([
  (0, import_os.homedir)(),
  "/Users/",
  "/Applications/",
  "/System/",
  "/opt/",
  "/Volumes/",
  "/cores/"
]);
var UpicUploadError = class extends Error {
  constructor(msg, stdout = "", stderr = "") {
    super(msg);
    this.stdout = stdout;
    this.stderr = stderr;
    this.name = "UpicUploadError";
  }
};
function needsStaging(path) {
  const resolved = (0, import_path.resolve)(path);
  return !SANDBOX_OK_PREFIXES.some(
    (p) => resolved === p || resolved.startsWith(p.endsWith(import_path.sep) ? p : p + import_path.sep)
  );
}
function stageFile(src) {
  if (!(0, import_fs.existsSync)(STAGING_DIR)) {
    (0, import_fs.mkdirSync)(STAGING_DIR, { recursive: true });
  }
  const hasher = (0, import_crypto.createHash)("sha1");
  hasher.update(require("fs").readFileSync(src));
  const short = hasher.digest("hex").slice(0, 8);
  const dest = (0, import_path.resolve)(STAGING_DIR, `${short}_${(0, import_path.basename)(src)}`);
  if (!(0, import_fs.existsSync)(dest)) {
    (0, import_fs.copyFileSync)(src, dest);
  }
  return dest;
}
function runUpic(paths, opts = {}) {
  const binary = opts.upicBinary || DEFAULT_UPIC_BINARY;
  const timeout = opts.timeoutMs ?? UPLOAD_TIMEOUT_MS;
  const args = ["-u", ...paths, "-o", "url"];
  return new Promise((resolveP, rejectP) => {
    const proc = (0, import_child_process.spawn)(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled)
        return;
      settled = true;
      try {
        proc.kill("SIGKILL");
      } catch {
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
      if (settled)
        return;
      settled = true;
      clearTimeout(timer);
      rejectP(new UpicUploadError(`uPic spawn failed: ${err.message}`, stdout, stderr));
    });
    proc.on("close", (code) => {
      if (settled)
        return;
      settled = true;
      clearTimeout(timer);
      resolveP({ stdout, stderr, code });
    });
  });
}
async function uploadFile(path, opts = {}) {
  if (!(0, import_fs.existsSync)(path)) {
    throw new UpicUploadError(`file not found: ${path}`);
  }
  const st = (0, import_fs.statSync)(path);
  if (!st.isFile()) {
    throw new UpicUploadError(`not a regular file: ${path}`);
  }
  const resolvedPath = (0, import_path.resolve)(path);
  let stagedFrom = null;
  let uploadPath = resolvedPath;
  const stagingResolved = (0, import_path.resolve)(STAGING_DIR);
  const alreadyInStaging = resolvedPath === stagingResolved || resolvedPath.startsWith(stagingResolved + import_path.sep);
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
      stderr
    );
  }
  return {
    url,
    source: resolvedPath,
    stagedFrom,
    sizeBytes: st.size,
    elapsedMs
  };
}

// src/settings.ts
var DEFAULT_SETTINGS = {
  upicBinary: DEFAULT_UPIC_BINARY,
  autoUploadOnPaste: true,
  autoUploadOnDrop: true,
  deleteLocalAfterUpload: false,
  showSuccessNotifications: true,
  uploadTimeoutMs: 12e4
};
var UpicSettingTab = class extends import_obsidian.PluginSettingTab {
  plugin;
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "uPic Uploader Settings" });
    containerEl.createEl("p", {
      text: "This plugin invokes the installed uPic.app to upload images. Configure uPic's default host, compression, and save-key template from the uPic menu bar \u2014 those settings are inherited automatically."
    });
    new import_obsidian.Setting(containerEl).setName("uPic binary path").setDesc(
      "Absolute path to the uPic CLI. Change only if you installed uPic in a non-standard location."
    ).addText(
      (t) => t.setPlaceholder(DEFAULT_UPIC_BINARY).setValue(this.plugin.settings.upicBinary).onChange(async (v) => {
        this.plugin.settings.upicBinary = v.trim() || DEFAULT_UPIC_BINARY;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Auto-upload on paste").setDesc(
      "When you paste an image (Cmd+V), upload it and replace the clipboard contents with a CDN Markdown image link."
    ).addToggle(
      (t) => t.setValue(this.plugin.settings.autoUploadOnPaste).onChange(async (v) => {
        this.plugin.settings.autoUploadOnPaste = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Auto-upload on drag").setDesc(
      "When you drag an image file from Finder into the editor, upload it instead of saving it to the vault as a local attachment."
    ).addToggle(
      (t) => t.setValue(this.plugin.settings.autoUploadOnDrop).onChange(async (v) => {
        this.plugin.settings.autoUploadOnDrop = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Delete local attachment after upload").setDesc(
      "After a local image is uploaded via the 'Upload all images' command, delete the attachment from your vault. Off by default \u2014 keeping the local copy is safer."
    ).addToggle(
      (t) => t.setValue(this.plugin.settings.deleteLocalAfterUpload).onChange(async (v) => {
        this.plugin.settings.deleteLocalAfterUpload = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Show success notifications").setDesc(
      "Show a toast every time an upload succeeds. Turn off if you find it noisy; failures still surface as errors."
    ).addToggle(
      (t) => t.setValue(this.plugin.settings.showSuccessNotifications).onChange(async (v) => {
        this.plugin.settings.showSuccessNotifications = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Upload timeout (seconds)").setDesc(
      "Abort an upload if uPic hasn't responded in this many seconds. Default 120. Large images on slow uploads may need more."
    ).addText(
      (t) => t.setPlaceholder("120").setValue(String(this.plugin.settings.uploadTimeoutMs / 1e3)).onChange(async (v) => {
        const n = parseInt(v, 10);
        if (!Number.isFinite(n) || n < 5)
          return;
        this.plugin.settings.uploadTimeoutMs = n * 1e3;
        await this.plugin.saveSettings();
      })
    );
    containerEl.createEl("h3", { text: "Per-file override" });
    const p = containerEl.createEl("p");
    p.innerHTML = "Put <code>upic-auto-upload: false</code> in a note's YAML frontmatter to disable automatic upload for that note. Manual commands still work.";
  }
};

// src/handlers/paste.ts
var import_obsidian2 = require("obsidian");
var import_fs2 = require("fs");
var import_os2 = require("os");
var import_path2 = require("path");

// src/utils/frontmatter.ts
function shouldAutoUpload(frontmatter) {
  if (!frontmatter)
    return true;
  const v = frontmatter["upic-auto-upload"];
  if (v === false)
    return false;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "false" || s === "off" || s === "no" || s === "0")
      return false;
  }
  return true;
}

// src/utils/placeholder.ts
var import_crypto2 = require("crypto");
var PENDING_URL_SCHEME = "upic://pending-";
var PENDING_ALT = "uploading\u2026";
function createPlaceholder() {
  const id = (0, import_crypto2.randomUUID)();
  const pendingUrl = `${PENDING_URL_SCHEME}${id}`;
  const markdown = `![${PENDING_ALT}](${pendingUrl})`;
  return { id, pendingUrl, markdown };
}
function replacePlaceholder(source, id, realUrl, alt = "") {
  const pending = `${PENDING_URL_SCHEME}${id}`;
  const escaped = pending.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`!\\[([^\\]]*)\\]\\(${escaped}\\)`, "g");
  let replaced = false;
  const newSource = source.replace(pattern, (_match, existingAlt) => {
    replaced = true;
    let finalAlt;
    if (alt) {
      finalAlt = alt;
    } else if (existingAlt !== PENDING_ALT) {
      finalAlt = existingAlt;
    } else {
      finalAlt = "";
    }
    return `![${finalAlt}](${realUrl})`;
  });
  return { source: newSource, replaced };
}

// src/handlers/paste.ts
function extFromMime(mime) {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "image/svg+xml":
      return "svg";
    case "image/bmp":
      return "bmp";
    case "image/tiff":
      return "tiff";
    case "image/avif":
      return "avif";
    default:
      return "png";
  }
}
function registerPasteHandler(plugin) {
  plugin.registerEvent(
    plugin.app.workspace.on(
      "editor-paste",
      async (evt, editor, view) => {
        if (!plugin.settings.autoUploadOnPaste)
          return;
        const file = view.file;
        if (file && !shouldAutoUpload(plugin.app.metadataCache.getFileCache(file)?.frontmatter)) {
          return;
        }
        const items = evt.clipboardData?.items;
        if (!items || items.length === 0)
          return;
        let imageItem = null;
        for (let i = 0; i < items.length; i++) {
          if (items[i].kind === "file" && items[i].type.startsWith("image/")) {
            imageItem = items[i];
            break;
          }
        }
        if (!imageItem)
          return;
        evt.preventDefault();
        const blob = imageItem.getAsFile();
        if (!blob)
          return;
        const placeholder = createPlaceholder();
        editor.replaceSelection(placeholder.markdown);
        const ext = extFromMime(imageItem.type);
        const tmpName = `upic-paste-${placeholder.id}.${ext}`;
        const tmpPath = (0, import_path2.resolve)((0, import_os2.tmpdir)(), tmpName);
        const arrayBuffer = await blob.arrayBuffer();
        (0, import_fs2.writeFileSync)(tmpPath, Buffer.from(arrayBuffer));
        try {
          const result = await uploadFile(tmpPath, {
            upicBinary: plugin.settings.upicBinary,
            timeoutMs: plugin.settings.uploadTimeoutMs
          });
          const current = editor.getValue();
          const { source: next, replaced } = replacePlaceholder(
            current,
            placeholder.id,
            result.url
          );
          if (replaced) {
            editor.setValue(next);
          } else {
            new import_obsidian2.Notice(`Uploaded (placeholder was removed): ${result.url}`, 8e3);
          }
          if (plugin.settings.showSuccessNotifications) {
            new import_obsidian2.Notice(`Uploaded \u2192 ${result.url}`);
          }
        } catch (e) {
          const msg = e instanceof UpicUploadError ? e.message : String(e);
          new import_obsidian2.Notice(`uPic upload failed: ${msg}`, 8e3);
          try {
            await fallbackReplacePlaceholder(
              plugin,
              editor,
              view,
              tmpPath,
              ext,
              placeholder.id
            );
          } catch {
          }
        } finally {
          if ((0, import_fs2.existsSync)(tmpPath)) {
            try {
              (0, import_fs2.unlinkSync)(tmpPath);
            } catch {
            }
          }
        }
      }
    )
  );
}
async function fallbackReplacePlaceholder(plugin, editor, view, srcPath, ext, placeholderId) {
  const sourceFile = view.file;
  if (!sourceFile)
    return;
  const data = require("fs").readFileSync(srcPath);
  const name = `Pasted image ${Date.now()}.${ext}`;
  const vaultAny = plugin.app.vault;
  const dest = await vaultAny.getAvailablePathForAttachment?.(name, sourceFile.path) ?? name;
  await plugin.app.vault.createBinary(dest, data);
  const current = editor.getValue();
  const { source: next } = replacePlaceholder(
    current,
    placeholderId,
    dest,
    // Intentionally blank alt; this is a local fallback, not a user caption.
    ""
  );
  const wikilink = `![[${dest}]]`;
  const finalSource = next.replace(
    new RegExp(`!\\[\\]\\(${dest.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\)`),
    wikilink
  );
  editor.setValue(finalSource);
}

// src/handlers/drop.ts
var import_obsidian3 = require("obsidian");

// src/utils/markdown.ts
var MD_IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
var WIKILINK_IMAGE_RE = /!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g;
var IMAGE_EXTS = /* @__PURE__ */ new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "webp",
  "svg",
  "tiff",
  "avif"
]);
function hasImageExtension(path) {
  const m = path.match(/\.([a-z0-9]+)(?:[?#].*)?$/i);
  return !!m && IMAGE_EXTS.has(m[1].toLowerCase());
}
function isNetworkUrl(s) {
  return /^https?:\/\//i.test(s);
}
function findImages(text) {
  const refs = [];
  for (const m of text.matchAll(MD_IMAGE_RE)) {
    const [raw, alt, target] = m;
    if (!target)
      continue;
    refs.push({
      index: m.index,
      raw,
      alt,
      target,
      kind: "markdown"
    });
  }
  for (const m of text.matchAll(WIKILINK_IMAGE_RE)) {
    const [raw, target, alt] = m;
    if (!target)
      continue;
    if (!hasImageExtension(target))
      continue;
    refs.push({
      index: m.index,
      raw,
      alt: alt ?? "",
      target,
      kind: "wikilink"
    });
  }
  return refs.sort((a, b) => a.index - b.index);
}
function buildMarkdownImage(url, alt = "") {
  return `![${alt}](${url})`;
}

// src/handlers/drop.ts
function registerDropHandler(plugin) {
  plugin.registerEvent(
    plugin.app.workspace.on(
      "editor-drop",
      async (evt, editor, view) => {
        if (!plugin.settings.autoUploadOnDrop)
          return;
        const file = view.file;
        if (file && !shouldAutoUpload(plugin.app.metadataCache.getFileCache(file)?.frontmatter)) {
          return;
        }
        const files = evt.dataTransfer?.files;
        if (!files || files.length === 0)
          return;
        const imagePaths = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          if (f.path && hasImageExtension(f.name)) {
            imagePaths.push(f.path);
          }
        }
        if (imagePaths.length === 0)
          return;
        evt.preventDefault();
        const placeholders = imagePaths.map(() => createPlaceholder());
        editor.replaceSelection(placeholders.map((p) => p.markdown).join("\n"));
        const progress = new import_obsidian3.Notice(
          `Uploading ${imagePaths.length} image(s) via uPic...`,
          0
        );
        let okCount = 0;
        let failCount = 0;
        let finishedCount = 0;
        await Promise.all(
          imagePaths.map(async (p, i) => {
            const ph = placeholders[i];
            try {
              const result = await uploadFile(p, {
                upicBinary: plugin.settings.upicBinary,
                timeoutMs: plugin.settings.uploadTimeoutMs
              });
              const current = editor.getValue();
              const { source: next, replaced } = replacePlaceholder(
                current,
                ph.id,
                result.url
              );
              if (replaced) {
                editor.setValue(next);
              }
              okCount++;
            } catch (e) {
              failCount++;
              const msg = e instanceof UpicUploadError ? e.message : String(e);
              console.warn(
                `[obsidian-upic-plugin] drop upload failed for ${p}: ${msg}`
              );
            } finally {
              finishedCount++;
              progress.setMessage(
                `Uploaded ${finishedCount}/${imagePaths.length} images via uPic...`
              );
            }
          })
        );
        progress.hide();
        if (okCount > 0 && plugin.settings.showSuccessNotifications) {
          new import_obsidian3.Notice(`Uploaded ${okCount} image(s) via uPic.`);
        }
        if (failCount > 0) {
          new import_obsidian3.Notice(
            `${failCount} image(s) failed to upload. Placeholders left in place \u2014 re-run the upload or delete them manually.`,
            8e3
          );
        }
      }
    )
  );
}

// src/handlers/contextMenu.ts
var import_obsidian4 = require("obsidian");
var import_path3 = require("path");
function findRefAtCursor(line, ch) {
  const refs = findImages(line);
  for (const r of refs) {
    if (ch >= r.index && ch <= r.index + r.raw.length)
      return r;
  }
  return null;
}
async function resolveVaultImagePath(plugin, target, view) {
  if (target.startsWith("/"))
    return target;
  const sourcePath = view.file?.path ?? "";
  const tfile = plugin.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
  if (tfile instanceof import_obsidian4.TFile) {
    const basePath = plugin.app.vault.adapter.getBasePath?.();
    if (typeof basePath === "string") {
      return (0, import_path3.resolve)(basePath, tfile.path);
    }
  }
  return null;
}
function registerContextMenuHandler(plugin) {
  plugin.registerEvent(
    plugin.app.workspace.on(
      "editor-menu",
      (menu, editor, view) => {
        const cursor = editor.getCursor();
        const line = editor.getLine(cursor.line);
        const ref = findRefAtCursor(line, cursor.ch);
        if (!ref)
          return;
        if (isNetworkUrl(ref.target))
          return;
        menu.addItem(
          (item) => item.setTitle("Upload image to uPic").setIcon("upload").onClick(async () => {
            const local = await resolveVaultImagePath(plugin, ref.target, view);
            if (!local) {
              new import_obsidian4.Notice(`Could not locate vault file: ${ref.target}`);
              return;
            }
            const notice = new import_obsidian4.Notice(`Uploading via uPic...`, 0);
            try {
              const result = await uploadFile(local, {
                upicBinary: plugin.settings.upicBinary,
                timeoutMs: plugin.settings.uploadTimeoutMs
              });
              const from = { line: cursor.line, ch: ref.index };
              const to = { line: cursor.line, ch: ref.index + ref.raw.length };
              editor.replaceRange(
                buildMarkdownImage(result.url, ref.alt),
                from,
                to
              );
              if (plugin.settings.showSuccessNotifications) {
                new import_obsidian4.Notice(`Uploaded \u2192 ${result.url}`);
              }
            } catch (e) {
              const msg = e instanceof UpicUploadError ? e.message : String(e);
              new import_obsidian4.Notice(`Upload failed: ${msg}`, 8e3);
            } finally {
              notice.hide();
            }
          })
        );
      }
    )
  );
}

// src/commands/uploadAll.ts
var import_obsidian5 = require("obsidian");
var import_path4 = require("path");
async function resolveLocal(plugin, ref, sourcePath) {
  if (ref.target.startsWith("/"))
    return ref.target;
  const tfile = plugin.app.metadataCache.getFirstLinkpathDest(ref.target, sourcePath);
  if (tfile instanceof import_obsidian5.TFile) {
    const basePath = plugin.app.vault.adapter.getBasePath?.();
    if (typeof basePath === "string")
      return (0, import_path4.resolve)(basePath, tfile.path);
  }
  return null;
}
async function uploadAllImages(plugin) {
  const view = plugin.app.workspace.getActiveViewOfType(import_obsidian5.MarkdownView);
  if (!view || !view.file) {
    new import_obsidian5.Notice("No active Markdown note.");
    return;
  }
  const file = view.file;
  const editor = view.editor;
  const source = editor.getValue();
  const refs = findImages(source).filter((r) => !isNetworkUrl(r.target));
  if (refs.length === 0) {
    new import_obsidian5.Notice("No local images to upload in this note.");
    return;
  }
  const progress = new import_obsidian5.Notice(`Uploading 0/${refs.length} images via uPic...`, 0);
  let okCount = 0;
  let failCount = 0;
  let finishedCount = 0;
  const uploadResults = await Promise.all(
    refs.map(async (ref) => {
      const localPath = await resolveLocal(plugin, ref, file.path);
      if (!localPath) {
        failCount++;
        finishedCount++;
        progress.setMessage(`Uploading ${finishedCount}/${refs.length} images...`);
        return { ref, url: null, localPath: null };
      }
      try {
        const result = await uploadFile(localPath, {
          upicBinary: plugin.settings.upicBinary,
          timeoutMs: plugin.settings.uploadTimeoutMs
        });
        okCount++;
        return { ref, url: result.url, localPath };
      } catch (e) {
        failCount++;
        const msg = e instanceof UpicUploadError ? e.message : String(e);
        console.warn(`[obsidian-upic-plugin] upload failed for ${localPath}: ${msg}`);
        return { ref, url: null, localPath };
      } finally {
        finishedCount++;
        progress.setMessage(`Uploaded ${finishedCount}/${refs.length} images...`);
      }
    })
  );
  const sortedResults = [...uploadResults].sort((a, b) => b.ref.index - a.ref.index);
  let newSource = source;
  for (const { ref, url, localPath } of sortedResults) {
    if (!url)
      continue;
    const md = buildMarkdownImage(url, ref.alt);
    newSource = newSource.slice(0, ref.index) + md + newSource.slice(ref.index + ref.raw.length);
    if (plugin.settings.deleteLocalAfterUpload && localPath) {
      const tfile = plugin.app.vault.getAbstractFileByPath(
        plugin.app.metadataCache.getFirstLinkpathDest(ref.target, file.path)?.path ?? ""
      );
      if (tfile instanceof import_obsidian5.TFile) {
        try {
          await plugin.app.vault.delete(tfile);
        } catch {
        }
      }
    }
  }
  editor.setValue(newSource);
  progress.hide();
  new import_obsidian5.Notice(
    `uPic upload complete: ${okCount} succeeded, ${failCount} failed (of ${refs.length}).`,
    6e3
  );
}

// src/commands/downloadAll.ts
var import_obsidian6 = require("obsidian");
function extensionFromUrl(url) {
  const m = url.match(/\.([a-z0-9]+)(?:[?#].*)?$/i);
  return m ? m[1].toLowerCase() : "png";
}
function sanitizeBasename(s) {
  return s.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 80);
}
async function downloadAllImages(plugin) {
  const view = plugin.app.workspace.getActiveViewOfType(import_obsidian6.MarkdownView);
  if (!view || !view.file) {
    new import_obsidian6.Notice("No active Markdown note.");
    return;
  }
  const file = view.file;
  const editor = view.editor;
  const source = editor.getValue();
  const refs = findImages(source).filter(
    (r) => isNetworkUrl(r.target) && hasImageExtension(r.target)
  );
  if (refs.length === 0) {
    new import_obsidian6.Notice("No network images to download in this note.");
    return;
  }
  const progress = new import_obsidian6.Notice(
    `Downloading 0/${refs.length} network images...`,
    0
  );
  let okCount = 0;
  let failCount = 0;
  let newSource = source;
  const sorted = [...refs].sort((a, b) => b.index - a.index);
  for (let i = 0; i < sorted.length; i++) {
    const ref = sorted[i];
    progress.setMessage(`Downloading ${i + 1}/${refs.length}...`);
    try {
      const resp = await (0, import_obsidian6.requestUrl)({ url: ref.target, method: "GET" });
      if (resp.status < 200 || resp.status >= 300) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const ext = extensionFromUrl(ref.target);
      const urlBasename = sanitizeBasename(
        ref.target.split("/").pop()?.replace(/[?#].*$/, "") ?? `image.${ext}`
      );
      const leafName = urlBasename.includes(".") ? urlBasename : `${urlBasename}.${ext}`;
      const vaultAny = plugin.app.vault;
      const dest = await vaultAny.getAvailablePathForAttachment?.(leafName, file.path) ?? leafName;
      await plugin.app.vault.createBinary(dest, resp.arrayBuffer);
      const replacement = `![[${dest}]]`;
      newSource = newSource.slice(0, ref.index) + replacement + newSource.slice(ref.index + ref.raw.length);
      okCount++;
    } catch (e) {
      failCount++;
      console.warn(
        `[obsidian-upic-plugin] download failed for ${ref.target}: ${String(e)}`
      );
    }
  }
  editor.setValue(newSource);
  progress.hide();
  new import_obsidian6.Notice(
    `Download complete: ${okCount} succeeded, ${failCount} failed (of ${refs.length}).`,
    6e3
  );
}

// main.ts
var UpicPlugin = class extends import_obsidian7.Plugin {
  settings;
  async onload() {
    await this.loadSettings();
    registerPasteHandler(this);
    registerDropHandler(this);
    registerContextMenuHandler(this);
    this.addCommand({
      id: "upload-all-images",
      name: "Upload all local images in current note",
      callback: () => uploadAllImages(this)
    });
    this.addCommand({
      id: "download-all-images",
      name: "Download all network images in current note to local",
      callback: () => downloadAllImages(this)
    });
    this.addSettingTab(new UpicSettingTab(this.app, this));
  }
  async loadSettings() {
    this.settings = Object.assign(
      {},
      DEFAULT_SETTINGS,
      await this.loadData()
    );
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
};
