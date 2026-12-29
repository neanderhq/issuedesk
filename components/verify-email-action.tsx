"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { confirmNativeVerification, nativeError } from "@/app/auth-client";
import { AuthFrame, AuthMessage } from "@/components/auth-frame";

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
  return <AuthFrame title="Verify your email" description="Confirm your address to continue to your company workspace." options={<Link data-action="secondary" href="/login">Back to sign in</Link>}>
    <div data-auth-form="">
      {complete ? <AuthMessage kind="notice" ref={feedback} tabIndex={-1}>Email verified. Return to your signup or invitation tab and choose “I’ve verified my email”, or sign in below.</AuthMessage>
        : code ? <p>Choose Verify email address to confirm this private link. Opening the page does not verify your account or change your workspace access.</p>
        : <AuthMessage>This verification link is incomplete. Sign in to request a new verification email.</AuthMessage>}
      {error && <AuthMessage ref={feedback} tabIndex={-1}>{error}</AuthMessage>}
      {code && !complete && <button type="button" data-action="primary" disabled={pending} onClick={() => void verify()}>{pending ? "Verifying…" : "Verify email address"}</button>}
    </div>
  </AuthFrame>;
}
