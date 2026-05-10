/**
 * Paste handler: if the clipboard contains an image, intercept the paste,
 * upload via uPic, then insert the returned Markdown image link at the
 * cursor. Clipboard images arrive as Blobs from the DataTransfer API.
 */
import { Editor, MarkdownView, Notice, TFile } from "obsidian";
import { writeFileSync, unlinkSync, existsSync } from "fs";
import { tmpdir } from "os";
import { resolve } from "path";

import type UpicPlugin from "../../main";
import { uploadFile, UpicUploadError } from "../upic";
import { buildMarkdownImage } from "../utils/markdown";
import { shouldAutoUpload } from "../utils/frontmatter";

function extFromMime(mime: string): string {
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

export function registerPasteHandler(plugin: UpicPlugin): void {
  plugin.registerEvent(
    plugin.app.workspace.on(
      "editor-paste",
      async (evt: ClipboardEvent, editor: Editor, view: MarkdownView) => {
        if (!plugin.settings.autoUploadOnPaste) return;

        const file = view.file;
        if (file && !shouldAutoUpload(plugin.app.metadataCache.getFileCache(file)?.frontmatter)) {
          return;
        }

        const items = evt.clipboardData?.items;
        if (!items || items.length === 0) return;

        // Look for the first image item in the clipboard.
        let imageItem: DataTransferItem | null = null;
        for (let i = 0; i < items.length; i++) {
          if (items[i].kind === "file" && items[i].type.startsWith("image/")) {
            imageItem = items[i];
            break;
          }
        }
        if (!imageItem) return;

        // We're going to handle this paste ourselves.
        evt.preventDefault();

        const blob = imageItem.getAsFile();
        if (!blob) return;

        const ext = extFromMime(imageItem.type);
        const tmpName = `upic-paste-${Date.now()}.${ext}`;
        const tmpPath = resolve(tmpdir(), tmpName);
        const arrayBuffer = await blob.arrayBuffer();
        writeFileSync(tmpPath, Buffer.from(arrayBuffer));

        const notice = new Notice(`Uploading pasted image via uPic...`, 0);
        try {
          const result = await uploadFile(tmpPath, {
            upicBinary: plugin.settings.upicBinary,
            timeoutMs: plugin.settings.uploadTimeoutMs,
          });
          editor.replaceSelection(buildMarkdownImage(result.url, ""));
          if (plugin.settings.showSuccessNotifications) {
            new Notice(`Uploaded → ${result.url}`);
          }
        } catch (e) {
          const msg = e instanceof UpicUploadError ? e.message : String(e);
          new Notice(`uPic upload failed: ${msg}`, 8000);
          // Fallback: keep the pasted image as a local attachment so the user
          // doesn't lose the data. Write to vault attachment folder.
          try {
            await fallbackSaveToVault(plugin, editor, view, tmpPath, ext);
          } catch {
            /* swallow; primary error already toast'd */
          }
        } finally {
          notice.hide();
          if (existsSync(tmpPath)) {
            try {
              unlinkSync(tmpPath);
            } catch {
              /* noop */
            }
          }
        }
      },
    ),
  );
}

/**
 * If upload fails, save the blob as a vault attachment so the user's content
 * isn't lost. Returns the Markdown reference inserted at the cursor.
 */
async function fallbackSaveToVault(
  plugin: UpicPlugin,
  editor: Editor,
  view: MarkdownView,
  srcPath: string,
  ext: string,
): Promise<void> {
  const sourceFile: TFile | null = view.file;
  if (!sourceFile) return;
  const data = require("fs").readFileSync(srcPath);
  const name = `Pasted image ${Date.now()}.${ext}`;
  // @ts-expect-error — getAvailablePathForAttachment exists at runtime even if
  //  it's not in the public typings.
  const dest = await plugin.app.vault.getAvailablePathForAttachment?.(name, sourceFile.path) ?? name;
  await plugin.app.vault.createBinary(dest, data);
  editor.replaceSelection(`![[${dest}]]`);
}
