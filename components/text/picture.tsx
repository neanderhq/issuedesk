"use client";

import { useState, type ReactNode } from "react";
import { ImageOff, LoaderCircle, RotateCw } from "lucide-react";
import { sessionFetch } from "@/components/session/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { pictureAddress } from "@/lib/markdown";
import { sendPicture, useAddedPictures, useDeletedPicture } from "./pictures";

/** The picture itself, or why it is not there. Also used while writing, where `children` are its controls. */
export function PictureFrame({ id, alt, onOpen, children }: { id: string; alt: string; onOpen?: () => void; children?: ReactNode }) {
  const added = useAddedPictures().get(id);
  const [loaded, setLoaded] = useState(false);
  const [problem, setMissing] = useState<"" | "gone" | "failed">("");
  const missing = useDeletedPicture(id) ? "gone" : problem;
  const [attempt, setAttempt] = useState(0);
  const name = alt || "Picture";

  async function ask() {
    const answer = await sessionFetch(pictureAddress(id)).catch(() => null);
    if (answer?.ok && !attempt) setAttempt(1);
    else setMissing(answer?.status === 404 ? "gone" : "failed");
  }

  if (missing) return <span className="picture-missing" role="img" aria-label={missing === "gone" ? `${name}: this picture is not available` : undefined}>
    <ImageOff aria-hidden="true" /><span><strong>{name}</strong>{missing === "gone" ? "This picture is not available." : "This picture could not be loaded."}</span>
    {missing === "failed" && <Button type="button" variant="outline" onClick={() => { setAttempt((value) => value + 1); setMissing(""); }}><RotateCw />Try again</Button>}
  </span>;
  const image = <img key={attempt} src={added?.show ?? pictureAddress(id)} alt={alt} data-picture={id} data-loaded={loaded || undefined} draggable={false} onLoad={() => setLoaded(true)} onError={() => void ask()} />;
  return <span className="picture-frame" data-state={added?.state}>
    {onOpen ? <button type="button" className="picture-open" aria-label={`Open ${name}`} onClick={onOpen}>{image}</button> : image}
    {added?.state === "sending" && <span className="picture-progress" role="progressbar" aria-label={`Uploading ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(added.part * 100)}>
      <LoaderCircle data-loader="spin" aria-hidden="true" /><span>{added.part < 1 ? `${Math.round(added.part * 100)}%` : "Saving…"}</span><span data-progress-track=""><i data-progress-fill="neutral" style={{ width: `${added.part * 100}%` }} /></span>
    </span>}
    {added?.state === "failed" && <span className="picture-problem"><span>Not uploaded. {added.error}</span>
      <Button type="button" variant="outline" onClick={() => { if (added.issueId) void sendPicture(id, added.issueId); }}><RotateCw />Try again</Button></span>}
    {children}
  </span>;
}

/** A picture in a text that is being read. A press shows it large. */
export function Picture({ id, alt }: { id: string; alt: string }) {
  const [open, setOpen] = useState(false);
  const added = useAddedPictures().get(id);
  const address = added?.show ?? pictureAddress(id);
  return <>
    <PictureFrame id={id} alt={alt} onOpen={() => setOpen(true)} />
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="picture-large" aria-describedby={undefined}>
        <DialogTitle>{alt || "Picture"}</DialogTitle>
        {open && <a href={address} target="_blank" rel="noreferrer" aria-label="Open the picture in a new tab"><img src={address} alt={alt} /></a>}
      </DialogContent>
    </Dialog>
  </>;
}
