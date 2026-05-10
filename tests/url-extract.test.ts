import { describe, it, expect } from "vitest";

import { extractUrl, isHttpUrl } from "../src/utils/url-extract";

describe("extractUrl", () => {
  it("parses the canonical uPic stdout", () => {
    const stdout = [
      "共 1 个文件路径和链接",
      "Uploading ...",
      "Uploading 1/1",
      "Output URL:",
      "https://img.aws.xin/uPic/foo.png",
    ].join("\n");
    expect(extractUrl(stdout)).toBe("https://img.aws.xin/uPic/foo.png");
  });

  it("accepts http URLs too", () => {
    expect(extractUrl("Output URL:\nhttp://example.com/bar.jpg\n")).toBe(
      "http://example.com/bar.jpg",
    );
  });

  it("returns null when the marker is missing", () => {
    expect(extractUrl("共 1 个文件路径和链接\nUploading ...\n")).toBeNull();
  });

  it("returns null on empty stdout", () => {
    expect(extractUrl("")).toBeNull();
  });

  it("strips trailing whitespace and blank lines before the URL", () => {
    const stdout = "Output URL:\n\n\n   https://img.aws.xin/uPic/x.png   \n";
    expect(extractUrl(stdout)).toBe("https://img.aws.xin/uPic/x.png");
  });

  it("returns error messages verbatim when the 'URL' line is not one", () => {
    expect(extractUrl("Output URL:\nInvalid file path\n")).toBe(
      "Invalid file path",
    );
  });

  it("returns the first URL when multiple are printed", () => {
    const stdout =
      "Output URL:\nhttps://x.com/a.png\nhttps://x.com/b.png\n";
    expect(extractUrl(stdout)).toBe("https://x.com/a.png");
  });

  it("handles CRLF line endings", () => {
    expect(extractUrl("Output URL:\r\nhttps://img.aws.xin/uPic/crlf.png\r\n")).toBe(
      "https://img.aws.xin/uPic/crlf.png",
    );
  });

  it("ignores 'Output URL:' when it appears mid-line", () => {
    expect(extractUrl("prefix Output URL: https://x/y.png")).toBeNull();
  });
});

describe("isHttpUrl", () => {
  it("accepts http and https", () => {
    expect(isHttpUrl("http://x.com")).toBe(true);
    expect(isHttpUrl("https://x.com")).toBe(true);
  });

  it("rejects error messages and other schemes", () => {
    expect(isHttpUrl("Invalid file path")).toBe(false);
    expect(isHttpUrl("file:///tmp/x")).toBe(false);
    expect(isHttpUrl("ftp://x")).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
    expect(isHttpUrl("")).toBe(false);
  });
});
