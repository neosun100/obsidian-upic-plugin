/**
 * Command: "Download all network images in current note to local".
 *
 * Downloads every http(s) image referenced in the active note into the vault
 * and rewrites the source to use local wikilinks. The inverse of uploadAll.
 * Uses Obsidian's requestUrl to respect app proxy settings and avoid CORS
 * constraints.
 */
import { MarkdownView, Notice, TFile, requestUrl } from "obsidian";

import type UpicPlugin from "../../main";
import {
  findImages,
  isNetworkUrl,
  hasImageExtension,
} from "../utils/markdown";

function extensionFromUrl(url: string): string {
  const m = url.match(/\.([a-z0-9]+)(?:[?#].*)?$/i);
  return m ? m[1].toLowerCase() : "png";
}

function sanitizeBasename(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 80);
}

export async function downloadAllImages(plugin: UpicPlugin): Promise<void> {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!view || !view.file) {
    new Notice("No active Markdown note.");
    return;
  }
  const file = view.file;
  const editor = view.editor;
  const source = editor.getValue();
  const refs = findImages(source).filter(
    (r) => isNetworkUrl(r.target) && hasImageExtension(r.target),
  );

  if (refs.length === 0) {
    new Notice("No network images to download in this note.");
    return;
  }

  const progress = new Notice(
    `Downloading 0/${refs.length} network images...`,
    0,
  );
  let okCount = 0;
  let failCount = 0;
  let newSource = source;

  const sorted = [...refs].sort((a, b) => b.index - a.index);
  for (let i = 0; i < sorted.length; i++) {
    const ref = sorted[i];
    progress.setMessage(`Downloading ${i + 1}/${refs.length}...`);
    try {
      const resp = await requestUrl({ url: ref.target, method: "GET" });
      if (resp.status < 200 || resp.status >= 300) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const ext = extensionFromUrl(ref.target);
      const urlBasename = sanitizeBasename(
        ref.target.split("/").pop()?.replace(/[?#].*$/, "") ?? `image.${ext}`,
      );
      const leafName = urlBasename.includes(".")
        ? urlBasename
        : `${urlBasename}.${ext}`;

      // Cast to `any` because getAvailablePathForAttachment lives on the
      // Electron Vault adapter at runtime but isn't in the public typings.
      const vaultAny = plugin.app.vault as unknown as {
        getAvailablePathForAttachment?: (
          name: string,
          sourcePath: string,
        ) => Promise<string>;
      };
      const dest =
        (await vaultAny.getAvailablePathForAttachment?.(leafName, file.path)) ??
        leafName;

      await plugin.app.vault.createBinary(dest, resp.arrayBuffer);

      // Replace the ref with a wikilink to the downloaded file.
      const replacement = `![[${dest}]]`;
      newSource =
        newSource.slice(0, ref.index) +
        replacement +
        newSource.slice(ref.index + ref.raw.length);
      okCount++;
    } catch (e) {
      failCount++;
      console.warn(
        `[obsidian-upic-plugin] download failed for ${ref.target}: ${String(e)}`,
      );
    }
  }

  editor.setValue(newSource);
  progress.hide();
  new Notice(
    `Download complete: ${okCount} succeeded, ${failCount} failed (of ${refs.length}).`,
    6000,
  );
}
