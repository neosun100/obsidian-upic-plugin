/**
 * Extract the uploaded URL from uPic CLI stdout.
 *
 * uPic CLI prints a canonical-ish multi-line output:
 *
 *     共 1 个文件路径和链接
 *     Uploading ...
 *     Uploading 1/1
 *     Output URL:
 *     https://img.aws.xin/uPic/foo.png
 *
 * We locate the `Output URL:` marker (anchored to start-of-line) and return
 * the first non-empty stripped line after it. That line is usually a URL; if
 * the upload failed it will contain uPic's error text. Caller distinguishes
 * the two cases via `url.startsWith('http')`.
 */
export function extractUrl(stdout: string): string | null {
  const lines = stdout.split(/\r?\n/).map((l) => l.trimEnd());
  let foundMarker = false;
  for (const line of lines) {
    if (foundMarker) {
      const stripped = line.trim();
      if (!stripped) continue;
      return stripped;
    }
    if (line.startsWith("Output URL:")) {
      foundMarker = true;
    }
  }
  return null;
}

/**
 * Return true if the given string is an http(s) URL. Used to distinguish a
 * real upload URL from an inline error message coming back via `extractUrl`.
 */
export function isHttpUrl(s: string | null | undefined): s is string {
  return !!s && (s.startsWith("http://") || s.startsWith("https://"));
}
