/**
 * Drop handler: uses the same placeholder strategy as paste, but since
 * `editor-drop` gives us all files in a single event, we can insert every
 * placeholder up front in source order, then process the uploads either
 * serially or in parallel — either way, completion order doesn't matter
 * because each upload's replacement is anchored to its own UUID.
 */
import { Editor, MarkdownView, Notice } from "obsidian";

import type UpicPlugin from "../../main";
import { uploadFile, UpicUploadError } from "../upic";
import { hasImageExtension } from "../utils/markdown";
import { shouldAutoUpload } from "../utils/frontmatter";
import {
  createPlaceholder,
  replacePlaceholder,
} from "../utils/placeholder";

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

        // Collect image paths. Electron attaches the real filesystem path
        // to dropped Files; non-image files fall through to Obsidian's
        // default handler.
        const imagePaths: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i] as File & { path?: string };
          if (f.path && hasImageExtension(f.name)) {
            imagePaths.push(f.path);
          }
        }

        if (imagePaths.length === 0) return;

        evt.preventDefault();

        // Phase 1 — insert one placeholder per image, joined with newlines
        // so each upload ends up on its own line in the note.
        const placeholders = imagePaths.map(() => createPlaceholder());
        editor.replaceSelection(placeholders.map((p) => p.markdown).join("\n"));

        // Phase 2 — upload each image. Serial here so the progress notice
        // makes sense ("Uploading 2/5..."). Concurrent would also be safe
        // thanks to the placeholder, but adds UI complexity for no real win.
        const progress = new Notice(
          `Uploading 0/${imagePaths.length} images via uPic...`,
          0,
        );
        let okCount = 0;
        let failCount = 0;

        for (let i = 0; i < imagePaths.length; i++) {
          const p = imagePaths[i];
          const ph = placeholders[i];
          progress.setMessage(`Uploading ${i + 1}/${imagePaths.length}...`);
          try {
            const result = await uploadFile(p, {
              upicBinary: plugin.settings.upicBinary,
              timeoutMs: plugin.settings.uploadTimeoutMs,
            });
            const current = editor.getValue();
            const { source: next, replaced } = replacePlaceholder(
              current,
              ph.id,
              result.url,
            );
            if (replaced) {
              editor.setValue(next);
            }
            okCount++;
          } catch (e) {
            failCount++;
            const msg = e instanceof UpicUploadError ? e.message : String(e);
            console.warn(`[obsidian-upic-plugin] drop upload failed for ${p}: ${msg}`);
            // Leave the placeholder in place so the user can see which
            // image didn't make it. A one-line summary toast fires below.
          }
        }

        progress.hide();
        if (okCount > 0 && plugin.settings.showSuccessNotifications) {
          new Notice(`Uploaded ${okCount} image(s) via uPic.`);
        }
        if (failCount > 0) {
          new Notice(
            `${failCount} image(s) failed to upload. Placeholders left in place — re-run the upload or delete them manually.`,
            8000,
          );
        }
      },
    ),
  );
}
