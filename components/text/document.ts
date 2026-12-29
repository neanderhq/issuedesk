import type { JSONContent } from "@tiptap/core";
import type { Node as EditorNode } from "@tiptap/pm/model";
import { gfmToMarkdown } from "mdast-util-gfm";
import { defaultHandlers, toMarkdown, type Handle } from "mdast-util-to-markdown";
import { cellBreak, parseMarkdown, pictureAddress, pictureId, safeLink, type Nodes, type Root } from "@/lib/markdown";

// Between the saved Markdown and the editor. A part that nobody touches keeps every character it had,
// and what the editor has no form for stays in it as it was typed.

type Mark = NonNullable<JSONContent["marks"]>[number];

const typed = (source: string, node: Nodes) => source.slice(node.position!.start.offset!, node.position!.end.offset!);
const raw = (source: string): JSONContent => ({ type: "typed", content: [{ type: "text", text: source }] });

class Unknown extends Error {}

function inline(nodes: Nodes[], source: string, marks: Mark[] = [], inCell = false): JSONContent[] {
  const text = (value: string, extra?: Mark) => value ? [{ type: "text", text: value, marks: extra ? [...marks, extra] : marks }] : [];
  const also = (type: string) => marks.some((mark) => mark.type === type) ? marks : [...marks, { type }];
  const lines = (value: string) => value.split(/\r?\n/).flatMap((line, index) => [...(index ? [{ type: "hardBreak", marks }] : []), ...text(line)]);
  const rawInline = (node: Nodes) => {
    const words = typed(source, node);
    // Inside a quote or a list, a second line starts with marks that are not part of it.
    if (words.includes("\n")) throw new Unknown();
    return [{ type: "typedInline", attrs: { source: words }, marks }];
  };
  return nodes.flatMap((node): JSONContent[] => {
    switch (node.type) {
      case "text": return inCell ? node.value.split(new RegExp(cellBreak, "gi")).flatMap((part, index) => [...(index ? [{ type: "hardBreak", marks }] : []), ...lines(part)]) : lines(node.value);
      case "break": return [{ type: "hardBreak", marks }];
      case "strong": return inline(node.children, source, also("bold"), inCell);
      case "emphasis": return inline(node.children, source, also("italic"), inCell);
      case "delete": return inline(node.children, source, also("strike"), inCell);
      case "inlineCode": return text(node.value.replace(/\n/g, " "), { type: "code" });
      case "link": {
        const href = safeLink(node.url);
        if (!href || !node.children.length || node.children.some((child) => child.type === "image")) return rawInline(node);
        return inline(node.children, source, [...marks, { type: "link", attrs: { href: node.url, title: node.title ?? null } }], inCell);
      }
      case "image": {
        const id = pictureId(node.url);
        return id ? [{ type: "picture", attrs: { id, alt: node.alt ?? "", title: node.title ?? null }, marks }] : rawInline(node);
      }
      default: return rawInline(node);
    }
  });
}

const orParagraph = (content: JSONContent[]) => content.length ? content : [{ type: "paragraph" }];

function block(node: Nodes, source: string): JSONContent {
  const children = () => (node as Root).children.map((child) => block(child, source));
  switch (node.type) {
    case "paragraph": return { type: "paragraph", content: inline(node.children, source) };
    case "heading": return { type: "heading", attrs: { level: node.depth }, content: inline(node.children, source) };
    case "thematicBreak": return { type: "horizontalRule" };
    case "code": return { type: "codeBlock", attrs: { language: [node.lang, node.meta].filter(Boolean).join(" ") || null }, content: node.value ? [{ type: "text", text: node.value }] : [] };
    case "blockquote": return { type: "blockquote", content: orParagraph(children()) };
    case "list": return { type: node.ordered ? "orderedList" : "bulletList", attrs: { spread: node.children.some((item) => item.spread) || Boolean(node.spread), ...(node.ordered ? { start: node.start ?? 1 } : {}) }, content: node.children.map((child) => block(child, source)) };
    case "listItem": {
      const content = children();
      return { type: "listItem", attrs: { checked: node.checked ?? null }, content: content[0]?.type === "paragraph" ? content : [{ type: "paragraph" }, ...content] };
    }
    case "table": return { type: "table", content: node.children.map((row, line) => ({ type: "tableRow", content: Array.from({ length: node.children[0].children.length }, (_, index) => ({
      type: line ? "tableCell" : "tableHeader", attrs: { align: node.align?.[index] ?? null },
      content: [{ type: "paragraph", content: row.children[index] ? inline(row.children[index].children, source, [], true) : [] }],
    })) })) };
    default: throw new Unknown();
  }
}

type Read = { json: JSONContent; source: string; /** What stood between the part before and this one. */ gap: string };

/** The editor's form of a text: one node for every part of it. */
export function readParts(value: string): { parts: Read[]; end: string } {
  const root = parseMarkdown(value);
  let from = 0;
  const parts = root.children.map((node) => {
    const start = node.position!.start.offset!;
    // An indented code block starts after its own indentation.
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const begin = lineStart >= from && !value.slice(lineStart, start).trim() ? lineStart : start;
    const end = node.position!.end.offset!;
    const source = value.slice(begin, end);
    const gap = value.slice(from, begin);
    from = end;
    let json: JSONContent;
    try { json = block(node, value); } catch (cause) { if (!(cause instanceof Unknown)) throw cause; json = raw(source); }
    return { json, source, gap };
  });
  return { parts, end: value.slice(from) };
}

export const toEditor = (value: string): JSONContent => ({ type: "doc", content: orParagraph(readParts(value).parts.map(({ json }) => json)) });

// ---- and back ----

type Leaf = { node: EditorNode; text: string; marks: Array<{ name: string; attrs: Record<string, unknown> }> };
type Built = { type: string; children?: Built[]; value?: string; [key: string]: unknown };

const attention = ["bold", "italic", "strike"];
const order = ["link", ...attention];
const sameMark = (a: Leaf["marks"][number], b: Leaf["marks"][number]) => a.name === b.name && a.attrs.href === b.attrs.href && a.attrs.title === b.attrs.title;

function leavesOf(parent: EditorNode) {
  let leaves: Leaf[] = [];
  parent.forEach((node) => leaves.push({ node, text: node.text ?? "", marks: node.marks.map((mark) => ({ name: mark.type.name, attrs: mark.attrs })) }));
  // "**bold **" is not bold in Markdown: spaces at the ends of a mark stand outside of it.
  for (const name of [...attention, "link"]) {
    const has = (leaf?: Leaf) => leaf?.marks.some((mark) => mark.name === name);
    const without = (leaf: Leaf, text: string): Leaf => ({ ...leaf, text, marks: leaf.marks.filter((mark) => mark.name !== name) });
    const trim = (list: Leaf[], step: 1 | -1) => {
      const out: Leaf[] = [];
      let before: Leaf | undefined;
      for (let index = step === 1 ? 0 : list.length - 1; index >= 0 && index < list.length; index += step) {
        const leaf = list[index];
        const starts = has(leaf) && !has(before);
        const code = leaf.marks.some((mark) => mark.name === "code");
        before = leaf;
        const put = (item: Leaf) => step === 1 ? out.push(item) : out.unshift(item);
        if (!starts || code || leaf.node.type.name === "picture" || leaf.node.type.name === "typedInline") { put(leaf); continue; }
        if (leaf.node.type.name === "hardBreak") { const bare = without(leaf, ""); before = bare; put(bare); continue; }
        const space = (step === 1 ? /^\s+/ : /\s+$/).exec(leaf.text)?.[0] ?? "";
        if (!space) { put(leaf); continue; }
        put(without(leaf, space));
        const rest = step === 1 ? leaf.text.slice(space.length) : leaf.text.slice(0, -space.length);
        if (rest) put({ ...leaf, text: rest }); else before = undefined;
      }
      return out;
    };
    leaves = trim(trim(leaves, 1), -1);
  }
  return leaves;
}

/** Spaces and breaks at the ends of a line have no form in Markdown, and nobody sees them. */
function trimLines(leaves: Leaf[]) {
  const breaks = (leaf?: Leaf) => leaf?.node.type.name === "hardBreak";
  const plain = (leaf: Leaf) => leaf.node.isText && !leaf.marks.some((mark) => mark.name === "code");
  let out: Leaf[] = [];
  for (const leaf of leaves) {
    const starts = !out.length || breaks(out.at(-1));
    if (breaks(leaf)) {
      while (out.length && plain(out.at(-1)!) && !out.at(-1)!.text.trim()) out.pop();
      if (!out.length) continue;
      const last = out.at(-1)!;
      if (plain(last)) out[out.length - 1] = { ...last, text: last.text.trimEnd() };
      out.push(leaf);
    } else if (!plain(leaf)) out.push(leaf);
    else { const text = starts ? leaf.text.trimStart() : leaf.text; if (text) out.push({ ...leaf, text }); }
  }
  while (out.length && (breaks(out.at(-1)) || (plain(out.at(-1)!) && !out.at(-1)!.text.trim()))) out.pop();
  if (out.length && plain(out.at(-1)!)) out = [...out.slice(0, -1), { ...out.at(-1)!, text: out.at(-1)!.text.trimEnd() }];
  return out;
}

function phrasing(leaves: Leaf[]): Built[] {
  const out: Built[] = [];
  for (let index = 0; index < leaves.length;) {
    const leaf = leaves[index];
    const reach = (mark: Leaf["marks"][number]) => { let end = index; while (leaves[end]?.marks.some((other) => sameMark(mark, other))) end += 1; return end; };
    const outer = leaf.marks.filter(({ name }) => order.includes(name)).map((mark) => ({ mark, end: reach(mark) }))
      .sort((a, b) => b.end - a.end || order.indexOf(a.mark.name) - order.indexOf(b.mark.name))[0];
    if (outer) {
      const children = phrasing(leaves.slice(index, outer.end).map((item) => ({ ...item, marks: item.marks.filter((mark) => !sameMark(mark, outer.mark)) })));
      const { name, attrs } = outer.mark;
      out.push(name === "link" ? { type: "link", url: String(attrs.href), title: attrs.title ?? null, children } : { type: name === "bold" ? "strong" : name === "italic" ? "emphasis" : "delete", children });
      index = outer.end;
      continue;
    }
    index += 1;
    const last = out.at(-1);
    if (leaf.node.type.name === "hardBreak") out.push({ type: "break" });
    else if (leaf.node.type.name === "picture") out.push({ type: "image", url: pictureAddress(leaf.node.attrs.id), alt: leaf.node.attrs.alt || null, title: leaf.node.attrs.title ?? null });
    else if (leaf.node.type.name === "typedInline") out.push({ type: "typed", value: leaf.node.attrs.source });
    else {
      const type = leaf.marks.some(({ name }) => name === "code") ? "inlineCode" : "text";
      if (last?.type === type) last.value += leaf.text; else out.push({ type, value: leaf.text });
    }
  }
  return out;
}

function build(node: EditorNode): Built[] {
  const children = () => { const all: Built[] = []; node.forEach((child) => all.push(...build(child))); return all; };
  switch (node.type.name) {
    case "paragraph": {
      const leaves = trimLines(leavesOf(node));
      return leaves.length ? [{ type: "paragraph", children: phrasing(leaves) }] : [];
    }
    case "heading": return node.childCount ? [{ type: "heading", depth: node.attrs.level, children: phrasing(trimLines(leavesOf(node))).map((child) => child.type === "break" ? { type: "text", value: " " } : child) }] : [];
    case "horizontalRule": return [{ type: "thematicBreak" }];
    case "codeBlock": { const [lang, ...meta] = String(node.attrs.language ?? "").split(" "); return [{ type: "code", lang: lang || null, meta: meta.join(" ") || null, value: node.textContent }]; }
    case "typed": return node.textContent.trim() ? [{ type: "typed", value: node.textContent }] : [];
    case "blockquote": { const inner = children(); return inner.length ? [{ type: "blockquote", children: inner }] : []; }
    case "bulletList": case "orderedList": {
      const items = children();
      return items.length ? [{ type: "list", ordered: node.type.name === "orderedList", start: node.attrs.start ?? 1, spread: node.attrs.spread, children: items.map((item) => ({ ...item, spread: node.attrs.spread })) }] : [];
    }
    case "listItem": {
      const inner = children();
      // A box without words is no item of a checklist.
      return node.attrs.checked !== null && inner[0]?.type !== "paragraph" ? inner.length ? [{ type: "listItem", checked: null, children: inner }] : [] : [{ type: "listItem", checked: node.attrs.checked, children: inner }];
    }
    case "table": {
      const align: unknown[] = [];
      node.firstChild?.forEach((cell) => align.push(cell.attrs.align ?? null));
      return [{ type: "table", align, children: children() }];
    }
    case "tableRow": return [{ type: "tableRow", children: children() }];
    case "tableCell": case "tableHeader": { const inner = children(); return [{ type: "tableCell", children: inner.flatMap((child, index) => [...(index ? [{ type: "break" }] : []), ...(child.children ?? [])]) }]; }
    default: return [];
  }
}

const written = ((node: unknown) => (node as { value: string }).value) as Handle;
const brokenLine = ((_node, _parent, state) => state.stack.includes("tableCell") ? "<br>" : "\n") as Handle;
const bareAddress = /^(?:https?:\/\/|www\.)[^\s<>|]+$/;

type Style = { emphasis: "*" | "_"; bare: boolean; bullet: "-" | "*"; ordered: "." | ")" };

function write(nodes: Built[], style: Style) {
  const link: Handle = (node, parent, state, info) => {
    const only = node.children.length === 1 && node.children[0].type === "text" ? node.children[0].value : "";
    const literal = !node.title && ((bareAddress.test(only) && (node.url === only || node.url === `http://${only}`)) || node.url === `mailto:${only}`);
    return style.bare && literal ? only : defaultHandlers.link(node, parent, state, info);
  };
  return toMarkdown({ type: "root", children: nodes } as unknown as Root, {
    bullet: style.bullet, bulletOther: style.bullet === "-" ? "*" : "-", bulletOrdered: style.ordered, emphasis: style.emphasis, strong: "*", fence: "`", fences: true, rule: "-", listItemIndent: "one", incrementListMarker: true,
    extensions: [gfmToMarkdown({ tablePipeAlign: false }), { handlers: { typed: written, break: brokenLine, link } as never }],
  }).replace(/\n$/, "");
}

/** The same for two texts that mean the same. */
function meaning(nodes: Array<Nodes | Built>, inCell = false): string {
  const out: unknown[] = [];
  let words = "";
  const flush = () => { if (words) out.push(words); words = ""; };
  for (const item of nodes as Built[]) {
    if (item.type === "text") words += inCell ? item.value!.replace(new RegExp(cellBreak, "gi"), "\n") : item.value;
    else if (item.type === "break") words += "\n";
    else {
      flush();
      out.push([item.type, item.value, item.url, item.alt || "", item.title || "", item.depth, item.ordered || undefined, item.ordered ? item.start : undefined, item.checked ?? undefined, item.lang || "", item.meta || "", item.align, item.children && meaning(item.children, inCell || item.type === "tableCell")]);
    }
  }
  flush();
  return JSON.stringify(out);
}

const escapes = /\\([!-/:-@[-`{-~])/g;

/** Writes one part, and leaves out every backslash that is not needed to read it back the same way. */
function writePart(nodes: Built[], definitions: string, like: Pick<Style, "bullet" | "ordered">) {
  const read = (text: string) => meaning(parseMarkdown(definitions ? `${text}\n\n${definitions}` : text).children);
  const hasTyped = JSON.stringify(nodes).includes('"type":"typed"');
  const wanted = hasTyped ? null : meaning(definitions ? [...nodes, ...parseMarkdown(definitions).children] : nodes);
  let full = "";
  for (const style of [{ emphasis: "*", bare: true }, { emphasis: "*", bare: false }, { emphasis: "_", bare: false }] as const) {
    full = write(nodes, { ...style, ...like });
    if (wanted === null || read(full) === wanted) break;
  }
  if (!full.includes("\\")) return full;
  const same = read(full);
  // Long parts with many signs keep the ones that are left, so that typing stays quick.
  let effort = 60_000;
  const attempt = (text: string) => { effort -= full.length; if (effort > 0 && text !== full && read(text) === same) full = text; };
  attempt(full.replace(escapes, "$1"));
  if (!full.includes("\\")) return full;
  for (const sign of new Set([...full.matchAll(escapes)].map((match) => match[1]))) attempt(full.replaceAll(`\\${sign}`, sign));
  const left = [...full.matchAll(escapes)].map((match) => match.index).reverse();
  for (const at of left) attempt(full.slice(0, at) + full.slice(at + 1));
  return full;
}

type Part = { node: EditorNode; text: string; /** Its place in the text that was opened, or -1 for a new or changed part. */ original: number };

/** Remembers what a text looked like when it was opened, and writes back only what changed. */
export class OpenText {
  private originals: Array<{ node: EditorNode; source: string; gap: string }> = [];
  private end = "";
  private definitions = "";
  private cache = new WeakMap<EditorNode, Part>();

  constructor(private value: string, doc: EditorNode) {
    const { parts, end } = readParts(value);
    this.end = end;
    parts.forEach((part, index) => { if (index < doc.childCount) this.originals.push({ node: doc.child(index), source: part.source, gap: part.gap }); });
    this.originals.forEach(({ node, source }, index) => this.cache.set(node, { node, text: source, original: index }));
    this.definitions = parts.filter(({ json, source }) => json.type === "typed" && /^\s{0,3}\[/.test(source)).map(({ source }) => source).join("\n\n");
  }

  private part(node: EditorNode, from: number): Part {
    const known = this.cache.get(node);
    if (known) return known;
    // Undoing a change makes the same part again.
    const places = [...this.originals.keys()];
    const again = [...places.slice(from), ...places.slice(0, from)].find((index) => this.originals[index].node.eq(node));
    const part = again === undefined ? { node, text: this.anew(node), original: -1 } : { node, text: this.originals[again].source, original: again };
    this.cache.set(node, part);
    return part;
  }

  private anew(node: EditorNode, like: Pick<Style, "bullet" | "ordered"> = { bullet: "-", ordered: "." }) {
    const built = build(node);
    return built.length ? writePart(built, this.definitions, like) : "";
  }

  write(doc: EditorNode) {
    const parts: Part[] = [];
    doc.forEach((node) => {
      const part = this.part(node, (parts.at(-1)?.original ?? -1) + 1);
      if (part.text) parts.push(part);
    });
    if (parts.length === this.originals.length && parts.every(({ original }, index) => original === index)) return this.value;
    const follows = (index: number) => parts[index].original >= 0 && parts[index - 1].original === parts[index].original - 1;
    for (let index = 1; index < parts.length; index += 1) {
      if (follows(index)) continue;
      // New neighbors must stay two parts: a second list takes another mark, a code block gets its end.
      const apart = (before: string, after: string) => parseMarkdown(`${before}\n\n${after}`).children.length === 2;
      const [before, here] = [parts[index - 1], parts[index]];
      if (apart(before.text, here.text)) continue;
      const other = this.anew(here.node, { bullet: /^\s*-/.test(before.text) ? "*" : "-", ordered: /^\s*\d+\./.test(before.text) ? ")" : "." });
      if (apart(before.text, other)) { parts[index] = { ...here, text: other, original: -1 }; continue; }
      const closed = this.anew(before.node);
      if (apart(closed, here.text)) parts[index - 1] = { ...before, text: closed, original: -1 };
    }
    let text = "";
    parts.forEach((part, index) => {
      if (index && follows(index)) text += this.originals[part.original].gap;
      else if (index) {
        // A changed part keeps the empty lines around it.
        const gap = this.originals[part.original >= 0 ? part.original : parts[index - 1].original + 1]?.gap ?? "";
        text += /\n[ \t\r]*\n/.test(gap) ? gap : "\n\n";
      } else if (part.original <= 0) text += this.originals[0]?.gap ?? "";
      text += part.text;
    });
    return parts.length && parts.at(-1)!.original === this.originals.length - 1 ? text + this.end : text;
  }
}
