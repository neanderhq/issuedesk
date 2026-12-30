import assert from "node:assert/strict";
import test from "node:test";
import { getSchema, type JSONContent } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { OpenText, toEditor } from "../components/text/document";
import { textExtensions } from "../components/text/extensions";
import { picturesIn, tasksIn, tickTask, wordsOf } from "../lib/markdown";

const schema = getSchema(textExtensions);
const open = (value: string) => { const doc = schema.nodeFromJSON(toEditor(value)); doc.check(); return { doc, text: new OpenText(value, doc) }; };
const file = "/api/attachments/11111111-2222-4333-8444-555555555555";

/** Texts of the kind people have saved over the years, and some that no one would write. */
export const oldTexts = [
  "", "One line.", "First line\nsecond line\n\nNew paragraph", "Trailing spaces  \nhard break", "back\\\nslash break",
  "# One\n## Two\n### Three\n#### Four\n##### Five\n###### Six", "Setext\n======\n\nSecond\n---", "# Closed #\n\n#no heading", "**bold** __bold__ *it* _it_ ***both*** ~~gone~~ `code` ``a`b``",
  "- a\n- b\n\n* c\n* d\n\n+ e\n+ f", "- a\n\n- b\n\n\n- c", "1. one\n2. two\n10. ten", "3) three\n4) four", "1. same\n1. same\n1. same", "- a\n  - b\n    - c\n      1. d\n         text\n- e",
  "- [ ] open\n- [x] done\n- [X] Done\n- plain\n  - [ ] deep", "1. [ ] numbered task\n2. [x] another", "-   wide marker\n-   again", "- # heading in item\n- > quote in item\n- ```\n  code in item\n  ```",
  "> quote\n> more\n>\n> > deep\n\nafter", "> lazy\ncontinuation", "```js title=\"a\"\nconst a = 1;\n\n\n  b();\n```", "~~~\ntilde\n~~~", "    indented code\n\n    more", "````\n```\nnested\n```\n````", "```\nnever closed",
  "| a | b |\n| --- | :-: |\n| 1 | **2** |\n| `x\\|y` | <br>z |", "a|b\n-|-\n1|2", "|a|\n|-|\n|short|too|many|", "***\n\n---\n\n___\n\n* * *",
  "[link](https://example.test) [titled](https://example.test \"Title\") <https://example.test> https://example.test/a_b_c?x=1&y=2 www.example.test me@example.test",
  "[ref][one] and [one] and [one][]\n\n[one]: https://example.test \"T\"", "[missing][nowhere] [x]", "Foot[^1]\n\n[^1]: note\n    more", "![out](https://elsewhere.test/a.png)", `![Plan](${file})`, `Text ![](${file} "t") after`, `![r][p]\n\n[p]: ${file}`,
  "[bad](javascript:alert(1)) [data](data:text/html,x) [rel](/issues/1) [mail](mailto:a@b.test)", "<img src=x onerror=alert(1)>\n\n<div>\n**x**\n</div>\n\n<!-- hidden -->", "<script>alert(1)</script>", "a <b>bold</b> c",
  "snake_case_name and 2 * 3 * 4 and a*b*c and C:\\dir\\file", "\\*not italic\\* \\# not heading", "&amp; &lt; &copy; & < >", "1986\\. A year", "+1 from me", "- ", "-", "#", "# ", ">", "* \n* a", "@Maya Chen please look, @Jonas", "Line with trailing backslash\\",
  "\n\nleading blank lines\n\n\n\nmany blank lines\n\n\n", "   three spaces\n\n\tTab", "a\n\n\n\n- b\n\n\n\n1. c", "Text\n- list without blank\n1. other\n> quote\n# head", "emoji 🎉 and **ünï** _çödé_ 漢字**太字**漢字", "a\u00a0b\u200bc", "**bold\nover lines**", "**unclosed and *mixed** up*", "$x_1$ {{template}} :::note", "Term\n: definition", "- [ ] \n- [ ]", "- [ ]no space", "Windows\r\nlines\r\n\r\n- a\r\n- b", "| not | a table |", "~one~ ~~two~~ ~~~three", "[a](<https://example.test/with space>) [b](https://example.test/(paren))", "`` ` `` ` a ` `  `", "Ends with a list\n- a\n\n  second paragraph\n\n  ```\n  code\n  ```\n- b",
  "Steps:\n1. Open\n   ![shot](" + file + ")\n2. Close", "*a*b _c_d **e**f", "* * *\n- - -", "> - [ ] quoted task\n> - [x] done", "---\ntitle: front matter\n---\n\nText",
];

test("opening a text and closing it unchanged never rewrites it", () => {
  for (const value of oldTexts) {
    const { doc, text } = open(value);
    assert.equal(text.write(doc), value, JSON.stringify(value));
    // Also when the editor adds its empty last line.
    assert.equal(text.write(doc.type.create(null, doc.content.append(schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph" }] }).content))), value);
  }
  const all = oldTexts.join("\n\n");
  const { doc, text } = open(all);
  assert.equal(text.write(doc), all);
});

test("words added at the end leave every character before them alone", () => {
  for (const value of oldTexts) {
    const { doc, text } = open(value);
    const more = text.write(doc.type.create(null, [...doc.content.content, schema.nodeFromJSON({ type: "paragraph", content: [{ type: "text", text: "Added words" }] })]));
    // A code block that was never closed gets its end first, or the new words would be part of it.
    if (value === "```\nnever closed" || value === "~one~ ~~two~~ ~~~three") { assert.match(more, /Added words$/); continue; }
    const kept = value.replace(/\s+$/, "");
    assert.ok(more.startsWith(kept) || !wordsOf(value), `${JSON.stringify(value)} → ${JSON.stringify(more)}`);
    assert.match(more, /Added words$/);
  }
});

test("a part that is written anew still means the same", () => {
  const wrong: string[] = [];
  for (const value of oldTexts) {
    // The same document without its memory of the saved text.
    const { doc } = open(value);
    const again = new OpenText("", open("").doc).write(doc);
    const back = open(again).doc;
    const words = (node: Node) => node.textBetween(0, node.content.size, "\n", (leaf) => leaf.type.name === "hardBreak" ? "\n" : leaf.attrs.source ?? "[picture]").replace(/[ \t]*\n\s*/g, "\n").trim();
    if (words(back) !== words(doc)) wrong.push(`${JSON.stringify(value)}\n  → ${JSON.stringify(again)}\n  ${JSON.stringify(words(doc))}\n  ${JSON.stringify(words(back))}`);
  }
  assert.deepEqual(wrong, []);
});

const written = (...content: JSONContent[]) => { const { text } = open(""); const doc = schema.nodeFromJSON({ type: "doc", content }); doc.check(); return text.write(doc); };
const words = (value: string, ...marks: string[]): JSONContent => ({ type: "text", text: value, marks: marks.map((type) => ({ type })) });
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });

test("new text is saved as clean Markdown", () => {
  assert.equal(written(p(words("snake_case, 2 * 3, [note], #5 and a_b_ <ok> C:\\dir"))), "snake_case, 2 * 3, [note], #5 and a_b_ <ok> C:\\dir");
  assert.equal(written(p(words("1. not a list"))), "1\\. not a list");
  assert.equal(written(p(words("# not a heading"))), "\\# not a heading");
  assert.equal(written(p(words("Hello "), words("bold ", "bold"), words("rest "))), "Hello **bold** rest");
  assert.equal(written(p(words("a"), { type: "hardBreak" }, words("b "), { type: "hardBreak" }, words("c"), { type: "hardBreak" })), "a\nb\nc");
  assert.equal(written(p(words("https://example.test/a_b", "bold"))), "**https://example.test/a_b**");
  assert.equal(written(p(), p(words("a")), p(), p(), p(words("b")), p()), "a\n\nb");
  assert.equal(written({ type: "bulletList", content: [{ type: "listItem", attrs: { checked: false }, content: [p(words("a"))] }, { type: "listItem", attrs: { checked: true }, content: [p(words("b")), { type: "orderedList", content: [{ type: "listItem", content: [p(words("c"))] }] }] }] }), "- [ ] a\n- [x] b\n  1. c");
  assert.equal(written({ type: "bulletList", content: [{ type: "listItem", content: [p(words("a"))] }] }, { type: "bulletList", content: [{ type: "listItem", content: [p(words("b"))] }] }), "- a\n\n* b");
  assert.equal(written(p({ type: "picture", attrs: { id: "11111111-2222-4333-8444-555555555555", alt: "My plan" } })), `![My plan](${file})`);
  assert.equal(written({ type: "table", content: [["a", "b|c"], ["1", "2"]].map((row, line) => ({ type: "tableRow", content: row.map((cell) => ({ type: line ? "tableCell" : "tableHeader", content: [p(words(cell), ...(line ? [{ type: "hardBreak" }, words("more")] : []))] })) })) }), "| a | b\\|c |\n| - | - |\n| 1<br>more | 2<br>more |");
  assert.equal(written(p(words("typed text\\"))), "typed text\\");
});

test("changing one part leaves the others as they were", () => {
  const value = "Setext\n===\n\n* star\n* list\n\n\nMiddle __bold__\n\n[ref][one]\n\n[one]: https://example.test\n\nFoot[^1]\n\n[^1]: note\n";
  const { doc, text } = open(value);
  const changed = doc.type.create(null, doc.content.content.map((node) => node.textContent.startsWith("Middle") ? schema.nodeFromJSON(p(words("Changed"))) : node));
  assert.equal(text.write(changed), value.replace("Middle __bold__", "Changed"));
});

test("a tick changes one character, also after somebody else changed the text", () => {
  const value = "Intro\n\n- [ ] one\n- [x] two\n  1. [ ] deep\n\n> * [ ] quoted\n\n- [ ] one";
  assert.equal(tasksIn(value).length, 5);
  assert.equal(tickTask(value, { index: 2, text: "deep" }, true), value.replace("[ ] deep", "[x] deep"));
  assert.equal(tickTask(value, { index: 4, text: "one" }, true), `${value.slice(0, -7)}[x] one`);
  assert.equal(tickTask(value, { index: 1, text: "two" }, true), value);
  const moved = `- [ ] new first\n${value.slice(7)}`;
  assert.equal(tickTask(moved, { index: 2, text: "deep" }, true), moved.replace("[ ] deep", "[x] deep"));
  assert.equal(tickTask(value, { index: 0, text: "gone" }, true), null);
});

test("words are clean", () => {
  assert.equal(wordsOf("## Plan\n- [x] **Bold** ~~old~~ [guide](https://example.test) `code`\n\n| a | b |\n|-|-|\n| 1<br>2 | 3 |"), "Plan\nBold old guide code\na b \n1 2 3");
  assert.equal(wordsOf(`Look: ![Floor plan](${file})`), "Look: Floor plan");
  assert.equal(wordsOf("1986\\. A \\*year\\* &amp; more <b>"), "1986. A *year* & more <b>");
  assert.deepEqual([...picturesIn(`![a](${file}) ![b](https://elsewhere.test/api/attachments/x) \`${file}\``)], [file.slice(17)]);
});
