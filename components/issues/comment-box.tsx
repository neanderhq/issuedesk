"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Send } from "lucide-react";
import { InitialsAvatar } from "@/components/initials-avatar";
import type { IssueMember } from "@/components/issues/issue-api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  value: string; onChange: (value: string) => void; members: IssueMember[]; disabled: boolean; saving: boolean; error: string;
  /** Answers true when the comment is posted. */
  onPost: (mentionedUserIds: string[]) => Promise<boolean>;
};

/** Writes a comment. @ opens the list of people, which works with the arrow keys, Enter and Escape. */
export function CommentBox({ value, onChange, members, disabled, saving, error, onPost }: Props) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [picked, setPicked] = useState<IssueMember[]>([]);
  const [typing, setTyping] = useState<{ start: number; end: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  // Where to go on writing, once the box shows the new text.
  const [caret, setCaret] = useState<{ at: number } | null>(null);
  useEffect(() => {
    if (!caret) return;
    box.current?.focus();
    box.current?.setSelectionRange(caret.at, caret.at);
  }, [caret]);

  const people = typing ? members.filter((member) => member.active && member.name.toLowerCase().includes(typing.query.toLowerCase())) : [];
  const current = Math.min(active, people.length - 1);
  // A picked person whose name was taken out again is not meant any more.
  const meant = picked.filter((member) => value.toLowerCase().includes(`@${member.name.toLowerCase()}`));

  function change(text: string, end: number) {
    onChange(text);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, end));
    setTyping(match ? { start: end - match[1].length - 1, end, query: match[1] } : null);
    setActive(0);
  }
  function pick(member: IssueMember) {
    if (!typing) return;
    const before = `${value.slice(0, typing.start)}@${member.name} `;
    setCaret({ at: before.length });
    onChange(before + value.slice(typing.end).replace(/^ /, ""));
    setPicked((all) => all.some((item) => item.id === member.id) ? all : [...all, member]);
    setTyping(null);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); void post(true); return; }
    if (!people.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") setActive((current + (event.key === "ArrowDown" ? 1 : people.length - 1)) % people.length);
    else if (event.key === "Enter" || event.key === "Tab") pick(people[current]);
    else if (event.key === "Escape") setTyping(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  async function post(byKeyboard: boolean) {
    if (disabled || saving || !value.trim()) return;
    if (!await onPost(meant.map((member) => member.id))) return;
    setPicked([]); setTyping(null);
    // Back to the box for the next one. A tap does not open the phone's keyboard again.
    if (byKeyboard) setCaret({ at: 0 });
  }

  return <div className="relative grid gap-2">
    <Textarea ref={box} aria-label="Write a comment" value={value} disabled={disabled || saving} placeholder="Leave a comment… Use @ to mention a teammate" className="min-h-20 [overflow-wrap:anywhere]"
      aria-autocomplete="list" aria-controls={people.length ? `${id}-people` : undefined} aria-activedescendant={people.length ? `${id}-${current}` : undefined}
      onChange={(event) => change(event.target.value, event.target.selectionStart)} onKeyDown={onKeyDown} onBlur={() => setTyping(null)} />
    {people.length > 0 && <div id={`${id}-people`} role="listbox" aria-label="People to mention" className="absolute bottom-full left-0 z-10 mb-1 max-h-40 w-full overflow-auto rounded-lg border bg-popover p-1 shadow-md">
      {people.map((member, index) => <button key={member.id} id={`${id}-${index}`} type="button" role="option" aria-selected={index === current} tabIndex={-1} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm [overflow-wrap:anywhere] aria-selected:bg-accent max-md:min-h-11"
        ref={(element) => { if (index === current) element?.scrollIntoView({ block: "nearest" }); }}
        onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(member)}><InitialsAvatar id={member.id} name={member.name} size="tiny" /><span>{member.name}</span></button>)}
    </div>}
    <Button disabled={disabled || saving || !value.trim()} onClick={(event) => void post(event.detail === 0)}><Send />{saving ? "Posting…" : "Post comment"}</Button>
    {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
    {meant.length > 0 && <p className="text-xs text-muted-foreground">Mentioning {meant.length} teammate{meant.length === 1 ? "" : "s"}.</p>}
  </div>;
}
