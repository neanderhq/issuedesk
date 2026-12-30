"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import type { IssueMember } from "@/components/issues/issue-api";
import { InitialsAvatar } from "@/components/initials-avatar";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { Button } from "@/components/ui/button";
import { wordsOf } from "@/lib/markdown";

type Props = {
  issueId: string; value: string; onChange: (value: string) => void; me: IssueMember | undefined; members: IssueMember[]; disabled: boolean; saving: boolean; error: string;
  /** Answers true when the comment is posted. */
  onPost: (mentionedUserIds: string[]) => Promise<boolean>;
  /** Files that are no pictures belong to the issue. */
  onFiles?: (files: File[]) => void;
};

/** Writes a comment. @ opens the list of people, which works with the arrow keys, Enter and Escape. */
export function CommentBox({ issueId, value, onChange, me, members, disabled, saving, error, onPost, onFiles }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<IssueMember[]>([]);
  const [posted, setPosted] = useState(0);
  const problem = useTextProblem(value);
  const words = picked.length ? wordsOf(value).toLowerCase() : "";
  // A picked person whose name was taken out again is not meant any more.
  const meant = picked.filter((member) => words.includes(`@${member.name.toLowerCase()}`));

  async function post(byKeyboard: boolean) {
    if (disabled || saving || problem || !value.trim()) return;
    if (!await onPost(meant.map((member) => member.id))) return;
    setPicked([]);
    // A tap does not open the phone's keyboard again.
    if (byKeyboard) setPosted((times) => times + 1);
  }
  // Back to the box for the next one, once it is no longer locked. A frame later is too early on a slow computer.
  useEffect(() => { if (posted) box.current?.querySelector<HTMLElement>("[role=textbox]")?.focus(); }, [posted]);

  return <div ref={box} className="comment-box" data-filled={value ? "" : undefined}
    // With its toolbar and button it is taller than the line it was.
    onFocus={(event) => { const element = event.currentTarget; setTimeout(() => element.scrollIntoView({ block: "nearest" }), 250); }}>
    {me && <InitialsAvatar id={me.id} name={me.name} size="small" />}
    <TextEditor compact label="Write a comment" value={value} onChange={onChange} disabled={disabled || saving} placeholder="Add a comment…" pictures={issueId} onFiles={onFiles}
      members={members} onMention={(member) => setPicked((all) => all.some((item) => item.id === member.id) ? all : [...all, member])} onSubmit={() => void post(true)} />
    <Button disabled={disabled || saving || Boolean(problem) || !value.trim()} title={problem?.text} onClick={(event) => void post(event.detail === 0)}><Send />{saving ? "Posting…" : problem?.wait ? "Uploading picture…" : "Post comment"}</Button>
    {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
    {meant.length > 0 && <p className="text-xs text-muted-foreground">Mentioning {meant.length} teammate{meant.length === 1 ? "" : "s"}.</p>}
  </div>;
}
