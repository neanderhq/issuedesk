"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { getSchema, type Editor } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import { InitialsAvatar } from "@/components/initials-avatar";
import type { IssueMember } from "@/components/issues/issue-api";
import { pictureAddress } from "@/lib/markdown";
import { OpenText, toEditor } from "./document";
import { checklistKeys } from "./checklist";
import { PictureNode, textExtensions } from "./extensions";
import { cleanPasted, isFromCodeEditor } from "./paste";
import { WrittenPicture } from "./written-picture";
import { addPicture, pictureProblem, useAddedPictures } from "./pictures";
import { Toolbar } from "./toolbar";

export type WriterProps = {
  id?: string; label: string; value: string; onChange: (value: string) => void;
  disabled?: boolean; placeholder?: string; describedBy?: string; invalid?: boolean;
  /** People that @ offers. Without it, @ is only a letter. */
  members?: IssueMember[]; onMention?: (member: IssueMember) => void;
  /** ⌘ or Ctrl + Enter. Without it, the keys tick the item of a checklist. */
  onSubmit?: () => void;
  /** The issue that added pictures belong to: null while it does not exist yet, undefined where a text cannot hold pictures. */
  pictures?: string | null;
  /** Small: the toolbar stands under the text and only while somebody writes. */
  compact?: boolean;
  /** Without a frame: the text stands on the page as it does while reading, and the toolbar floats below it. */
  flat?: boolean;
  /** Takes files that are no pictures, and offers to choose some. */
  onFiles?: (files: File[]) => void; onAttach?: () => void;
};
export type Start = RefObject<{ focus: boolean; caret: number | null; /** Where the text was pressed, from the top left corner of its words. */ point?: { left: number; top: number } | null; /** Something was typed before the editor was there. */ typed?: boolean }>;

const schema = getSchema(textExtensions);
const parseHtml = (html: string) => new DOMParser().parseFromString(html, "text/html");
const extensions = (placeholder: string) => [
  ...textExtensions.filter((extension) => extension !== PictureNode),
  PictureNode.extend({ addNodeView: () => ReactNodeViewRenderer(WrittenPicture, { as: "span", className: "written-picture" }) }),
  checklistKeys,
  Placeholder.configure({ placeholder, showOnlyWhenEditable: false }),
];

/** Puts pictures into the text, each on a line of its own, and starts sending them. */
export function placePictures(editor: Editor, files: File[], issueId: string | null | undefined, refuse: (message: string) => void, at?: number, onFiles?: (files: File[]) => void) {
  const others = onFiles ? files.filter((file) => !file.type.startsWith("image/")) : [];
  if (others.length) { onFiles!(others); files = files.filter((file) => !others.includes(file)); if (!files.length) return; }
  if (issueId === undefined) { refuse("Pictures can be added to issues and comments."); return; }
  const problems = files.map(pictureProblem).filter(Boolean);
  const good = files.filter((file) => !pictureProblem(file));
  if (problems.length) refuse(problems.join(" "));
  if (!good.length) return;
  const nodes = good.map((file) => {
    const { id, name } = addPicture(file, issueId);
    const alt = /^(?:image|picture)\.\w+$/i.test(name) ? "Picture" : name.replace(/\.\w+$/, "").replace(/[[\]\\]/g, "");
    return { type: "picture", attrs: { id, alt } };
  });
  const { doc, selection } = editor.state;
  const $at = at === undefined ? selection.$from : doc.resolve(at);
  if ($at.depth && $at.node(-1)?.type.spec.tableRole) { editor.chain().focus().insertContentAt($at.pos, nodes).run(); return; }
  const lines = nodes.map((node) => ({ type: "paragraph", content: [node] }));
  // A dropped picture never cuts a word in two.
  const between = at !== undefined && $at.depth && $at.parent.content.size ? ($at.parentOffset ? $at.after() : $at.before()) : null;
  const range = between ?? (!$at.parent.isTextblock ? $at.pos : $at.parent.type.spec.code ? $at.after() : $at.parent.content.size ? ($at.parentOffset === $at.parent.content.size ? $at.after() : $at.pos) : { from: $at.before(), to: $at.after() });
  editor.chain().focus().insertContentAt(range, [...lines, { type: "paragraph" }]).run();
}

const typedName = /(?:^|\s)@([^\s@]*)$/;
type Typing = { from: number; to: number; query: string };
/** The name that is being typed after an @, if there is one right before the caret. */
function nameBefore(selection: Selection): Typing | null {
  const { $from, from, empty } = selection;
  if (!empty || $from.parent.type.spec.code) return null;
  const match = typedName.exec($from.parent.textBetween(0, $from.parentOffset, undefined, (leaf) => leaf.type.name === "hardBreak" ? "\n" : "\ufffc"));
  return match && { from: from - match[1].length - 1, to: from, query: match[1] };
}

export default function Writer({ id, label, value, onChange, disabled = false, placeholder = "", describedBy, invalid, members, onMention, onSubmit, pictures, compact, onFiles, onAttach, start }: WriterProps & { start: Start }) {
  const listId = `${id ?? label.replace(/\W+/g, "-")}-people`;
  const [said, setSaid] = useState({ text: "", count: 0 });
  const say = (text: string) => setSaid(({ count }) => ({ text, count: count + 1 }));
  const [problem, setProblem] = useState("");
  const [typing, setTyping] = useState<Typing | null>(null);
  const [active, setActive] = useState(0);
  const people = typing && members ? members.filter((member) => member.active && member.name.toLowerCase().includes(typing.query.toLowerCase())) : [];
  const current = Math.min(active, people.length - 1);

  // The text as it was opened, to write back only what changes.
  const [first] = useState(() => { const doc = schema.nodeFromJSON(toEditor(value)); return doc; });
  const opened = useRef<{ text: OpenText; written: string } | null>(null);
  const refuse = (message: string) => { say(message); setProblem(message); };
  const latest = useRef({ onChange, onSubmit, onFiles, pictures, people, current, pick: (_: IssueMember) => {}, refuse });

  const editorProps = useMemo(() => {
    const add = (view: EditorView, files: File[], at?: number) => placePictures((view.dom as unknown as { editor: Editor }).editor, files, latest.current.pictures, latest.current.refuse, at, latest.current.onFiles);
    return {
      attributes: {
        ...(id ? { id } : {}), class: "formatted writing", role: "textbox", "aria-multiline": "true", "aria-label": label,
        ...(describedBy ? { "aria-describedby": describedBy } : {}), ...(invalid ? { "aria-invalid": "true" } : {}), ...(disabled ? { "aria-disabled": "true" } : {}),
        ...(members ? { "aria-autocomplete": "list" } : {}), ...(people.length ? { "aria-controls": listId, "aria-activedescendant": `${listId}-${current}` } : {}),
      },
      handleKeyDown(view: EditorView, event: KeyboardEvent) {
        if (event.isComposing) return false;
        const { people: shown, current: at, pick, onSubmit: submit } = latest.current;
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && submit) { event.preventDefault(); submit(); return true; }
        if (!shown.length || event.metaKey || event.ctrlKey || event.altKey) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") setActive((at + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
        else if (event.key === "Enter" || event.key === "Tab") pick(shown[at]);
        else return false;
        event.preventDefault();
        event.stopPropagation();
        return true;
      },
      transformPastedHTML: (html: string) => cleanPasted(html, parseHtml, (file) => {
        const issue = latest.current.pictures;
        if (issue === undefined || pictureProblem(file)) return null;
        return pictureAddress(addPicture(file, issue).id);
      }, location.origin),
      clipboardTextParser(text: string, _: unknown, plain: boolean, view: EditorView) {
        // Only parts made with the editor's own schema fit into its text.
        const slice = (json: ReturnType<typeof toEditor>) => Slice.maxOpen(view.state.schema.nodeFromJSON(json).content);
        if (!plain) return slice(toEditor(text));
        // Without formatting: every sign stays what it is.
        const lines = text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((part) => ({ type: "paragraph", content: part.split("\n").flatMap((line, index) => [...(index ? [{ type: "hardBreak" }] : []), ...(line ? [{ type: "text", text: line }] : [])]) }));
        return slice({ type: "doc", content: lines });
      },
      handlePaste(view: EditorView, event: ClipboardEvent) {
        const data = event.clipboardData;
        const files = [...(data?.files ?? [])];
        // Word and spreadsheets add a picture of the text that was copied. The text is meant.
        if (files.length && !data?.getData("text/plain").trim()) { add(view, files); return true; }
        if (isFromCodeEditor(data) && data!.getData("text/plain")) { view.pasteText(data!.getData("text/plain")); return true; }
        return false;
      },
      handleDrop(view: EditorView, event: DragEvent, _: Slice, moved: unknown) {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (moved || !files.length) return false;
        event.preventDefault();
        add(view, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    };
    // The list of people changes what the box says about itself.
  }, [id, label, describedBy, invalid, disabled, members, listId, people.length, current]);

  const editor = useEditor({
    extensions: useMemo(() => extensions(placeholder), [placeholder]),
    content: useMemo(() => first.toJSON(), [first]),
    editable: !disabled,
    immediatelyRender: true, shouldRerenderOnTransaction: false,
    injectCSS: false,
    editorProps,
    onUpdate({ editor: from }) {
      const text = opened.current!.text.write(from.state.doc);
      if (text === opened.current!.written) return;
      opened.current!.written = text;
      setProblem("");
      latest.current.onChange(text);
    },
    onTransaction({ editor: from, transaction }) {
      if (!members || (!transaction.docChanged && !transaction.selectionSet)) return;
      const { selection } = from.state;
      if (transaction.docChanged) setActive(0);
      // The browser also reports the caret where it already is.
      setTyping((last) => transaction.docChanged ? nameBefore(selection) : last && selection.empty && selection.from === last.to ? last : null);
    },
    onBlur: () => setTyping(null),
  }, []);
  if (!opened.current) opened.current = { text: new OpenText(value, editor.state.doc), written: value };

  const added = useAddedPictures();
  const states = useRef(new Map<string, string>());
  useEffect(() => {
    if (!added.size) return;
    const own = new Map<string, string>();
    editor.state.doc.descendants((node) => { if (node.type.name === "picture") own.set(node.attrs.id, node.attrs.alt || "Picture"); });
    for (const [id, name] of own) {
      const picture = added.get(id);
      if (!picture || states.current.get(id) === picture.state) continue;
      states.current.set(id, picture.state);
      if (picture.state === "sent") say(`${name} is uploaded.`);
      if (picture.state === "failed") say(`${name} is not uploaded. ${picture.error}`);
    }
  }, [added]);

  function pick(member: IssueMember) {
    if (!typing) return;
    const after = editor.state.doc.textBetween(typing.to, Math.min(typing.to + 1, editor.state.selection.$from.end()));
    editor.chain().focus().insertContentAt({ from: typing.from, to: typing.to }, after === " " ? `@${member.name}` : `@${member.name} `, { applyInputRules: false }).run();
    if (after === " ") editor.commands.setTextSelection(editor.state.selection.to + 1);
    setTyping(null);
    onMention?.(member);
  }
  useEffect(() => { latest.current = { onChange, onSubmit, onFiles, pictures, people, current, pick, refuse }; });

  useEffect(() => { editor.setEditable(!disabled, false); }, [editor, disabled]);

  // A template was applied, a comment was posted, somebody else's text came in: the box shows it.
  useEffect(() => {
    if (value === opened.current!.written) return;
    editor.chain().setMeta("addToHistory", false).setContent(toEditor(value), { emitUpdate: false }).run();
    opened.current = { text: new OpenText(value, editor.state.doc), written: value };
    setProblem("");
  }, [editor, value]);

  useLayoutEffect(() => {
    if (!start.current.focus) return;
    // The letters that were typed while the editor was on its way are there. Writing goes on behind them,
    // and without a pause: a letter typed right now must not get lost.
    const { caret, point } = start.current;
    const { doc, tr } = editor.state;
    const corner = editor.view.dom.getBoundingClientRect(), space = getComputedStyle(editor.view.dom);
    const pressed = point && editor.view.posAtCoords({ left: corner.left + parseFloat(space.paddingLeft) + point.left, top: corner.top + parseFloat(space.paddingTop) + point.top });
    const end = caret === null || caret >= value.length;
    editor.view.dispatch(tr.setSelection(pressed ? Selection.near(doc.resolve(pressed.pos)) : end ? Selection.atEnd(doc) : Selection.near(doc.resolve(Math.min(caret + 1, doc.content.size)))).setMeta("addToHistory", false));
    editor.view.focus();
    // Only for letters typed on the way: a text that merely ends with a name was not asked about.
    if (members && start.current.typed) setTyping(nameBefore(editor.state.selection));
    // Only once, when the editor takes over.
  }, [editor]);

  const addFiles = (files: File[]) => placePictures(editor, files, pictures, refuse, undefined, onFiles);
  const bar = <Toolbar editor={editor} disabled={disabled} onPictures={pictures === undefined ? undefined : addFiles} onAttach={onAttach} />;
  return <>
    {!compact && bar}
    {/* A window that keeps itself open on Escape has marked the key as used, and the editor passes over such keys. */}
    <div className="writing-area" onKeyDownCapture={(event) => { if (event.key !== "Escape" || !people.length || event.nativeEvent.isComposing) return; event.preventDefault(); event.stopPropagation(); setTyping(null); }}><EditorContent editor={editor} /></div>
    {compact && bar}
    {people.length > 0 && <div id={listId} role="listbox" aria-label="People to mention" className="people-list">
      {people.map((member, index) => <button key={member.id} id={`${listId}-${index}`} type="button" role="option" aria-selected={index === current} tabIndex={-1} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm [overflow-wrap:anywhere] aria-selected:bg-accent max-md:min-h-11"
        ref={(element) => { if (index === current) element?.scrollIntoView({ block: "nearest" }); }}
        onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(member)}><InitialsAvatar id={member.id} name={member.name} size="tiny" /><span>{member.name}</span></button>)}
    </div>}
    {problem && <p className="writing-problem">{problem}</p>}
    <span className="sr-only" aria-live="polite"><span key={said.count}>{said.text}</span></span>
  </>;
}
