import { describe, it, expect } from "vitest";

import {
  findImages,
  rewriteImages,
  buildMarkdownImage,
  hasImageExtension,
  isNetworkUrl,
} from "../src/utils/markdown";
import { shouldAutoUpload } from "../src/utils/frontmatter";

describe("hasImageExtension", () => {
  it.each([
    ["photo.png", true],
    ["photo.PNG", true],
    ["photo.jpg", true],
    ["photo.jpeg", true],
    ["photo.webp", true],
    ["photo.svg", true],
    ["photo.avif", true],
    ["photo.tiff", true],
    ["https://x.com/img.png?token=abc", true],
    ["note.md", false],
    ["archive.zip", false],
    ["no-ext", false],
    ["", false],
  ])("hasImageExtension(%s) → %s", (path, expected) => {
    expect(hasImageExtension(path)).toBe(expected);
  });
});

describe("isNetworkUrl", () => {
  it("accepts http(s) only", () => {
    expect(isNetworkUrl("http://x")).toBe(true);
    expect(isNetworkUrl("https://x")).toBe(true);
    expect(isNetworkUrl("HTTPS://x")).toBe(true);
    expect(isNetworkUrl("file:///x")).toBe(false);
    expect(isNetworkUrl("local/path.png")).toBe(false);
  });
});

describe("findImages", () => {
  it("finds markdown image syntax", () => {
    const src = "Look: ![alt](foo.png) and ![](bar.jpg).";
    const refs = findImages(src);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({
      target: "foo.png",
      alt: "alt",
      kind: "markdown",
    });
    expect(refs[1]).toMatchObject({
      target: "bar.jpg",
      alt: "",
      kind: "markdown",
    });
  });

  it("finds wikilink image syntax", () => {
    const src = "Embed: ![[photo.png]] and ![[other.jpg|Caption]]";
    const refs = findImages(src);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({
      target: "photo.png",
      alt: "",
      kind: "wikilink",
    });
    expect(refs[1]).toMatchObject({
      target: "other.jpg",
      alt: "Caption",
      kind: "wikilink",
    });
  });

  it("skips non-image wikilinks (no image extension)", () => {
    const src = "See ![[Other Note]] and ![[Note with title]].";
    expect(findImages(src)).toEqual([]);
  });

  it("accepts network URLs as markdown image targets", () => {
    const refs = findImages("![x](https://example.com/a.png)");
    expect(refs).toHaveLength(1);
    expect(refs[0].target).toBe("https://example.com/a.png");
  });

  it("returns refs sorted by source position", () => {
    const src = "second: ![[b.png]] ... first: ![a](a.png)";
    const refs = findImages(src);
    // "first" (markdown) actually appears later in the source, so position order is wikilink-then-markdown.
    expect(refs.map((r) => r.target)).toEqual(["b.png", "a.png"]);
    expect(refs[0].index).toBeLessThan(refs[1].index);
  });

  it("does not match across newlines inside markdown parens", () => {
    const src = "![](broken\npath.png)";
    expect(findImages(src)).toEqual([]);
  });
});

describe("rewriteImages", () => {
  it("replaces each match via the replacer function", () => {
    const src = "![a](foo.png) then ![b](bar.png).";
    const out = rewriteImages(src, (r) => `<IMG ${r.target}>`);
    expect(out).toBe("<IMG foo.png> then <IMG bar.png>.");
  });

  it("returning null leaves the match untouched", () => {
    const src = "![a](foo.png) then ![b](bar.png).";
    const out = rewriteImages(src, (r) =>
      r.target === "foo.png" ? "<replaced>" : null,
    );
    expect(out).toBe("<replaced> then ![b](bar.png).");
  });

  it("returns input unchanged when no matches", () => {
    expect(rewriteImages("plain text", () => "x")).toBe("plain text");
  });

  it("rewrite order preserves later match positions", () => {
    // If we did it in the wrong order, the second replacement would slice the wrong bytes.
    const src = "![a](a.png) [link](x) ![b](b.png)";
    const out = rewriteImages(src, (r) => `[${r.target}]`);
    expect(out).toBe("[a.png] [link](x) [b.png]");
  });
});

describe("buildMarkdownImage", () => {
  it("emits canonical syntax", () => {
    expect(buildMarkdownImage("https://x/y.png", "alt")).toBe(
      "![alt](https://x/y.png)",
    );
    expect(buildMarkdownImage("https://x/y.png")).toBe("![](https://x/y.png)");
  });
});

describe("shouldAutoUpload", () => {
  it("defaults to true when there's no frontmatter", () => {
    expect(shouldAutoUpload(null)).toBe(true);
    expect(shouldAutoUpload(undefined)).toBe(true);
    expect(shouldAutoUpload({})).toBe(true);
  });

  it("respects explicit false", () => {
    expect(shouldAutoUpload({ "upic-auto-upload": false })).toBe(false);
  });

  it("respects string 'false' / 'no' / 'off' / '0'", () => {
    for (const v of ["false", "FALSE", "no", "NO", "off", "0"]) {
      expect(shouldAutoUpload({ "upic-auto-upload": v })).toBe(false);
    }
  });

  it("ignores unrelated truthy values", () => {
    expect(shouldAutoUpload({ "upic-auto-upload": true })).toBe(true);
    expect(shouldAutoUpload({ other: false })).toBe(true);
  });
});
