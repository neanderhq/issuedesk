"use client";

import { useState, type FormEvent } from "react";
import { changeNativePassword, nativeError } from "@/app/auth-client";
import { PageHeading } from "@/components/app-shell";
import { EmailSettings } from "@/components/email-settings";
import { InitialsAvatar } from "@/components/initials-avatar";
import { InlineText } from "@/components/inline-text";
import { requestJson } from "@/components/issues/issue-api";
import { PictureSetting } from "@/components/picture-setting";
import { SecretInput } from "@/components/secret-input";
import { SettingRow, SettingRows } from "@/components/setting-row";
import { forgetUnsaved, useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useViewer, useWorkspace } from "@/components/workspace-context";

/** What belongs to the person and not to the workspace. Signing out is beside their name, on every page. */
export function AccountPage() {
  const { email } = useViewer();
  return <>
    <PageHeading title="Your account" description="Only yours. Everyone else in the workspace has their own." />
    <div className="settings-cards"><Profile /><EmailSettings /><Password email={email} /></div>
  </>;
}

/** What the others see of this person. */
function Profile() {
  const { viewer: { userId, name, email, role, pictures }, refreshViewer } = useWorkspace();
  const [dirty, setDirty] = useState(false);
  useUnsaved(dirty, "your name");
  const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  async function savePicture(picture: Blob | null) {
    const body = new FormData();
    if (picture) body.set("file", picture, "picture.jpg");
    await requestJson("/api/account/picture", picture ? { method: "PUT", body } : json("DELETE", {}));
    await refreshViewer();
  }
  async function saveName(text: string) {
    await requestJson("/api/account", json("PATCH", { name: text }));
    await refreshViewer();
  }
  return <SettingRows>
    <PictureSetting id="picture" label="Picture" photo help="Shown beside your name to everyone in the workspace." picture={pictures[userId]} empty={<InitialsAvatar id={userId} name={name} />} onSave={savePicture} />
    <InlineText id="name" label="Name" value={name} maxLength={100} autoComplete="name" onSave={saveName} onDirty={setDirty} />
    <SettingRow id="email" label="Email" help="You sign in with this address, so it can’t be changed here.">{email}</SettingRow>
    <SettingRow id="role" label="Role" help="An Admin manages it on the Members page.">{role}</SettingRow>
  </SettingRows>;
}

function Password({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const beforeClosing = useUnsaved(open && !pending && Boolean(current || next), "your new password");
  const close = () => { if (!pending) beforeClosing(() => { setOpen(false); setCurrent(""); setNext(""); setError(""); }); };

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await changeNativePassword(email, current, next);
      forgetUnsaved();
      window.location.assign("/login?sessionEnded=1");
    } catch (cause) {
      setError(["auth/invalid-credential", "auth/wrong-password"].includes((cause as { code?: string }).code ?? "") ? "The current password is wrong. Check it and try again." : nativeError(cause));
      setPending(false);
    }
  }

  return <SettingRows>
    <SettingRow id="password" label="Password" help="After a change you sign in again on every device."><Button type="button" variant="outline" onClick={() => setOpen(true)}>Change password</Button></SettingRow>
    <Dialog open={open} onOpenChange={(on) => { if (!on) close(); }}>
      <DialogContent className="sm:max-w-md" closeDisabled={pending}>
        <DialogHeader><DialogTitle>Change password</DialogTitle><DialogDescription>You sign in again on every device afterwards.</DialogDescription></DialogHeader>
        <form className="form-stack" onSubmit={(event) => void change(event)}>
          <div className="form-field"><Label htmlFor="current-password">Current password</Label><SecretInput what="current password" id="current-password" autoComplete="current-password" autoFocus value={current} disabled={pending} onChange={(event) => setCurrent(event.target.value)} required /></div>
          <div className="form-field"><Label htmlFor="new-password">New password</Label><SecretInput what="new password" id="new-password" autoComplete="new-password" aria-describedby="new-password-hint" minLength={12} maxLength={128} value={next} disabled={pending} onChange={(event) => setNext(event.target.value)} required /><p id="new-password-hint" className="text-xs text-muted-foreground">At least 12 characters.</p></div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={close}>Cancel</Button><Button type="submit" disabled={pending}>{pending ? "Changing…" : "Change password"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </SettingRows>;
}
