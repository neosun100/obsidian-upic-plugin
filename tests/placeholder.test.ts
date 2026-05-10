import { describe, it, expect } from "vitest";

import {
  PENDING_URL_SCHEME,
  PENDING_ALT,
  createPlaceholder,
  replacePlaceholder,
  findPlaceholders,
  isPendingUrl,
} from "../src/utils/placeholder";

describe("createPlaceholder", () => {
  it("produces a well-formed Markdown image with the private scheme", () => {
    const p = createPlaceholder();
    expect(p.markdown).toBe(`![${PENDING_ALT}](${PENDING_URL_SCHEME}${p.id})`);
    expect(p.pendingUrl).toBe(`${PENDING_URL_SCHEME}${p.id}`);
  });

  it("generates a unique id per call", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) ids.add(createPlaceholder().id);
    expect(ids.size).toBe(100);
  });

  it("uses a UUID-looking id (hex with dashes, 36 chars)", () => {
    const p = createPlaceholder();
    expect(p.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});

describe("replacePlaceholder", () => {
  it("replaces the placeholder with the real URL in-place", () => {
    const p = createPlaceholder();
    const before = `Before\n${p.markdown}\nAfter`;
    const { source, replaced } = replacePlaceholder(before, p.id, "https://cdn/x.png");
    expect(replaced).toBe(true);
    expect(source).toBe("Before\n![](https://cdn/x.png)\nAfter");
  });

  it("preserves user-edited alt text", () => {
    const p = createPlaceholder();
    // Simulate the user editing the alt text of an in-flight placeholder.
    const customAlt = `![my caption](${p.pendingUrl})`;
    const { source, replaced } = replacePlaceholder(customAlt, p.id, "https://cdn/x.png");
    expect(replaced).toBe(true);
    expect(source).toBe("![my caption](https://cdn/x.png)");
  });

  it("returns replaced=false when the placeholder has been removed", () => {
    const p = createPlaceholder();
    const { source, replaced } = replacePlaceholder(
      "user deleted the placeholder",
      p.id,
      "https://cdn/x.png",
    );
    expect(replaced).toBe(false);
    expect(source).toBe("user deleted the placeholder");
  });

  it("does not affect other placeholders or other markdown", () => {
    const a = createPlaceholder();
    const b = createPlaceholder();
    const doc = `# heading\n\n${a.markdown}\n\n![other](https://cdn/other.png)\n\n${b.markdown}\n`;
    const { source, replaced } = replacePlaceholder(doc, a.id, "https://cdn/a.png");
    expect(replaced).toBe(true);
    expect(source).toContain("![](https://cdn/a.png)"); // a replaced
    expect(source).toContain(b.markdown);                 // b untouched
    expect(source).toContain("![other](https://cdn/other.png)"); // unrelated untouched
  });

  it("handles multiple occurrences of the same placeholder (unusual but possible)", () => {
    const p = createPlaceholder();
    const doc = `${p.markdown}\n${p.markdown}`;
    const { source, replaced } = replacePlaceholder(doc, p.id, "https://cdn/x.png");
    expect(replaced).toBe(true);
    // Both instances should resolve.
    const count = (source.match(/https:\/\/cdn\/x\.png/g) ?? []).length;
    expect(count).toBe(2);
  });

  it("escapes UUID dashes so they are not interpreted as regex metacharacters", () => {
    // Dash is a regex metachar only inside character classes, but we still
    // escape it defensively. This test documents that the implementation is
    // robust against any future id format changes.
    const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const doc = `![x](${PENDING_URL_SCHEME}${id})`;
    const { source } = replacePlaceholder(doc, id, "https://cdn/real.png");
    expect(source).toBe("![x](https://cdn/real.png)");
  });
});

describe("findPlaceholders", () => {
  it("returns every placeholder in source order with id and position", () => {
    const a = createPlaceholder();
    const b = createPlaceholder();
    const c = createPlaceholder();
    const doc = `${a.markdown} ${b.markdown}\n\n${c.markdown}`;
    const found = findPlaceholders(doc);
    expect(found).toHaveLength(3);
    expect(found.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    // indices are monotonically increasing.
    expect(found[0].index).toBeLessThan(found[1].index);
    expect(found[1].index).toBeLessThan(found[2].index);
  });

  it("returns empty array when there are no placeholders", () => {
    expect(findPlaceholders("![a](https://x/y.png) just a regular image")).toEqual([]);
    expect(findPlaceholders("")).toEqual([]);
  });

  it("distinguishes real uploads from pending placeholders", () => {
    const p = createPlaceholder();
    const mixed = `![a](https://cdn/a.png)\n${p.markdown}\n![b](https://cdn/b.png)`;
    const found = findPlaceholders(mixed);
    expect(found).toHaveLength(1);
    expect(found[0].id).toBe(p.id);
  });
});

describe("isPendingUrl", () => {
  it("accepts only the private pending scheme", () => {
    expect(isPendingUrl("upic://pending-abc")).toBe(true);
    expect(isPendingUrl("https://img.aws.xin/x.png")).toBe(false);
    expect(isPendingUrl("http://x")).toBe(false);
    expect(isPendingUrl("")).toBe(false);
  });
});

// -----------------------------------------------------------------------------
// Concurrency scenarios — the whole reason this module exists.
// -----------------------------------------------------------------------------

describe("concurrent paste simulation", () => {
  it("three pastes in source order, completion in reverse order → still correct", () => {
    // The user pastes three screenshots (a, b, c) in rapid succession.
    // Each paste lays down a placeholder synchronously at the cursor.
    const initial = "Here are screenshots:\n";
    const a = createPlaceholder();
    const b = createPlaceholder();
    const c = createPlaceholder();
    let doc = initial + a.markdown + "\n" + b.markdown + "\n" + c.markdown + "\n";

    // Uploads return in reverse order (c, b, a).
    let result = replacePlaceholder(doc, c.id, "https://cdn/c.png");
    doc = result.source;
    result = replacePlaceholder(doc, b.id, "https://cdn/b.png");
    doc = result.source;
    result = replacePlaceholder(doc, a.id, "https://cdn/a.png");
    doc = result.source;

    expect(doc).toBe(
      "Here are screenshots:\n" +
        "![](https://cdn/a.png)\n" +
        "![](https://cdn/b.png)\n" +
        "![](https://cdn/c.png)\n",
    );
  });

  it("user types between pastes — placeholders stay pinned where inserted", () => {
    // Scenario: paste A, type some text, paste B, type more text, then
    // uploads complete. The placeholders stay anchored to their insert
    // positions regardless of where the cursor has moved.
    const a = createPlaceholder();
    const b = createPlaceholder();
    const doc = `See ${a.markdown} and also ${b.markdown} here.`;

    // A completes first, B second.
    let next = replacePlaceholder(doc, a.id, "https://cdn/a.png").source;
    next = replacePlaceholder(next, b.id, "https://cdn/b.png").source;

    expect(next).toBe(
      "See ![](https://cdn/a.png) and also ![](https://cdn/b.png) here.",
    );
  });

  it("one upload fails (placeholder never replaced) — others unaffected", () => {
    const a = createPlaceholder();
    const b = createPlaceholder();
    const c = createPlaceholder();
    const initial = `${a.markdown} ${b.markdown} ${c.markdown}`;

    // A and C succeed; B fails (never replaced).
    let doc = replacePlaceholder(initial, a.id, "https://cdn/a.png").source;
    doc = replacePlaceholder(doc, c.id, "https://cdn/c.png").source;

    expect(doc).toContain("![](https://cdn/a.png)");
    expect(doc).toContain("![](https://cdn/c.png)");
    expect(doc).toContain(b.markdown); // b still in its placeholder form
  });

  it("large document, 10 placeholders, randomized completion order", () => {
    const placeholders = Array.from({ length: 10 }, () => createPlaceholder());
    const urls = placeholders.map((_, i) => `https://cdn/${i}.png`);
    let doc =
      "Start\n" +
      placeholders.map((p) => p.markdown).join("\n") +
      "\nEnd\n";

    // Completion order is a deterministic shuffle to make the test reproducible
    // but exercise non-sequential replacement.
    const order = [3, 7, 0, 9, 2, 5, 8, 1, 6, 4];
    for (const idx of order) {
      const { source } = replacePlaceholder(doc, placeholders[idx].id, urls[idx]);
      doc = source;
    }

    // Every placeholder should be replaced by the right URL in its original position.
    for (let i = 0; i < placeholders.length; i++) {
      expect(doc).toContain(`![](${urls[i]})`);
    }
    // No placeholders should remain.
    expect(findPlaceholders(doc)).toEqual([]);
  });
});
