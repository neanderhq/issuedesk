"use client";

import { useState } from "react";
import { Pencil, X } from "lucide-react";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PictureFrame } from "./picture";

/** A picture while its text is being written: with its description and a way to take it out. */
export function WrittenPicture({ node, updateAttributes, deleteNode, selected, editor }: ReactNodeViewProps) {
  const { id, alt } = node.attrs as { id: string; alt: string };
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState(alt);
  const save = () => { updateAttributes({ alt: words.trim() }); setOpen(false); };
  return <NodeViewWrapper as="span" className="picture-node" data-selected={selected || undefined} data-drag-handle="">
    <PictureFrame id={id} alt={alt}>
      {editor.isEditable && <span className="picture-tools" contentEditable={false}>
        <Popover modal open={open} onOpenChange={(next) => { setWords(alt); setOpen(next); }}>
          <PopoverTrigger asChild><Button type="button" variant="outline" size="icon" aria-label={`Describe ${alt || "picture"}`}><Pencil /></Button></PopoverTrigger>
          <PopoverContent align="end" className="grid gap-3" onKeyDown={(event) => event.stopPropagation()}>
            <div className="form-field"><Label htmlFor={`${id}-words`}>What the picture shows</Label>
              <Input id={`${id}-words`} value={words} maxLength={300} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); save(); } }} />
              <p className="text-xs text-muted-foreground">For people who cannot see it, and for search.</p></div>
            <Button type="button" onClick={save}>Save</Button>
          </PopoverContent>
        </Popover>
        <Button type="button" variant="outline" size="icon" aria-label={`Remove ${alt || "picture"}`} onClick={() => { deleteNode(); editor.commands.focus(); }}><X /></Button>
      </span>}
    </PictureFrame>
  </NodeViewWrapper>;
}
