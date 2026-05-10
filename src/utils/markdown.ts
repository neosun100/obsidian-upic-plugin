/**
 * Markdown image link parsing + rewriting.
 *
 * We care about two syntaxes Obsidian emits and that users write by hand:
 *   1. Standard Markdown:  ![alt](path/to/image.png)
 *   2. Obsidian wikilinks: ![[image.png]]  or  ![[image.png|alt]]
 *
 * Network images (http:// / https://) are left alone when uploading and
 * detected separately when *downloading*.
 */

export interface ImageRef {
  /** 0-based index in the source string where the full match starts. */
  index: number;
  /** The whole matched text (e.g. `![alt](path.png)` or `![[x.png]]`). */
  raw: string;
  /** The extracted path or URL. */
  target: string;
  /** Optional alt text / display text. */
  alt: string;
  /** Which syntax flavor. */
  kind: "markdown" | "wikilink";
}

// Group 1 = alt, group 2 = target (URL-encoded paths allowed, no whitespace-newlines).
// We deliberately disallow newlines inside the parens so we don't accidentally
// eat multiple lines.
const MD_IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

// Group 1 = target, group 2 = alt (optional, after pipe).
const WIKILINK_IMAGE_RE = /!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g;

const IMAGE_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "webp",
  "svg",
  "tiff",
  "avif",
]);

export function hasImageExtension(path: string): boolean {
  const m = path.match(/\.([a-z0-9]+)(?:[?#].*)?$/i);
  return !!m && IMAGE_EXTS.has(m[1].toLowerCase());
}

export function isNetworkUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

/**
 * Find every image reference in Markdown text.
 * Returns them in source order so callers can do a single pass rewrite.
 */
export function findImages(text: string): ImageRef[] {
  const refs: ImageRef[] = [];

  for (const m of text.matchAll(MD_IMAGE_RE)) {
    const [raw, alt, target] = m;
    if (!target) continue;
    refs.push({
      index: m.index!,
      raw,
      alt,
      target,
      kind: "markdown",
    });
  }

  for (const m of text.matchAll(WIKILINK_IMAGE_RE)) {
    const [raw, target, alt] = m;
    if (!target) continue;
    // Wikilinks target files in the vault by name/path, without an extension
    // check. Only accept if the target is a known image extension; text
    // wikilinks like ![[Note Title]] aren't images.
    if (!hasImageExtension(target)) continue;
    refs.push({
      index: m.index!,
      raw,
      alt: alt ?? "",
      target,
      kind: "wikilink",
    });
  }

  return refs.sort((a, b) => a.index - b.index);
}

/**
 * Rewrite all matching image references using the provided replacer function.
 * If the replacer returns `null` for a given ref, that ref is left untouched.
 * Returns the rewritten text.
 */
export function rewriteImages(
  text: string,
  replacer: (ref: ImageRef) => string | null,
): string {
  const refs = findImages(text);
  if (refs.length === 0) return text;

  // Walk refs in reverse so earlier indices stay valid while we splice.
  let out = text;
  for (let i = refs.length - 1; i >= 0; i--) {
    const ref = refs[i];
    const replacement = replacer(ref);
    if (replacement === null) continue;
    out = out.slice(0, ref.index) + replacement + out.slice(ref.index + ref.raw.length);
  }
  return out;
}

/**
 * Build the canonical Markdown image syntax for a given URL and alt text.
 * Always emits the standard `![alt](url)` form — callers that need wikilinks
 * should do that themselves, but for CDN URLs standard Markdown is the right
 * choice since it renders everywhere.
 */
export function buildMarkdownImage(url: string, alt = ""): string {
  return `![${alt}](${url})`;
}
