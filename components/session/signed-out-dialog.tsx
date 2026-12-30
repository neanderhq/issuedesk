"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { authenticateNative, completeNativeSession, nativeError } from "@/app/auth-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/secret-input";
import { Label } from "@/components/ui/label";

export function SignedOutDialog({ email: openedFor, onSignedIn, onAccessRemoved }: { email: string; onSignedIn: (userId: string) => void; onAccessRemoved: () => void }) {
  const [email, setEmail] = useState(openedFor);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const passwordRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<Element | null>(null);

  // Someone may have signed in again in another tab.
  useEffect(() => {
    async function check() {
      if (document.hidden) return;
      const response = await fetch("/api/me", { cache: "no-store" }).catch(() => null);
      if (response?.ok) onSignedIn((await response.json()).user.id);
    }
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [onSignedIn]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    setPending(true);
    setError("");
    const address = email.trim().toLowerCase();
    try {
      if (!await authenticateNative(address, password, false)) throw new Error("Your email is not verified yet. Open the verification email, then try again.");
      const { user } = await completeNativeSession({});
      onSignedIn(user.id);
    } catch (cause) {
      if ((cause as { status?: number }).status === 403 && address === openedFor.toLowerCase()) onAccessRemoved();
      setError(nativeError(cause));
    } finally {
      setPending(false);
    }
  }

  return <Dialog open>
    <DialogContent showCloseButton={false} 
      onOpenAutoFocus={(event) => { event.preventDefault(); returnFocus.current = document.activeElement; passwordRef.current?.focus(); }}
      onCloseAutoFocus={(event) => { event.preventDefault(); if (returnFocus.current instanceof HTMLElement && returnFocus.current.isConnected) returnFocus.current.focus(); }}
      onEscapeKeyDown={(event) => event.preventDefault()} onInteractOutside={(event) => event.preventDefault()}>
      <DialogHeader><DialogTitle>You were signed out</DialogTitle><DialogDescription>Sign in to continue. Your work is still here.</DialogDescription></DialogHeader>
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-2"><Label htmlFor="signed-out-email">Email address</Label><Input id="signed-out-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
        <div className="grid gap-2"><Label htmlFor="signed-out-password">Password</Label><SecretInput ref={passwordRef} id="signed-out-password" autoComplete="current-password" maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required /></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="submit" disabled={pending}>{pending ? "Please wait…" : "Sign in"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
