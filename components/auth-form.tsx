"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { authenticateNative, completeNativeSession, confirmNativeReset, nativeError, requestNativeReset, resendVerification } from "@/app/auth-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Mode = "login" | "signup" | "invite" | "forgot" | "reset";
type Invitation = { workspaceName: string; email: string; role: string; expiresAt: string };
export function safePostLoginPath(next?: string) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f]/.test(next)) return "/";
  try { const url = new URL(next, "https://issuedesk.invalid"); return url.origin === "https://issuedesk.invalid" && !/^\/(?:login|signup|invite|forgot-password|reset-password|api)(?:\/|\?|$)/.test(next) ? url.pathname + url.search + url.hash : "/"; } catch { return "/"; }
}
export function AuthForm({ mode, token, expired, sessionEnded, next }: { mode: Mode; token?: string; expired?: boolean; sessionEnded?: boolean; next?: string }) {
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState(""); const [prefix, setPrefix] = useState("ID");
  const [bootstrapAllowed, setBootstrapAllowed] = useState<boolean | null>(null); const [invite, setInvite] = useState<Invitation | null>(null);
  const [inviteError, setInviteError] = useState(""); const [existing, setExisting] = useState(mode === "login");
  const [verifying, setVerifying] = useState(false); const [pending, setPending] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const alertRef = useRef<HTMLParagraphElement>(null);
  const actionCode = useRef(token);
  useEffect(() => {
    // Do not leave a private account code in referrers or the browser address bar.
    if (mode === "reset" && token) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [mode, token]);
  useEffect(() => {
    if (mode === "login" || mode === "signup") void fetch("/api/registration-status", { cache: "no-store" }).then(async r => { if (!r.ok) throw new Error(); setBootstrapAllowed((await r.json()).bootstrapAllowed); }).catch(() => setError("Could not check workspace setup. Reload to try again."));
    if (mode === "invite") {
      if (!token) { setInviteError("This invitation link is incomplete. Ask an Admin for a new link."); return; }
      void fetch("/api/invitations/preview?token=" + encodeURIComponent(token), { cache: "no-store", referrerPolicy: "no-referrer" }).then(async r => { const data = await r.json(); if (!r.ok) throw new Error(data.error); setInvite(data); setEmail(data.email); }).catch(e => setInviteError(e.message));
    }
  }, [mode, token]);
  useEffect(() => { if (error) alertRef.current?.focus(); }, [error]);
  function input() { return { ...((mode === "signup" || mode === "invite") ? { name: name.trim() } : {}), ...(mode === "signup" ? { workspaceName: workspaceName.trim(), issueKeyPrefix: prefix } : {}), ...(mode === "invite" ? { invitationToken: token } : {}) }; }
  async function finish() { await completeNativeSession(input()); setPassword(""); window.location.assign(sessionEnded ? safePostLoginPath(next) : "/"); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError(""); setMessage("");
    try {
      if (mode === "forgot") { await requestNativeReset(email.trim().toLowerCase()); setMessage("If this managed account exists, a password reset email has been requested. Check your inbox and spam folder."); }
      else if (mode === "reset") { await confirmNativeReset(actionCode.current || "", password); setPassword(""); setMessage("Password updated. Return to sign in."); }
      else {
        if (mode === "signup" && (!workspaceName.trim() || !/^[A-Z][A-Z0-9]{1,7}$/.test(prefix))) throw new Error("Enter a workspace name and a prefix of 2 to 8 uppercase letters or numbers.");
        const verified = await authenticateNative(email.trim().toLowerCase(), password, !existing);
        if (!verified) { setVerifying(true); setMessage("Verification email requested. Open the link, then return here to continue. Your workspace is not created until verification succeeds."); }
        else await finish();
      }
    } catch (e) { if ((e as { verificationPending?: boolean })?.verificationPending) setVerifying(true); setError(nativeError(e)); } finally { setPending(false); }
  }
  async function verified() { setPending(true); setError(""); try { await finish(); } catch (e) { setError(nativeError(e)); } finally { setPending(false); } }
  async function resend() { setPending(true); setError(""); try { await resendVerification(); setMessage("Another verification email was requested. Open the latest link and return here."); } catch (e) { setError(nativeError(e)); } finally { setPending(false); } }
  const title = mode === "login" ? "Welcome back" : mode === "signup" ? "Create your workspace" : mode === "invite" ? "Join your team" : mode === "forgot" ? "Forgot password" : "Choose a new password";
  const description = mode === "login" ? "Sign in to your company workspace." : mode === "signup" ? "Create your company’s shared team. You become its first Admin after verifying your email." : mode === "invite" ? "Verify the invited email to join the intended workspace." : mode === "forgot" ? "Recover your managed account through a private email link. Your workspace role stays the same." : "Use a new password with at least 12 characters.";
  return <main className="flex min-h-dvh items-center justify-center overflow-x-hidden bg-background px-4 py-8 text-foreground">
    <Card className="w-full max-w-md gap-5"><CardHeader className="space-y-2"><p className="text-sm font-medium text-muted-foreground">IssueDesk</p><CardTitle className="text-2xl" role="heading" aria-level={1}>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader><CardContent>
      {(sessionEnded || expired) && <p className="mb-4 rounded-md border bg-muted p-3 text-sm" role="status">Your session has ended. Sign in again.</p>}
      {mode === "signup" && bootstrapAllowed === false && <p className="mb-4 rounded-md border bg-muted p-3 text-sm">This workspace is already claimed. Ask an Admin for an invitation, or <Link className="underline" href="/login">sign in</Link>.</p>}
      {mode === "invite" && <div className="mb-4 rounded-md border bg-muted/50 p-3 text-sm">{invite ? <><p className="font-medium break-words">{invite.workspaceName}</p><p className="break-words">{invite.email} · {invite.role}</p><p className="mt-1 text-muted-foreground">One shared company team · expires {new Date(invite.expiresAt).toISOString().slice(0, 10)} UTC</p></> : <p role={inviteError ? "alert" : "status"}>{inviteError || "Checking invitation…"}</p>}</div>}
      {verifying ? <section className="space-y-4" aria-label="Verify your email"><p className="break-words text-sm">Check the verification email for <strong>{email}</strong>. Keep this page open. If you reload, sign in with the account you just created.</p><Button className="w-full min-h-11 sm:min-h-9" disabled={pending} onClick={() => void verified()}>I’ve verified my email</Button><Button variant="outline" className="w-full min-h-11 sm:min-h-9" disabled={pending} onClick={() => void resend()}>Resend verification email</Button><Button variant="ghost" className="w-full min-h-11 sm:min-h-9" disabled={pending} onClick={() => { setVerifying(false); setExisting(true); setMessage(""); setError(""); }}>Back to sign in</Button></section> : <form className="space-y-4" aria-describedby={error ? "auth-error" : undefined} onSubmit={submit}>
        {(mode === "signup" || mode === "invite") && <div className="space-y-2"><Label htmlFor="name">Your name</Label><Input className="min-h-11 sm:min-h-9" id="name" autoComplete="name" maxLength={120} value={name} onChange={e => setName(e.target.value)} required /></div>}
        {mode === "signup" && <><div className="space-y-2"><Label htmlFor="workspace-name">Workspace name</Label><Input className="min-h-11 sm:min-h-9" id="workspace-name" autoComplete="organization" maxLength={120} placeholder="Your company or team" value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} required /><p className="text-xs text-muted-foreground">Everyone you invite joins this shared team. You can rename it later.</p></div><div className="space-y-2"><Label htmlFor="issue-prefix">Issue key prefix</Label><Input className="min-h-11 sm:min-h-9" id="issue-prefix" maxLength={8} pattern="[A-Z][A-Z0-9]{1,7}" title="2 to 8 uppercase letters or numbers, starting with a letter" value={prefix} onChange={e => setPrefix(e.target.value.toUpperCase())} required /><p className="text-xs text-muted-foreground">For example, ACME-1. Start with an empty project area.</p></div></>}
        {mode !== "reset" && <div className="space-y-2"><Label htmlFor="email">Email</Label><Input className="min-h-11 sm:min-h-9" id="email" type="email" autoComplete="email" value={email} readOnly={mode === "invite" && !!invite} onChange={e => setEmail(e.target.value)} required /></div>}
        {mode !== "forgot" && <div className="space-y-2"><Label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</Label><Input className="min-h-11 sm:min-h-9" id="password" type="password" autoComplete={existing ? "current-password" : "new-password"} minLength={existing ? 1 : 12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></div>}
        <Button className="w-full min-h-11 sm:min-h-9" type="submit" disabled={pending || (mode === "signup" && bootstrapAllowed !== true) || (mode === "invite" && !invite)}>{pending ? "Please wait…" : mode === "login" ? "Sign in" : mode === "signup" ? "Create workspace" : mode === "invite" ? "Join workspace" : mode === "forgot" ? "Request reset email" : "Update password"}</Button>
        {(mode === "signup" || mode === "invite" || mode === "login") && <Button variant="ghost" className="h-auto min-h-11 w-full whitespace-normal text-center sm:min-h-9" type="button" onClick={() => { setExisting(!existing); setError(""); }}>{existing ? "Create a managed account for this email" : "Sign in with an existing account"}</Button>}
      </form>}
      {error && <p ref={alertRef} tabIndex={-1} id="auth-error" role="alert" className="mt-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive outline-none focus:ring-2 focus:ring-ring">{error}</p>}{message && <p role="status" className="mt-4 text-sm text-success">{message}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">{mode === "login" ? <><Link className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0" href="/forgot-password">Forgot password?</Link>{bootstrapAllowed && <Link className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0" href="/signup">Create workspace</Link>}</> : <Link className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0" href="/login">Back to sign in</Link>}</div>
    </CardContent></Card>
  </main>;
}
