/**
 * Editor context menu: add an "Upload image to uPic" entry when the user
 * right-clicks a Markdown image link (standard or wikilink). Replaces the
 * local link with the uploaded CDN URL.
 */
import {
  Editor,
  EditorPosition,
  MarkdownView,
  Menu,
  Notice,
  TFile,
} from "obsidian";
import { resolve } from "path";

import type UpicPlugin from "../../main";
import { uploadFile, UpicUploadError } from "../upic";
import {
  buildMarkdownImage,
  findImages,
  isNetworkUrl,
  ImageRef,
} from "../utils/markdown";

/** Find the image ref at the given editor line+ch, if any. */
function findRefAtCursor(line: string, ch: number): ImageRef | null {
  const refs = findImages(line);
  for (const r of refs) {
    if (ch >= r.index && ch <= r.index + r.raw.length) return r;
  }
  return null;
}

async function resolveVaultImagePath(
  plugin: UpicPlugin,
  target: string,
  view: MarkdownView,
): Promise<string | null> {
  // Already an absolute filesystem path? Use as-is.
  if (target.startsWith("/")) return target;

  const sourcePath = view.file?.path ?? "";
  // Obsidian's resolver handles wikilink-style bare filenames.
  const tfile = plugin.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
  if (tfile instanceof TFile) {
    // @ts-expect-error — vault.adapter.getBasePath() is in the public Electron adapter.
    const basePath = plugin.app.vault.adapter.getBasePath?.();
    if (typeof basePath === "string") {
      return resolve(basePath, tfile.path);
    }
  }
  return null;
}

export function registerContextMenuHandler(plugin: UpicPlugin): void {
  plugin.registerEvent(
    plugin.app.workspace.on(
      "editor-menu",
      (menu: Menu, editor: Editor, view: MarkdownView) => {
        const cursor: EditorPosition = editor.getCursor();
        const line = editor.getLine(cursor.line);
        const ref = findRefAtCursor(line, cursor.ch);
        if (!ref) return;
        if (isNetworkUrl(ref.target)) return; // already a URL

        menu.addItem((item) =>
          item
            .setTitle("Upload image to uPic")
            .setIcon("upload")
            .onClick(async () => {
              const local = await resolveVaultImagePath(plugin, ref.target, view);
              if (!local) {
                new Notice(`Could not locate vault file: ${ref.target}`);
                return;
              }
              const notice = new Notice(`Uploading via uPic...`, 0);
              try {
                const result = await uploadFile(local, {
                  upicBinary: plugin.settings.upicBinary,
                  timeoutMs: plugin.settings.uploadTimeoutMs,
                });
                // Replace the matched ref in the source line.
                const from = { line: cursor.line, ch: ref.index };
                const to = { line: cursor.line, ch: ref.index + ref.raw.length };
                editor.replaceRange(
                  buildMarkdownImage(result.url, ref.alt),
                  from,
                  to,
                );
                if (plugin.settings.showSuccessNotifications) {
                  new Notice(`Uploaded → ${result.url}`);
                }
              } catch (e) {
                const msg = e instanceof UpicUploadError ? e.message : String(e);
                new Notice(`Upload failed: ${msg}`, 8000);
              } finally {
                notice.hide();
              }
            }),
        );
      },
    ),
  );
}
