"use client";

import { useState } from "react";
import { Download, Ellipsis, File as FileIcon, FileSpreadsheet, FileText, LoaderCircle, RotateCw, Trash2, X } from "lucide-react";
import { sessionUpload } from "@/components/session/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/date-format";
import { pictureAddress } from "@/lib/markdown";

export type IssueAttachment = { id: string; fileName: string; contentType: string; size: number; uploadedById: string | null; uploaderName: string; createdAt: string; canDelete: boolean };
export type SentFile = { key: number; file: File; part: number; error: string };

export const attachable = ".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.md,.csv,.json,.docx,.xlsx";
export const mostFiles = 10;
const largest = 5 * 1024 * 1024;

export function fileSizeText(size: number) {
  if (size < 1024) return `${size} B`;
  const [value, unit] = size < 1024 * 1024 ? [size / 1024, "KB"] : [size / 1024 / 1024, "MB"];
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

let last = 0;
/** Sends files at once, one after another, and keeps each one that did not arrive with its reason. */
export function useSendFiles(issueId: string | undefined, count: number, arrived: () => Promise<void>) {
  const [sending, setSending] = useState<SentFile[]>([]);
  const change = (key: number, next: Partial<SentFile> | null) => setSending((all) => next ? all.map((item) => item.key === key ? { ...item, ...next } : item) : all.filter((item) => item.key !== key));

  async function send(items: SentFile[]) {
    let some = false;
    for (const { key, file } of items) {
      change(key, { part: 0, error: "" });
      const form = new FormData();
      form.append("file", file);
      try {
        const response = await sessionUpload(`/api/issues/${encodeURIComponent(issueId!)}/attachments`, form, (part) => change(key, { part }));
        const answer = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) throw new Error(answer.error ?? "The file could not be uploaded.");
        some = true;
        await arrived();
        change(key, null);
      } catch (cause) { change(key, { error: cause instanceof Error ? cause.message : "The file could not be uploaded." }); }
    }
    return some;
  }
  return {
    sending, drop: (key: number) => change(key, null), again: (item: SentFile) => void send([item]),
    add(files: File[]) {
      const waiting = sending.filter((item) => !item.error).length;
      const items = files.map((file, index) => ({
        key: ++last, file, part: 0,
        error: file.size > largest ? "This file is larger than 5 MB." : !file.size ? "This file is empty." : count + waiting + index >= mostFiles ? `An issue can have up to ${mostFiles} files. Delete one to add this one.` : "",
      }));
      setSending((all) => [...all, ...items]);
      void send(items.filter((item) => !item.error));
    },
  };
}

function FileMark({ file }: { file: Pick<IssueAttachment, "id" | "contentType" | "fileName"> }) {
  if (file.contentType.startsWith("image/")) return <img className="file-mark" src={pictureAddress(file.id)} alt="" loading="lazy" draggable={false} />;
  const Icon = /sheet|csv/.test(file.contentType) ? FileSpreadsheet : /pdf|text|word/.test(file.contentType) ? FileText : FileIcon;
  return <span className="file-mark" aria-hidden="true"><Icon /></span>;
}

/** The files of an issue. Pictures open here, every other file is downloaded. */
export function FileList({ files, sending, locked, busyId, onAgain, onDrop, onDownload, onDelete }: {
  files: IssueAttachment[]; sending: SentFile[]; locked: boolean; busyId: string | null;
  onAgain: (file: SentFile) => void; onDrop: (key: number) => void; onDownload: (file: IssueAttachment) => void; onDelete: (file: IssueAttachment) => void;
}) {
  const [shown, setShown] = useState<IssueAttachment | null>(null);
  const [open, setOpen] = useState(false);
  return <>
    <ul className="flat-list">
      {files.map((file) => {
        const picture = file.contentType.startsWith("image/");
        return <li key={file.id} className="flat-row file-row">
          <button type="button" className="row-main" aria-label={`${picture ? "Open" : "Download"} ${file.fileName}`} onClick={() => { if (picture) { setShown(file); setOpen(true); } else onDownload(file); }}>
            {busyId === file.id ? <span className="file-mark"><LoaderCircle data-loader="spin" aria-hidden="true" /></span> : <FileMark file={file} />}
            <span className="row-text"><span>{file.fileName}</span><small>{formatDateTime(file.createdAt)} · {file.uploaderName} · {fileSizeText(file.size)}</small></span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" data-hint="More actions" aria-label={`More for ${file.fileName}`}><Ellipsis /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onDownload(file)}><Download />Download</DropdownMenuItem>
              {file.canDelete && !locked && <DropdownMenuItem variant="destructive" onSelect={() => onDelete(file)}><Trash2 />Delete</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </li>;
      })}
      {sending.map((item) => <li key={item.key} className="flat-row file-row" data-failed={item.error ? "" : undefined}>
        <span className="file-mark">{item.error ? <FileIcon aria-hidden="true" /> : <LoaderCircle data-loader="spin" aria-hidden="true" />}</span>
        <span className="row-text"><span>{item.file.name}</span>{item.error ? <small role="alert">Not uploaded. {item.error}</small> : <small role="status">Uploading… {Math.round(item.part * 100)}%</small>}</span>
        {item.error && <><Button variant="outline" onClick={() => onAgain(item)}><RotateCw />Try again</Button><Button size="icon" variant="ghost" data-hint="Dismiss" aria-label={`Dismiss ${item.file.name}`} onClick={() => onDrop(item.key)}><X /></Button></>}
      </li>)}
    </ul>
    {!locked && files.length >= mostFiles && <p className="text-note">This issue has the most files it can have ({mostFiles}).</p>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="picture-large" aria-describedby={undefined}>
        <DialogTitle>{shown?.fileName}</DialogTitle>
        {shown && <a href={pictureAddress(shown.id)} target="_blank" rel="noreferrer" aria-label="Open the picture in a new tab"><img src={pictureAddress(shown.id)} alt={shown.fileName} /></a>}
      </DialogContent>
    </Dialog>
  </>;
}
