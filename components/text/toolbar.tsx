"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bold, Check, ChevronDown, Code, Ellipsis, Heading, Image as ImageIcon, Italic, Link as LinkIcon, List, ListChecks, ListOrdered, Minus, Paperclip, Quote, Redo2, SquareCode, Strikethrough, Table as TableIcon, Undo2, type LucideIcon } from "lucide-react";
import { Toolbar as Bar } from "radix-ui";
import type { Editor } from "@tiptap/core";
import { getMarkRange, posToDOMRect } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { safeLink } from "@/lib/markdown";
import { listState, toggleList } from "./checklist";
import { pictureTypes } from "./pictures";

type Choice = { key: string; label: string; run: () => void; on?: boolean; off?: boolean; keys?: string };
type Tool = Choice & { icon: LucideIcon; toggles?: boolean; menu?: Choice[] };

const apple = () => /Mac|iP(?:hone|ad|od)/.test(navigator.platform);
/** "Mod Shift 8" the way this computer writes it. */
const shortcut = (keys: string) => apple()
  ? keys.replace("Mod", "⌘").replace("Shift", "⇧").replace("Alt", "⌥").replaceAll(" ", "")
  : keys.replace("Mod", "Ctrl").replaceAll(" ", "+");

// What stays in sight when there is little room, most used first. The order on screen follows the groups.
const wanted = ["style", "bold", "bullets", "checklist", "picture", "attach", "italic", "link", "numbers", "strike", "code", "table", "quote", "code-block", "divider", "undo", "redo"];
const groupStarts = new Set(["bold", "bullets", "link", "undo"]);

const headings = ["Heading 1", "Heading 2", "Heading 3"] as const;

export function Toolbar({ editor, disabled, onPictures, onAttach }: { editor: Editor; disabled: boolean; onPictures?: (files: File[]) => void; onAttach?: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ width: 300, phone: false, apart: false });
  const [linking, setLinking] = useState<{ address: string; words: string; from: number; to: number; existing: boolean } | null>(null);
  // A choice from a menu goes on in the text. Closing it with Escape goes back to the button.
  const chosen = useRef(false);
  const asking = useRef(false);

  useLayoutEffect(() => {
    const element = bar.current!;
    const measure = () => {
      const phone = matchMedia("(max-width: 767px)").matches;
      setSize({ width: element.clientWidth, phone, apart: !phone && !element.closest("[data-compact]") });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const now = useEditorState({ editor, selector: ({ editor: from }) => {
    const can = from.can();
    const lists = listState(from);
    return {
      heading: from.isActive("heading") ? Number(from.getAttributes("heading").level) : 0,
      bold: from.isActive("bold"), italic: from.isActive("italic"), strike: from.isActive("strike"), code: from.isActive("code"), link: from.isActive("link"),
      codeBlock: from.isActive("codeBlock"), quote: from.isActive("blockquote"), table: from.isActive("table"), headRow: from.isActive("tableHeader"), ...lists,
      marks: can.toggleBold(), heads: can.toggleHeading({ level: 2 }) || can.setParagraph(), listing: can.toggleBulletList() || lists.bullet || lists.ordered || lists.checklist,
      canCode: can.toggleCodeBlock(), canQuote: can.toggleBlockquote(), canTable: can.insertTable() && !from.isActive("codeBlock") && !from.isActive("typed"), canLine: can.setHorizontalRule(),
      undo: can.undo(), redo: can.redo(),
    };
  } });

  useEffect(() => { asking.current = linking !== null; }, [linking]);

  const go = () => editor.chain().focus();
  function link() {
    const { state } = editor;
    const range = now.link ? getMarkRange(state.selection.$from, state.schema.marks.link) ?? getMarkRange(state.selection.$to, state.schema.marks.link) : undefined;
    const { from, to } = range ?? state.selection;
    setLinking({ address: range ? String(editor.getAttributes("link").href ?? "") : "", words: state.doc.textBetween(from, to, " "), from, to, existing: Boolean(range) });
  }
  const openLink = useRef(link);
  openLink.current = link;
  useLayoutEffect(() => {
    // Without selected words, these keys stay the search of the whole app.
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k") return;
      if (editor.state.selection.empty && !editor.isActive("link")) return;
      if (!editor.can().toggleBold()) return;
      event.preventDefault();
      event.stopPropagation();
      openLink.current();
    };
    const { dom } = editor.view;
    dom.addEventListener("keydown", keys);
    return () => dom.removeEventListener("keydown", keys);
  }, [editor]);

  const tools: Tool[] = [
    { key: "style", label: "Text style", icon: Heading, off: !now.heads, run: () => {}, menu: [
      { key: "text", label: "Normal text", on: !now.heading, keys: "Mod Alt 0", run: () => { go().setParagraph().run(); } },
      ...headings.map((name, index): Choice => ({ key: name, label: name, on: now.heading === index + 1, keys: `Mod Alt ${index + 1}`, run: () => { go().setHeading({ level: (index + 1) as 1 | 2 | 3 }).run(); } })),
    ] },
    { key: "bold", label: "Bold", icon: Bold, keys: "Mod B", toggles: true, on: now.bold, off: !now.marks, run: () => { go().toggleBold().run(); } },
    { key: "italic", label: "Italic", icon: Italic, keys: "Mod I", toggles: true, on: now.italic, off: !now.marks, run: () => { go().toggleItalic().run(); } },
    { key: "strike", label: "Strikethrough", icon: Strikethrough, keys: "Mod Shift S", toggles: true, on: now.strike, off: !now.marks, run: () => { go().toggleStrike().run(); } },
    { key: "code", label: "Code", icon: Code, keys: "Mod E", toggles: true, on: now.code, off: !now.marks, run: () => { go().toggleCode().run(); } },
    { key: "bullets", label: "Bullet list", icon: List, keys: "Mod Shift 8", toggles: true, on: now.bullet, off: !now.listing, run: () => { toggleList(editor, "bullet"); } },
    { key: "numbers", label: "Numbered list", icon: ListOrdered, keys: "Mod Shift 9", toggles: true, on: now.ordered, off: !now.listing, run: () => { toggleList(editor, "ordered"); } },
    { key: "checklist", label: "Checklist", icon: ListChecks, keys: "Mod Shift 7", toggles: true, on: now.checklist, off: !now.listing, run: () => { toggleList(editor, "checklist"); } },
    { key: "link", label: "Link", icon: LinkIcon, keys: "Mod K", toggles: true, on: now.link, off: !now.marks, run: link },
    ...(onPictures ? [{ key: "picture", label: "Picture", icon: ImageIcon, run: () => files.current?.click() }] : []),
    ...(onAttach ? [{ key: "attach", label: "Attach file", icon: Paperclip, run: onAttach }] : []),
    { key: "table", label: "Table", icon: TableIcon, off: !now.table && !now.canTable, on: now.table, run: () => {}, menu: now.table ? [
      { key: "row-above", label: "Add row above", off: now.headRow, run: () => { go().addRowBefore().run(); } },
      { key: "row-below", label: "Add row below", run: () => { go().addRowAfter().run(); } },
      { key: "column-left", label: "Add column left", run: () => { go().addColumnBefore().run(); } },
      { key: "column-right", label: "Add column right", run: () => { go().addColumnAfter().run(); } },
      { key: "row-delete", label: "Delete row", off: now.headRow, run: () => { go().deleteRow().run(); } },
      { key: "column-delete", label: "Delete column", run: () => { go().deleteColumn().run(); } },
      { key: "table-delete", label: "Delete table", run: () => { go().deleteTable().run(); } },
    ] : [{ key: "table-new", label: "Insert table", off: !now.canTable, run: () => { go().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); } }] },
    { key: "quote", label: "Quote", icon: Quote, keys: "Mod Shift B", toggles: true, on: now.quote, off: !now.canQuote, run: () => { go().toggleBlockquote().run(); } },
    { key: "code-block", label: "Code block", icon: SquareCode, keys: "Mod Alt C", toggles: true, on: now.codeBlock, off: !now.canCode, run: () => { go().toggleCodeBlock().run(); } },
    { key: "divider", label: "Divider", icon: Minus, off: !now.canLine, run: () => { go().setHorizontalRule().run(); } },
    { key: "undo", label: "Undo", icon: Undo2, keys: "Mod Z", off: !now.undo, run: () => { go().undo().run(); } },
    { key: "redo", label: "Redo", icon: Redo2, keys: "Mod Shift Z", off: !now.redo, run: () => { go().redo().run(); } },
  ];
  // As the stylesheet has them: a button with an arrow is wider, and the groups stand a little apart.
  const button = size.phone ? 46 : 38;
  const wide = (tool: Tool) => button + (tool.menu ? 12 : 0) + (size.apart && groupStarts.has(tool.key) ? 10 : 0);
  let room = size.width - 6;
  const near = new Set(tools.map((tool) => tool.key));
  if (tools.reduce((sum, tool) => sum + wide(tool), 0) > room) {
    near.clear();
    room -= button;
    for (const key of wanted) {
      const tool = tools.find((one) => one.key === key);
      if (!tool) continue;
      room -= wide(tool);
      if (room < 0) break;
      near.add(key);
    }
  }
  const shown = tools.filter((tool) => near.has(tool.key));
  const rest = tools.filter((tool) => !near.has(tool.key));

  const hint = (text: string, keys: string | undefined, button: ReactNode) => <Tooltip><TooltipTrigger asChild>{button}</TooltipTrigger><TooltipContent side="top" sideOffset={4}>{text}{keys && <kbd>{shortcut(keys)}</kbd>}</TooltipContent></Tooltip>;
  const row = (choice: Choice, icon?: ReactNode) => <DropdownMenuItem key={choice.key} disabled={choice.off} aria-current={choice.on || undefined} onSelect={() => { chosen.current = true; choice.run(); }}>{icon}<span className="flex-1">{choice.label}</span>{choice.keys && <kbd>{shortcut(choice.keys)}</kbd>}{choice.on && <Check aria-label="On" />}</DropdownMenuItem>;
  const list = (children: ReactNode) => <DropdownMenuContent align="start" className="toolbar-menu" onCloseAutoFocus={(event) => { if (!chosen.current) return; chosen.current = false; event.preventDefault(); if (!asking.current) editor.view.focus(); }}>{children}</DropdownMenuContent>;
  const keep = { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() };

  return <TooltipProvider delayDuration={300}>
    <Popover modal open={linking !== null} onOpenChange={(open) => { if (!open) setLinking(null); }}>
      {linking && <PopoverAnchor virtualRef={{ current: { getBoundingClientRect: () => posToDOMRect(editor.view, linking.from, linking.to) } }} />}
        <Bar.Root ref={bar} className="text-toolbar" aria-label="Formatting">
          {shown.map((tool) => <Fragment key={tool.key}>{tool.menu
            ? <DropdownMenu>{hint(tool.label, undefined, <Bar.Button asChild disabled={disabled || tool.off}><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="with-arrow" data-group={groupStarts.has(tool.key) || undefined} aria-label={tool.label} data-on={tool.key === "style" ? now.heading > 0 || undefined : tool.on || undefined} {...keep}><tool.icon /><ChevronDown /></Button></DropdownMenuTrigger></Bar.Button>)}{list(tool.menu.map((choice) => row(choice)))}</DropdownMenu>
            : hint(tool.label, tool.keys, <Bar.Button asChild disabled={disabled || tool.off}><Button type="button" variant="ghost" size="icon" data-group={groupStarts.has(tool.key) || undefined} aria-label={tool.label} aria-pressed={tool.toggles ? Boolean(tool.on) : undefined} data-on={tool.on || undefined} {...keep} onClick={tool.run}><tool.icon /></Button></Bar.Button>)}</Fragment>)}
          {rest.length > 0 && <DropdownMenu>{hint("More", undefined, <Bar.Button asChild disabled={disabled}><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label="More formatting" {...keep}><Ellipsis /></Button></DropdownMenuTrigger></Bar.Button>)}
            {list(rest.map((tool) => tool.menu && (tool.key === "style" || now.table)
              ? <DropdownMenuGroup key={tool.key}><DropdownMenuSeparator /><DropdownMenuLabel>{tool.label}</DropdownMenuLabel>{tool.menu.map((choice) => row(choice))}<DropdownMenuSeparator /></DropdownMenuGroup>
              : row(tool.menu ? { ...tool.menu[0], label: tool.label } : tool, <tool.icon aria-hidden="true" />)))}
          </DropdownMenu>}
        </Bar.Root>
      {linking && <LinkForm start={linking} onClose={() => setLinking(null)} editor={editor} />}
    </Popover>
    {onPictures && <input ref={files} type="file" hidden multiple accept={pictureTypes} aria-label="Choose pictures" onChange={(event) => { const picked = [...(event.target.files ?? [])]; event.target.value = ""; if (picked.length) onPictures(picked); }} />}
  </TooltipProvider>;
}

/** "example.com" is meant as an address on the web, "me@example.com" as one for mail. */
function wholeAddress(typed: string) {
  const text = typed.trim();
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(text)) return safeLink(`mailto:${text}`) && `mailto:${text}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^\s/:]+\.[a-z]{2,}:\d+/i.test(text)) return safeLink(text) && text;
  return /^[^\s/]+\.[^\s/]{2,}(?:[/?#:]\S*)?$/.test(text) && safeLink(`https://${text}`) ? `https://${text}` : null;
}

function LinkForm({ start, editor, onClose }: { start: { address: string; words: string; from: number; to: number; existing: boolean }; editor: Editor; onClose: () => void }) {
  const [address, setAddress] = useState(start.address);
  const [words, setWords] = useState(start.words);
  const [wrong, setWrong] = useState(false);
  const range = { from: start.from, to: start.to };
  function save() {
    const href = wholeAddress(address);
    if (!href) { setWrong(true); return; }
    onClose();
    // The words keep their own formatting when only the address changes.
    if (words === start.words && start.from !== start.to) editor.chain().focus().setTextSelection(range).setLink({ href }).setTextSelection(range.to).run();
    else { const text = words.trim() || address.trim(); editor.chain().focus().insertContentAt(range, { type: "text", text, marks: [{ type: "link", attrs: { href } }] }, { applyInputRules: false }).setTextSelection(range.from + text.length).unsetMark("link").run(); }
  }
  const enter = (event: { key: string; preventDefault: () => void }) => { if (event.key === "Enter") { event.preventDefault(); save(); } };
  return <PopoverContent align="start" className="grid gap-3" aria-label="Link" onCloseAutoFocus={(event) => { event.preventDefault(); editor.commands.focus(); }}>
    <div className="form-field"><Label htmlFor="link-address">Address</Label>
      <Input id="link-address" autoFocus inputMode="url" autoComplete="off" placeholder="https://" value={address} aria-invalid={wrong || undefined} aria-describedby={wrong ? "link-problem" : undefined} onChange={(event) => { setAddress(event.target.value); setWrong(false); }} onKeyDown={enter} />
      {wrong && <p id="link-problem" role="alert" className="text-xs text-destructive">Enter a web address, such as https://example.com.</p>}</div>
    <div className="form-field"><Label htmlFor="link-words">Text</Label><Input id="link-words" autoComplete="off" value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={enter} /></div>
    <div className="flex flex-wrap justify-end gap-2">
      {start.existing && <Button type="button" variant="outline" onClick={() => { onClose(); editor.chain().focus().setTextSelection(range).unsetLink().setTextSelection(range.to).run(); }}>Remove link</Button>}
      <Button type="button" onClick={save}>{start.existing ? "Save link" : "Add link"}</Button>
    </div>
  </PopoverContent>;
}
