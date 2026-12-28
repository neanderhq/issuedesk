"use client";

import { useState } from "react";
import { authClient } from "@/app/auth-client";
import { forgetUnsaved, hasUnsaved } from "@/components/session/unsaved";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export function SignOutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const change = (next: boolean) => { setFailed(false); onOpenChange(next); };
  async function signOut() {
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error("Sign out failed");
      forgetUnsaved();
      window.location.assign("/login");
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <AlertDialog open={open} onOpenChange={change}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Sign out?</AlertDialogTitle>
        <AlertDialogDescription>You will need to sign in again to access this workspace.{open && hasUnsaved() && " What you typed on this page isn’t saved and will be lost."}</AlertDialogDescription>
      </AlertDialogHeader>
      {failed && <p role="alert">Could not sign out. Please try again.</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <AlertDialogAction disabled={pending} onClick={(event) => { event.preventDefault(); void signOut(); }}>{pending ? "Signing out…" : "Sign out"}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
