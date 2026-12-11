"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { confirmNativeVerification, nativeError } from "@/app/auth-client";
import { Button } from "@/components/ui/button";
import { AuthFrame } from "@/components/auth-form";

export function VerifyEmailAction({ code }: { code?: string }) {
  const action = useRef(code);
  const [pending, setPending] = useState(false); const [complete, setComplete] = useState(false); const [error, setError] = useState("");
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => { window.history.replaceState(window.history.state, "", window.location.pathname); }, []);
  useEffect(() => { if (complete || error) feedback.current?.focus(); }, [complete, error]);
  async function verify() {
    setPending(true); setError("");
    try { await confirmNativeVerification(action.current || ""); action.current = undefined; setComplete(true); }
    catch (failure) { setError(nativeError(failure)); }
    finally { setPending(false); }
  }
  return <AuthFrame title="Verify your email" description="Confirm your address to continue to your company workspace.">
    <div className="issuedesk-auth-form">
      {complete ? <p ref={feedback} tabIndex={-1} role="status" className="rounded-md border bg-muted p-3 text-sm outline-none focus:ring-2 focus:ring-ring">Email verified. Return to your signup or invitation tab and choose “I’ve verified my email”, or sign in below.</p>
        : code ? <><p className="text-sm">Choose Verify email address to confirm this private link. Opening the page does not verify your account or change your workspace access.</p><Button className="issuedesk-auth-submit" disabled={pending} onClick={() => void verify()}>{pending ? "Verifying…" : "Verify email address"}</Button></>
        : <p role="alert" className="rounded-md border p-3 text-sm">This verification link is incomplete. Sign in to request a new verification email.</p>}
      {error && <p ref={feedback} tabIndex={-1} role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive outline-none focus:ring-2 focus:ring-ring">{error}</p>}
    </div>
    <div className="issuedesk-auth-actions"><Button asChild variant="secondary"><Link href="/login">Back to sign in</Link></Button></div>
  </AuthFrame>;
}
