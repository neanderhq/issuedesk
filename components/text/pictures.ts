"use client";

import { useSyncExternalStore } from "react";
import { sessionFetch, sessionUpload } from "@/components/session/session";
import { pictureAddress, picturesIn } from "@/lib/markdown";

export const pictureTypes = "image/png,image/jpeg,image/gif,image/webp";
const largest = 5 * 1024 * 1024;

/** A picture added here. It has its address from the first moment, so the text never has to change when it arrives. */
export type AddedPicture = {
  id: string; file: File; show: string;
  /** `waiting`: the issue it belongs to does not exist yet. */
  state: "waiting" | "sending" | "sent" | "failed"; part: number; error: string; issueId: string | null;
  /** A saved text shows it. */
  kept: boolean;
};

// Outside of any component: a picture is still there when a drawer closes and opens again.
let added: ReadonlyMap<string, AddedPicture> = new Map();
const watching = new Set<() => void>();

function set(id: string, change: Partial<AddedPicture>) {
  const picture = added.get(id);
  if (!picture) return;
  added = new Map(added).set(id, { ...picture, ...change });
  watching.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => { watching.add(tell); return () => { watching.delete(tell); }; };
const none: ReadonlyMap<string, AddedPicture> = new Map();
export const useAddedPictures = () => useSyncExternalStore(subscribe, () => added, () => none);
export const addedPicture = (id: string) => added.get(id);

// Files that were deleted here. A text on this page that shows one says so at once.
let deleted: ReadonlySet<string> = new Set();
export const useDeletedPicture = (id: string) => useSyncExternalStore(subscribe, () => deleted.has(id), () => false);
export function pictureDeleted(id: string) {
  deleted = new Set(deleted).add(id);
  watching.forEach((tell) => tell());
}

/** Why a file cannot be a picture in a text, or nothing. The server looks inside the file as well. */
export function pictureProblem(file: File) {
  if (!pictureTypes.split(",").includes(file.type)) return `“${file.name}” is not a PNG, JPG, GIF or WEBP picture.`;
  if (!file.size) return `“${file.name}” is empty.`;
  return file.size > largest ? `“${file.name}” is larger than 5 MB.` : "";
}

const endings: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Starts sending at once when the issue exists. */
export function addPicture(file: File, issueId: string | null) {
  const id = crypto.randomUUID();
  // A pasted picture often has no name of its own, or one without an ending.
  const name = /\.(?:png|jpe?g|gif|webp)$/i.test(file.name) ? file.name : `${file.name || "picture"}.${endings[file.type]}`;
  const named = new File([file], name, { type: file.type });
  added = new Map(added).set(id, { id, file: named, show: URL.createObjectURL(named), state: "waiting", part: 0, error: "", issueId, kept: false });
  watching.forEach((tell) => tell());
  if (issueId) void sendPicture(id, issueId);
  return { id, name };
}

export async function sendPicture(id: string, issueId: string) {
  const picture = added.get(id);
  if (!picture || picture.state === "sending" || picture.state === "sent") return;
  set(id, { state: "sending", part: 0, error: "", issueId });
  const form = new FormData();
  form.append("id", id);
  form.append("file", picture.file);
  try {
    const response = await sessionUpload(`/api/issues/${encodeURIComponent(issueId)}/attachments`, form, (part) => set(id, { part }));
    const answer = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) throw new Error(answer.error ?? "The picture could not be uploaded.");
    if (added.has(id)) set(id, { state: "sent", part: 1 });
    else takeBack(id);
  } catch (cause) {
    set(id, { state: "failed", error: `${cause instanceof Error ? cause.message : "The picture could not be uploaded"}`.replace(/\.?$/, ".") });
  }
}

const takeBack = (id: string) => void sessionFetch(pictureAddress(id), { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => undefined);

/**
 * After a text was saved or left: pictures added here for this issue that no text shows are taken back,
 * so that they do not count as files of the issue. One that was ever saved in a text stays.
 */
export function settlePictures(issueId: string | null, texts: string[]) {
  const shown = new Set(texts.flatMap((text) => [...picturesIn(text)]));
  const next = new Map<string, AddedPicture>();
  for (const picture of added.values()) {
    if (picture.kept || shown.has(picture.id)) next.set(picture.id, { ...picture, kept: true });
    else if (picture.issueId !== issueId) next.set(picture.id, picture);
    else {
      if (picture.state === "sent") takeBack(picture.id);
      // What is still shown for a moment, while a window closes, keeps its picture.
      window.setTimeout(() => URL.revokeObjectURL(picture.show), 2000);
    }
  }
  added = next;
  watching.forEach((tell) => tell());
}
