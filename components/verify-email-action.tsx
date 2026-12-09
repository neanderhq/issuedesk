"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { confirmNativeVerification, nativeError } from "@/app/auth-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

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
  return <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-8 text-foreground">
    <Card className="w-full max-w-md gap-5"><CardHeader className="space-y-2"><p className="text-sm font-medium text-muted-foreground">IssueDesk</p><CardTitle className="text-2xl" role="heading" aria-level={1}>Verify your email</CardTitle><CardDescription>Confirm your address to continue to your company workspace.</CardDescription></CardHeader><CardContent className="space-y-4">
      {complete ? <p ref={feedback} tabIndex={-1} role="status" className="rounded-md border bg-muted p-3 text-sm outline-none focus:ring-2 focus:ring-ring">Email verified. Return to your signup or invitation tab and choose “I’ve verified my email”, or sign in below.</p>
        : code ? <><p className="text-sm">Choose Verify email address to confirm this private link. Opening the page does not verify your account or change your workspace access.</p><Button className="w-full min-h-11 sm:min-h-9" disabled={pending} onClick={() => void verify()}>{pending ? "Verifying…" : "Verify email address"}</Button></>
        : <p role="alert" className="rounded-md border p-3 text-sm">This verification link is incomplete. Sign in to request a new verification email.</p>}
      {error && <p ref={feedback} tabIndex={-1} role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive outline-none focus:ring-2 focus:ring-ring">{error}</p>}
      <p className="text-sm"><Link className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0" href="/login">Back to sign in</Link></p>
    </CardContent></Card>
  </main>;
}
