/**
 * Drop handler: when the user drags an image file from Finder (or the desktop)
 * into the editor, upload it instead of — or before — letting Obsidian save
 * the local attachment. Works for file-drops; data-URL drops (from browsers)
 * fall back to their tmp file.
 */
import { Editor, MarkdownView, Notice } from "obsidian";

import type UpicPlugin from "../../main";
import { uploadFile, UpicUploadError } from "../upic";
import { buildMarkdownImage, hasImageExtension } from "../utils/markdown";
import { shouldAutoUpload } from "../utils/frontmatter";

export function registerDropHandler(plugin: UpicPlugin): void {
  plugin.registerEvent(
    plugin.app.workspace.on(
      "editor-drop",
      async (evt: DragEvent, editor: Editor, view: MarkdownView) => {
        if (!plugin.settings.autoUploadOnDrop) return;

        const file = view.file;
        if (
          file &&
          !shouldAutoUpload(plugin.app.metadataCache.getFileCache(file)?.frontmatter)
        ) {
          return;
        }

        const files = evt.dataTransfer?.files;
        if (!files || files.length === 0) return;

        // Collect image files (keep non-image files to be handled by Obsidian's default).
        const imagePaths: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i] as File & { path?: string };
          // Electron exposes the real filesystem path on dropped File objects.
          if (f.path && hasImageExtension(f.name)) {
            imagePaths.push(f.path);
          }
        }

        if (imagePaths.length === 0) return;

        evt.preventDefault();

        const markdowns: string[] = [];
        for (const p of imagePaths) {
          const notice = new Notice(`Uploading ${p.split("/").pop()}...`, 0);
          try {
            const result = await uploadFile(p, {
              upicBinary: plugin.settings.upicBinary,
              timeoutMs: plugin.settings.uploadTimeoutMs,
            });
            markdowns.push(buildMarkdownImage(result.url, ""));
          } catch (e) {
            const msg = e instanceof UpicUploadError ? e.message : String(e);
            new Notice(`Upload failed for ${p}: ${msg}`, 8000);
          } finally {
            notice.hide();
          }
        }

        if (markdowns.length > 0) {
          editor.replaceSelection(markdowns.join("\n"));
          if (plugin.settings.showSuccessNotifications) {
            new Notice(`Uploaded ${markdowns.length} image(s) via uPic.`);
          }
        }
      },
    ),
  );
}
