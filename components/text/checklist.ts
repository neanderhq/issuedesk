import { Extension, type Editor, type NodeViewRenderer } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";

/** An item of a list. With a box, the box can be ticked with a click, a tap or the space key. */
export const itemView: NodeViewRenderer = ({ node, getPos, editor }) => {
  const dom = document.createElement("li");
  const contentDOM = document.createElement("div");
  const box = document.createElement("button");
  box.type = "button";
  box.className = "task-box";
  box.contentEditable = "false";
  box.setAttribute("role", "checkbox");
  // It must not take the focus from the text, or a phone closes its keyboard.
  box.addEventListener("mousedown", (event) => event.preventDefault());
  box.addEventListener("click", () => {
    const at = getPos();
    if (!editor.isEditable || at === undefined) return;
    const item = editor.state.doc.nodeAt(at);
    if (item?.type.name === "listItem") editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...item.attrs, checked: !item.attrs.checked }));
  });
  let shown = node;
  const show = () => {
    const { checked } = shown.attrs;
    if (checked === null) { box.remove(); delete dom.dataset.task; }
    else {
      if (!box.isConnected || box.parentNode !== dom) dom.prepend(box);
      dom.dataset.task = checked ? "done" : "open";
      box.setAttribute("aria-checked", String(checked));
      box.setAttribute("aria-label", shown.firstChild?.textContent || "Checklist item");
    }
  };
  dom.append(contentDOM);
  show();
  return {
    dom, contentDOM,
    update(next) { if (next.type !== shown.type) return false; shown = next; show(); return true; },
    stopEvent: (event) => event.target === box,
    ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
  };
};

export function listState(editor: Editor) {
  const { selection, doc } = editor.state;
  // With everything selected, the first line decides.
  const $from = selection.$from.depth ? selection.$from : Selection.atStart(doc).$from;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name !== "listItem") continue;
    return { checklist: node.attrs.checked !== null, bullet: node.attrs.checked === null && $from.node(depth - 1).type.name === "bulletList", ordered: node.attrs.checked === null && $from.node(depth - 1).type.name === "orderedList" };
  }
  return { checklist: false, bullet: false, ordered: false };
}

/** Gives the chosen items a box, or takes it away. */
function setBoxes(editor: Editor, checked: false | null) {
  return editor.chain().focus().command(({ tr }) => {
    const { from, to } = tr.selection;
    const inside: number[] = [];
    tr.doc.nodesBetween(from, to, (node, at) => {
      if (node.type.name !== "listItem") return;
      // The item around a nested list is not chosen itself.
      const words = at + 1 + (node.firstChild?.nodeSize ?? 0);
      if (from <= words) inside.push(at);
    });
    for (const at of inside) { const node = tr.doc.nodeAt(at)!; if ((node.attrs.checked === null) !== (checked === null)) tr.setNodeMarkup(at, undefined, { ...node.attrs, checked }); }
    return true;
  });
}

export function toggleList(editor: Editor, kind: "bullet" | "ordered" | "checklist") {
  const now = listState(editor);
  if (kind === "checklist") {
    if (now.checklist) return editor.chain().focus().liftListItem("listItem").run();
    if (!now.bullet) editor.chain().focus().toggleBulletList().run();
    return setBoxes(editor, false).run();
  }
  if (now.checklist) setBoxes(editor, null).run();
  const already = listState(editor);
  if (now.checklist && already[kind]) return true;
  return kind === "bullet" ? editor.chain().focus().toggleBulletList().run() : editor.chain().focus().toggleOrderedList().run();
}

const tick = (editor: Editor) => {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === "listItem" && node.attrs.checked !== null) return editor.commands.command(({ tr }) => { tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, checked: !node.attrs.checked }); return true; });
  }
  return false;
};

export const checklistKeys = Extension.create({
  name: "checklistKeys", priority: 200,
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-7": () => toggleList(this.editor, "checklist"),
      "Mod-Shift-8": () => toggleList(this.editor, "bullet"),
      "Mod-Shift-9": () => toggleList(this.editor, "ordered"),
      "Mod-Enter": () => tick(this.editor),
      // The next item starts without a tick.
      Enter: () => {
        const { $from, empty } = this.editor.state.selection;
        const item = $from.depth > 1 ? $from.node(-1) : null;
        return Boolean(empty && item?.type.name === "listItem" && item.attrs.checked && $from.parent.content.size && this.editor.commands.splitListItem("listItem", { checked: false }));
      },
    };
  },
});
