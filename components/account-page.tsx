"use client";

import { useState, type FormEvent } from "react";
import { changeNativePassword, nativeError } from "@/app/auth-client";
import { PageHeading } from "@/components/app-shell";
import { EmailSettings } from "@/components/email-settings";
import { SecretInput } from "@/components/secret-input";
import { SettingRow, SettingRows } from "@/components/setting-row";
import { forgetUnsaved, useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useViewer } from "@/components/workspace-context";

/** What belongs to the person and not to the workspace. Signing out is beside their name, on every page. */
export function AccountPage() {
  const { name, email } = useViewer();
  return <>
    <PageHeading title="Your account" description={`${name} · ${email}`} />
    <div className="settings-cards"><EmailSettings /><Password email={email} /></div>
  </>;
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
