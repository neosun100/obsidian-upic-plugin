/**
 * Placeholder strategy for concurrent uploads.
 *
 * Problem: when the user pastes / drops multiple images in quick succession,
 * each upload runs async in parallel. If we wait until upload completion to
 * insert the resulting URL at the cursor, the inserts race against each other
 * and against the user's typing — producing out-of-order output, runs of
 * concatenated URLs, and URLs that appear in unrelated parts of the note.
 *
 * Solution: immediately insert a unique placeholder at the cursor position
 * when the upload is kicked off, then do an in-place string replace on the
 * whole document once the URL arrives. The placeholder is shaped like a
 * Markdown image so the editor and rendering stay consistent, and its URL
 * uses a private `upic://pending-<uuid>` scheme so it can't be confused with
 * a real CDN URL (or accidentally fetched by a renderer).
 *
 *     Paste A → insert ![uploading...](upic://pending-{uuidA})   [cursor moves past it]
 *     Paste B → insert ![uploading...](upic://pending-{uuidB})   [cursor moves past it]
 *     Paste C → insert ![uploading...](upic://pending-{uuidC})
 *
 *     Upload A completes → document-wide replace pending-{uuidA} → real A URL
 *     Upload B completes → document-wide replace pending-{uuidB} → real B URL
 *     Upload C completes → document-wide replace pending-{uuidC} → real C URL
 *
 * Completion order no longer matters; each URL lands exactly where its
 * placeholder was inserted. The user can also keep typing while uploads
 * are in flight and the placeholders stay pinned where the user put them.
 */
import { randomUUID } from "crypto";

/** Private URL scheme used by our placeholder so it can't be confused with a real URL. */
export const PENDING_URL_SCHEME = "upic://pending-";

/** Alt text shown inside the placeholder; kept short so rendered preview is tidy. */
export const PENDING_ALT = "uploading…";

export interface Placeholder {
  /** Stable unique id used for the search-and-replace. */
  id: string;
  /** The full Markdown image string to insert into the editor. */
  markdown: string;
  /** Only the URL portion (matches what we'll later rewrite). */
  pendingUrl: string;
}

/** Create a new placeholder. Each call returns a fresh UUID. */
export function createPlaceholder(): Placeholder {
  const id = randomUUID();
  const pendingUrl = `${PENDING_URL_SCHEME}${id}`;
  const markdown = `![${PENDING_ALT}](${pendingUrl})`;
  return { id, pendingUrl, markdown };
}

/**
 * Replace a placeholder in the source text with a real Markdown image link.
 * If the caller provides `alt`, the placeholder's alt text is upgraded too
 * (otherwise the alt defaults to empty, which is what we use for uploads
 * that came without a caption).
 *
 * Idempotent: if the placeholder isn't present (e.g. the user deleted it
 * manually while the upload was in flight), the source is returned unchanged.
 * Returns the new source and a boolean indicating whether a replacement
 * happened, so callers can log "orphaned upload" without thrashing the
 * editor.
 */
export function replacePlaceholder(
  source: string,
  id: string,
  realUrl: string,
  alt = "",
): { source: string; replaced: boolean } {
  // Only match the exact placeholder we generated — alt text `uploading…`
  // followed by the specific pending URL. We match loosely on the alt
  // portion so the user is free to edit the alt text of an in-flight
  // placeholder (e.g. to add a caption) without breaking replacement.
  const pending = `${PENDING_URL_SCHEME}${id}`;
  // Escape for regex: only `.` and `-` matter inside a UUID.
  const escaped = pending.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`!\\[([^\\]]*)\\]\\(${escaped}\\)`, "g");
  let replaced = false;
  const newSource = source.replace(pattern, (_match, existingAlt: string) => {
    replaced = true;
    // Alt-text resolution priority:
    //   1. Caller-supplied alt (non-empty) — e.g. uploadAll preserves the
    //      alt from the original markdown image ref.
    //   2. Existing alt from the placeholder — IF the user has edited it.
    //      We detect "edited" by comparing against our default PENDING_ALT.
    //   3. Empty string — the default "uploading…" label is ephemeral and
    //      should not leak into the final document.
    let finalAlt: string;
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

/**
 * Find every pending placeholder in the source. Used during cleanup /
 * diagnostic: if an upload crashed midway and its placeholder got orphaned,
 * we can detect it on the next save and surface it to the user.
 */
export function findPlaceholders(source: string): Array<{ id: string; raw: string; index: number }> {
  const pattern = /!\[[^\]]*\]\(upic:\/\/pending-([0-9a-f\-]+)\)/g;
  const out: Array<{ id: string; raw: string; index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(source)) !== null) {
    out.push({ id: m[1], raw: m[0], index: m.index });
  }
  return out;
}

/**
 * Check whether a string looks like one of our pending URLs. Handy for
 * telling a real upload URL apart from an in-flight placeholder when
 * walking through existing image references in a document.
 */
export function isPendingUrl(url: string): boolean {
  return url.startsWith(PENDING_URL_SCHEME);
}
