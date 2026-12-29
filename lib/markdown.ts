import type { Definition, Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** The one grammar of long texts, for reading, writing and searching. HTML is not part of it: tags are plain words. */
export function parseMarkdown(value: string): Root {
  return fromMarkdown(value, {
    extensions: [gfm({ singleTilde: false }), { disable: { null: ["htmlFlow", "htmlText"] } }],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

/** An address a text may lead to. Everything else stays visible as typed. */
export function safeLink(address: string) {
  if (!/^(?:https?:\/\/|mailto:)/i.test(address) || !URL.canParse(address)) return null;
  const url = new URL(address);
  return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
}

const pictures = /^\/api\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export const pictureAddress = (id: string) => `/api/attachments/${id}`;
/** The attachment a picture shows. Pictures from anywhere else are never loaded. */
export const pictureId = (address: string) => pictures.exec(address)?.[1].toLowerCase() ?? null;

/** Every attachment that a text shows as a picture. */
export function picturesIn(value: string) {
  const found = new Set<string>();
  if (value.includes("/api/attachments/")) visit(parseMarkdown(value), (node) => { const id = node.type === "image" && pictureId(node.url); if (id) found.add(id); });
  return found;
}

function visit(node: Nodes, see: (node: Nodes) => void) {
  see(node);
  if ("children" in node) for (const child of node.children) visit(child, see);
}

export type Definitions = Map<string, Definition>;
export function definitionsOf(root: Root): Definitions {
  const found: Definitions = new Map();
  visit(root, (node) => { if (node.type === "definition" && !found.has(node.identifier)) found.set(node.identifier, node); });
  return found;
}

/** In a table cell, where a line cannot end, <br> is a line break. */
export const cellBreak = /<br\s*\/?>/i;

const blocks = new Set(["paragraph", "heading", "code", "tableRow", "listItem", "footnoteDefinition", "blockquote", "thematicBreak"]);

/** The words of a formatted text, line by line, without any symbols or picture addresses. */
export function wordsOf(value: string) {
  let text = "";
  const line = () => { if (text && !text.endsWith("\n")) text += "\n"; };
  const read = (node: Nodes) => {
    if (node.type === "definition") return;
    if (blocks.has(node.type)) line();
    if (node.type === "text") text += node.value;
    else if (node.type === "inlineCode" || node.type === "code") text += node.value;
    else if (node.type === "break") text += "\n";
    else if (node.type === "image" || node.type === "imageReference") text += node.alt || "Picture";
    else if (node.type === "footnoteReference") text += "";
    else if ("children" in node) for (const child of node.children) {
      read(child);
      if (child.type === "tableCell") text += " ";
    }
    if (blocks.has(node.type)) line();
  };
  read(parseMarkdown(value));
  return text.replace(new RegExp(cellBreak, "gi"), " ").trim();
}

export type Task = { index: number; text: string };
export type FoundTask = Task & { checked: boolean; /** Where its line starts, and where its mark stands. */ start: number; at: number };

/** The checkable items of a text, in reading order. */
export function tasksIn(value: string, root = parseMarkdown(value)): FoundTask[] {
  const found: FoundTask[] = [];
  visit(root, (node) => {
    if (node.type !== "listItem" || typeof node.checked !== "boolean") return;
    const start = node.position!.start.offset!;
    const mark = /^(?:[-*+]|\d{1,9}[.)])[ \t]+\[/.exec(value.slice(start, start + 40));
    const first = node.children[0];
    if (mark) found.push({ index: found.length, text: first ? value.slice(first.position!.start.offset!, first.position!.end.offset!) : "", checked: node.checked, start, at: start + mark[0].length });
  });
  return found;
}

/** Ticks one item and leaves every other character alone. Null when the item is not in the text any more. */
export function tickTask(value: string, task: Task, checked: boolean) {
  const same = tasksIn(value).filter(({ text }) => text === task.text);
  const item = same.find(({ index }) => index === task.index) ?? (same.length === 1 ? same[0] : undefined);
  if (!item) return null;
  return item.checked === checked ? value : `${value.slice(0, item.at)}${checked ? "x" : " "}${value.slice(item.at + 1)}`;
}

export type { Nodes, Root };
