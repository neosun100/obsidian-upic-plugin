/**
 * Paste handler: when the clipboard holds an image, immediately insert a
 * placeholder at the cursor, kick off the uPic upload asynchronously, and
 * do a document-wide string replace once the URL comes back.
 *
 * This pattern is the correct answer to the concurrency problem: if the user
 * pastes three images back-to-back, all three placeholders are laid down
 * synchronously in paste order, and the three uploads can finish in any
 * order without racing against each other or against the user's cursor.
 * See `utils/placeholder.ts` for the deeper rationale.
 */
import { Editor, MarkdownView, Notice, TFile } from "obsidian";
import { writeFileSync, unlinkSync, existsSync } from "fs";
import { tmpdir } from "os";
import { resolve } from "path";

import type UpicPlugin from "../../main";
import { uploadFile, UpicUploadError } from "../upic";
import { shouldAutoUpload } from "../utils/frontmatter";
import {
  createPlaceholder,
  replacePlaceholder,
} from "../utils/placeholder";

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
        if (
          file &&
          !shouldAutoUpload(plugin.app.metadataCache.getFileCache(file)?.frontmatter)
        ) {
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

        // Step 1 — drop the placeholder at the current cursor IMMEDIATELY.
        // This is synchronous and happens before any await, so multiple
        // rapid pastes each get their own distinct placeholder in the
        // correct order.
        const placeholder = createPlaceholder();
        editor.replaceSelection(placeholder.markdown);

        // Step 2 — write the clipboard bytes to a temp file outside the
        // hot path. Using uuid-based filename avoids collisions when two
        // pastes happen in the same millisecond.
        const ext = extFromMime(imageItem.type);
        const tmpName = `upic-paste-${placeholder.id}.${ext}`;
        const tmpPath = resolve(tmpdir(), tmpName);
        const arrayBuffer = await blob.arrayBuffer();
        writeFileSync(tmpPath, Buffer.from(arrayBuffer));

        // Step 3 — upload asynchronously. The placeholder is already in
        // the document; any race with subsequent pastes is now harmless.
        try {
          const result = await uploadFile(tmpPath, {
            upicBinary: plugin.settings.upicBinary,
            timeoutMs: plugin.settings.uploadTimeoutMs,
          });

          // Step 4 — document-wide search & replace. This is anchored on
          // our unique UUID so it doesn't touch anyone else's content.
          const current = editor.getValue();
          const { source: next, replaced } = replacePlaceholder(
            current,
            placeholder.id,
            result.url,
          );
          if (replaced) {
            editor.setValue(next);
          } else {
            // Placeholder was deleted while upload was in flight — just
            // surface the URL in a toast so the user can copy it.
            new Notice(`Uploaded (placeholder was removed): ${result.url}`, 8000);
          }
          if (plugin.settings.showSuccessNotifications) {
            new Notice(`Uploaded → ${result.url}`);
          }
        } catch (e) {
          const msg = e instanceof UpicUploadError ? e.message : String(e);
          new Notice(`uPic upload failed: ${msg}`, 8000);
          // Fallback: replace placeholder with a local vault attachment so
          // the user's bytes aren't lost.
          try {
            await fallbackReplacePlaceholder(
              plugin,
              editor,
              view,
              tmpPath,
              ext,
              placeholder.id,
            );
          } catch {
            // Leaving the placeholder in place is acceptable — user sees
            // it clearly and the toast already told them why.
          }
        } finally {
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
 * If the upload failed, we still don't want the user to lose their pasted
 * image. Save the bytes as a vault attachment and rewrite the placeholder
 * in place to reference the local file.
 */
async function fallbackReplacePlaceholder(
  plugin: UpicPlugin,
  editor: Editor,
  view: MarkdownView,
  srcPath: string,
  ext: string,
  placeholderId: string,
): Promise<void> {
  const sourceFile: TFile | null = view.file;
  if (!sourceFile) return;
  const data = require("fs").readFileSync(srcPath);
  const name = `Pasted image ${Date.now()}.${ext}`;
  // getAvailablePathForAttachment exists at runtime but isn't in the
  // public typings — cast to the subset we need.
  const vaultAny = plugin.app.vault as unknown as {
    getAvailablePathForAttachment?: (
      name: string,
      sourcePath: string,
    ) => Promise<string>;
  };
  const dest =
    (await vaultAny.getAvailablePathForAttachment?.(name, sourceFile.path)) ??
    name;
  await plugin.app.vault.createBinary(dest, data);

  // Replace the placeholder with the wikilink-style local reference.
  const current = editor.getValue();
  const { source: next } = replacePlaceholder(
    current,
    placeholderId,
    dest,
    // Intentionally blank alt; this is a local fallback, not a user caption.
    "",
  );
  // The placeholder used standard Markdown syntax ![]() — since we're
  // now referencing a vault file by path, switch to wikilink for the
  // Obsidian-native experience. Replace the just-inserted markdown form.
  const wikilink = `![[${dest}]]`;
  const finalSource = next.replace(
    new RegExp(`!\\[\\]\\(${dest.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\)`),
    wikilink,
  );
  editor.setValue(finalSource);
}
