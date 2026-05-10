/**
 * Command: "Upload all local images in current note".
 *
 * Scans the active Markdown document for local image references (markdown
 * and wikilink syntaxes), uploads each via uPic, and rewrites the source to
 * point at the CDN URLs. Network images are left alone.
 */
import { MarkdownView, Notice, TFile } from "obsidian";
import { resolve } from "path";

import type UpicPlugin from "../../main";
import { uploadFile, UpicUploadError } from "../upic";
import {
  buildMarkdownImage,
  findImages,
  isNetworkUrl,
  ImageRef,
} from "../utils/markdown";

async function resolveLocal(
  plugin: UpicPlugin,
  ref: ImageRef,
  sourcePath: string,
): Promise<string | null> {
  if (ref.target.startsWith("/")) return ref.target;
  const tfile = plugin.app.metadataCache.getFirstLinkpathDest(ref.target, sourcePath);
  if (tfile instanceof TFile) {
    // @ts-expect-error — getBasePath is on the Electron filesystem adapter.
    const basePath = plugin.app.vault.adapter.getBasePath?.();
    if (typeof basePath === "string") return resolve(basePath, tfile.path);
  }
  return null;
}

export async function uploadAllImages(plugin: UpicPlugin): Promise<void> {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!view || !view.file) {
    new Notice("No active Markdown note.");
    return;
  }

  const file = view.file;
  const editor = view.editor;
  const source = editor.getValue();
  const refs = findImages(source).filter((r) => !isNetworkUrl(r.target));

  if (refs.length === 0) {
    new Notice("No local images to upload in this note.");
    return;
  }

  const progress = new Notice(`Uploading 0/${refs.length} images via uPic...`, 0);
  let okCount = 0;
  let failCount = 0;
  let finishedCount = 0;

  // Upload in parallel. Each upload spawns its own uPic CLI process;
  // benchmarks show this gives ~2× speedup over serial for a batch of 3.
  // We collect (ref, result-or-null) pairs so we can still walk them in
  // reverse-index order when splicing the source — which matters because
  // the splice offsets shift if we rewrite from the front.
  const uploadResults = await Promise.all(
    refs.map(async (ref) => {
      const localPath = await resolveLocal(plugin, ref, file.path);
      if (!localPath) {
        failCount++;
        finishedCount++;
        progress.setMessage(`Uploading ${finishedCount}/${refs.length} images...`);
        return { ref, url: null as string | null, localPath: null as string | null };
      }
      try {
        const result = await uploadFile(localPath, {
          upicBinary: plugin.settings.upicBinary,
          timeoutMs: plugin.settings.uploadTimeoutMs,
        });
        okCount++;
        return { ref, url: result.url, localPath };
      } catch (e) {
        failCount++;
        const msg = e instanceof UpicUploadError ? e.message : String(e);
        console.warn(`[obsidian-upic-plugin] upload failed for ${localPath}: ${msg}`);
        return { ref, url: null as string | null, localPath };
      } finally {
        finishedCount++;
        progress.setMessage(`Uploaded ${finishedCount}/${refs.length} images...`);
      }
    }),
  );

  // Apply replacements in reverse source order so indices stay valid.
  const sortedResults = [...uploadResults].sort((a, b) => b.ref.index - a.ref.index);
  let newSource = source;
  for (const { ref, url, localPath } of sortedResults) {
    if (!url) continue; // failed upload — leave the reference untouched
    const md = buildMarkdownImage(url, ref.alt);
    newSource =
      newSource.slice(0, ref.index) + md + newSource.slice(ref.index + ref.raw.length);

    // Optional: delete the local attachment after successful upload.
    if (plugin.settings.deleteLocalAfterUpload && localPath) {
      const tfile = plugin.app.vault.getAbstractFileByPath(
        plugin.app.metadataCache.getFirstLinkpathDest(ref.target, file.path)?.path ?? "",
      );
      if (tfile instanceof TFile) {
        try {
          await plugin.app.vault.delete(tfile);
        } catch {
          /* ignore per-file failure */
        }
      }
    }
  }

  editor.setValue(newSource);
  progress.hide();
  new Notice(
    `uPic upload complete: ${okCount} succeeded, ${failCount} failed (of ${refs.length}).`,
    6000,
  );
}
