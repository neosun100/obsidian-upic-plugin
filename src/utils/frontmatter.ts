/**
 * Per-file override via YAML frontmatter.
 *
 * A user can put at the top of a note:
 *
 *     ---
 *     upic-auto-upload: false
 *     ---
 *
 * to opt that file out of auto-upload. We use Obsidian's metadata cache at
 * runtime, but this helper exists so the behavior is unit-testable without
 * spinning up an Obsidian app instance.
 */

export interface FrontmatterLike {
  [key: string]: unknown;
}

/**
 * Return true iff auto-upload should run for this file given its frontmatter.
 * Default is "true when explicitly true or missing"; an explicit `false`
 * opts out.
 */
export function shouldAutoUpload(
  frontmatter: FrontmatterLike | null | undefined,
): boolean {
  if (!frontmatter) return true;
  const v = frontmatter["upic-auto-upload"];
  if (v === false) return false;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "false" || s === "off" || s === "no" || s === "0") return false;
  }
  return true;
}
