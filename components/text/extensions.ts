import { InputRule, mergeAttributes, Node, wrappingInputRule } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { pictureAddress, pictureId, safeLink } from "@/lib/markdown";
import { itemView } from "./checklist";

const align = {
  align: {
    default: null,
    parseHTML: (cell: HTMLElement) => { const side = cell.style.textAlign || cell.getAttribute("align"); return side === "center" || side === "right" ? side : null; },
    renderHTML: ({ align: side }: Record<string, unknown>) => side ? { style: `text-align: ${side}` } : {},
  },
};
const spread = { spread: { default: false, rendered: false } };

/** What a part looks like that the editor has no form for. It stays as it was typed. */
export const Typed = Node.create({
  name: "typed", group: "block", content: "text*", marks: "", code: true, defining: true,
  parseHTML: () => [{ tag: "pre[data-typed]", preserveWhitespace: "full", priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ["pre", mergeAttributes(HTMLAttributes, { "data-typed": "" }), 0],
});
export const TypedInline = Node.create({
  name: "typedInline", group: "inline", inline: true, atom: true,
  addAttributes: () => ({ source: { default: "", parseHTML: (element) => element.textContent, rendered: false } }),
  parseHTML: () => [{ tag: "span[data-typed]" }],
  renderHTML: ({ node }) => ["span", { "data-typed": "" }, node.attrs.source],
  renderText: ({ node }) => node.attrs.source,
});

/** A picture among the words. It keeps the number of its file, never an address from somewhere else. */
export const PictureNode = Node.create({
  name: "picture", group: "inline", inline: true, draggable: true,
  addAttributes: () => ({
    id: { default: null, rendered: false, parseHTML: (element) => pictureId(element.getAttribute("src") ?? "") },
    alt: { default: "" },
    title: { default: null },
  }),
  parseHTML: () => [{ tag: "img[src]", getAttrs: (element) => pictureId(element.getAttribute("src") ?? "") ? null : false }],
  renderHTML: ({ node, HTMLAttributes }) => ["img", mergeAttributes(HTMLAttributes, { src: pictureAddress(node.attrs.id) })],
  renderText: ({ node }) => node.attrs.alt || "Picture",
});

/** One kind of item for every list. With a box it belongs to a checklist: null has none, false and true are its two states. */
export const Item = ListItem.extend({
  addAttributes: () => ({
    checked: {
      default: null,
      parseHTML: (item) => {
        const state = item.getAttribute("data-checked") ?? item.getAttribute("aria-checked");
        if (state) return state === "true";
        const box = item.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > label input[type=checkbox], :scope > p:first-child > input[type=checkbox]");
        return box ? box.hasAttribute("checked") : null;
      },
      renderHTML: ({ checked }) => checked === null ? {} : { "data-checked": String(checked), "data-task": checked ? "done" : "open" },
    },
  }),
  addNodeView: () => itemView,
  addInputRules() {
    const type = this.type;
    const marks = /^\s*\[([ xX]?)\]\s$/;
    return [
      // In a list the item gets a box. Anywhere else a checklist starts.
      new InputRule({ find: marks, handler: ({ state, range, match }) => {
        const { $from } = state.selection;
        if ($from.depth < 2 || $from.node(-1).type !== type || $from.index(-1) !== 0) return null;
        state.tr.delete(range.from, range.to).setNodeMarkup($from.before(-1), undefined, { checked: match[1].toLowerCase() === "x" });
      } }),
      wrappingInputRule({ find: marks, type, getAttributes: (match) => ({ checked: match[1].toLowerCase() === "x" }) }),
    ];
  },
});

/** Everything a text can hold. Used by the editor and by the tests of what it saves. */
export const textExtensions = [
  StarterKit.configure({
    code: false, bulletList: false, orderedList: false, listItem: false, underline: false,
    link: {
      openOnClick: false, defaultProtocol: "https", markdownLinks: true,
      HTMLAttributes: { target: null, rel: null, class: null },
      isAllowedUri: (address) => safeLink(address) !== null,
      // The same addresses that become links while reading. A file name such as notes.md is not one.
      shouldAutoLink: (address) => /^(?:https?:\/\/|www\.)/i.test(address) || (/^(?:mailto:)?[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/i.test(address)),
    },
  }),
  Code.extend({ excludes: "" }),
  BulletList.extend({ addAttributes: () => spread }),
  OrderedList.extend({ addAttributes() { return { ...this.parent?.(), ...spread }; } }),
  Item,
  Table.configure({ resizable: false }), TableRow,
  // A cell of a Markdown table is one line of text, with breaks in it.
  TableHeader.extend({ content: "paragraph+", addAttributes() { return { ...this.parent?.(), ...align }; } }),
  TableCell.extend({ content: "paragraph+", addAttributes() { return { ...this.parent?.(), ...align }; } }),
  Typed, TypedInline, PictureNode,
];
