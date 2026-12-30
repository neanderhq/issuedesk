import assert from "node:assert/strict";
import test from "node:test";
import { validateAttachmentFile } from "../server/attachment-files";

const check = (name: string, content: string | Buffer) => validateAttachmentFile(name, Buffer.from(content as string));
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0, 0xff, 0xd9]);

test("a photo is accepted with either ending", () => {
  assert.deepEqual(check("pier.jpg", jpeg), { contentType: "image/jpeg" });
  assert.deepEqual(check("pier.JPEG", jpeg), { contentType: "image/jpeg" });
  assert.ok("error" in check("pier.jpeg", "not a photo"));
});

test("a text may talk about tags, but a web page is refused under any name", () => {
  for (const text of ["# Forms\nUse `<form>` and <title> here.", "a < b, see <svg>", "- <script> is a tag"]) assert.ok("contentType" in check("notes.md", text), text);
  assert.ok("contentType" in check("data.json", '{"html":"<title>Pier</title>"}'));
  for (const page of ["<!doctype html><p>Hi", " \n<HTML>", "<!-- a --><script>1</script>", "\uFEFF<form>", "<body"]) assert.deepEqual(check("notes.txt", page), { error: "HTML files are not allowed.", status: 415 }, page);
  assert.deepEqual(check("notes.txt", "<?xml version='1.0'?><svg></svg>"), { error: "SVG files are not allowed.", status: 415 });
  assert.ok("error" in check("page.html", "just text"));
  assert.ok("error" in check("constructor", "just text"));
});
