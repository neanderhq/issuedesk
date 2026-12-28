"use client";
import { ListChecks as ProductIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { authenticateNative, completeNativeSession, confirmNativeReset, nativeError, requestNativeReset, resendVerification, type NextStep } from "@/app/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { forgetUnsaved, useUnsaved } from "@/components/session/unsaved";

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
  const [step, setStep] = useState<NextStep | null>(null);
  const creating = mode === "login" && !existing;
  useUnsaved(!pending && ((mode === "signup" && Boolean(name || workspaceName || email)) || Boolean(step && (name !== (step.name ?? "") || workspaceName))), "this form");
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
  async function finish() {
    try { await completeNativeSession(input()); }
    catch (cause) {
      const nextStep = (cause as { next?: NextStep }).next;
      if (!nextStep) throw cause;
      setPassword(""); setMessage(""); setVerifying(false); setStep(nextStep); if (nextStep.name) setName(nextStep.name);
      return;
    }
    setPassword(""); forgetUnsaved(); window.location.assign(safePostLoginPath(next));
  }
  async function continueSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError("");
    try {
      await completeNativeSession({ ...(name.trim() ? { name: name.trim() } : {}), ...(step?.invitation ? { joinInvitation: true as const } : { workspaceName: workspaceName.trim(), issueKeyPrefix: prefix }) });
      forgetUnsaved(); window.location.assign(step?.invitation ? safePostLoginPath(next) : "/");
    } catch (e) { setError(nativeError(e)); } finally { setPending(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError(""); setMessage("");
    try {
      if (mode === "forgot") { await requestNativeReset(email.trim().toLowerCase()); setMessage("If an account exists for this email, a password reset email has been requested. Check your inbox and spam folder."); }
      else if (mode === "reset") { await confirmNativeReset(actionCode.current || "", password); setPassword(""); setMessage("Password updated. Return to sign in."); }
      else {
        if (mode === "signup" && (!workspaceName.trim() || !/^[A-Z][A-Z0-9]{1,7}$/.test(prefix))) throw new Error("Enter a workspace name and a prefix of 2 to 8 uppercase letters or numbers.");
        const verified = await authenticateNative(email.trim().toLowerCase(), password, !existing, name.trim());
        if (!verified) { setVerifying(true); setMessage("Verification email requested. Open the link, then return here to continue." + (mode === "signup" ? " Your workspace is not created until verification succeeds." : "")); }
        else await finish();
      }
    } catch (e) { if ((e as { verificationPending?: boolean })?.verificationPending) setVerifying(true); setError(nativeError(e)); } finally { setPending(false); }
  }
  async function verified() { setPending(true); setError(""); try { await finish(); } catch (e) { setError(nativeError(e)); } finally { setPending(false); } }
  async function resend() { setPending(true); setError(""); try { await resendVerification(); setMessage("Another verification email was requested. Open the latest link and return here."); } catch (e) { setError(nativeError(e)); } finally { setPending(false); } }
  const title = creating ? "Create your account" : mode === "login" ? "Welcome back" : mode === "signup" ? "Create your workspace" : mode === "invite" ? "Join your team" : mode === "forgot" ? "Forgot password" : "Choose a new password";
  const description = creating ? "For people an Admin has invited, and members of a workspace moved from an earlier version. Use the email address the Admin knows." : mode === "login" ? "Sign in to your company workspace." : mode === "signup" ? "Create your company’s shared team. You become its first Admin after verifying your email." : mode === "invite" ? "Verify the invited email to join the intended workspace." : mode === "forgot" ? "Get a private link by email to choose a new password. Your workspace role stays the same." : "Use a new password with at least 12 characters.";
  const switchAccount = (mode === "signup" || mode === "invite" || mode === "login") && <Button variant="ghost" className="h-auto whitespace-normal text-center" type="button" onClick={() => { setExisting(!existing); setError(""); }}>{!existing ? "Sign in with an existing account" : mode === "login" ? "Invited, but no account yet?" : "Create a new account"}</Button>;
  const nameField = <div className="issuedesk-auth-field"><Label htmlFor="name">Your name</Label><Input id="name" autoComplete="name" maxLength={120} value={name} onChange={e => setName(e.target.value)} required /></div>;
  const workspaceFields = <><div className="issuedesk-auth-field"><Label htmlFor="workspace-name">Workspace name</Label><Input id="workspace-name" autoComplete="organization" maxLength={120} placeholder="Your company or team" value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} required /><p className="text-xs text-muted-foreground">Everyone you invite joins this shared team. You can rename it later.</p></div><div className="issuedesk-auth-field"><Label htmlFor="issue-prefix">Issue key prefix</Label><Input id="issue-prefix" maxLength={8} pattern="[A-Z][A-Z0-9]{1,7}" title="2 to 8 uppercase letters or numbers, starting with a letter" value={prefix} onChange={e => setPrefix(e.target.value.toUpperCase())} required /><p className="text-xs text-muted-foreground">For example, ACME-1. Start with an empty project area.</p></div></>;
  if (step) return <AuthFrame title={step.invitation ? `You are invited to ${step.invitation.workspaceName}` : "Create your workspace"}
    description={step.invitation ? `Join as ${step.invitation.role} with ${email}.` : "Your email is confirmed. Create your company’s shared team. You become its first Admin."}>
    <form className="issuedesk-auth-form" aria-describedby={error ? "auth-error" : undefined} onSubmit={continueSignIn}>
      {(step.setup || !step.name) && nameField}
      {step.setup && workspaceFields}
      <Button className="issuedesk-auth-submit h-auto whitespace-normal" type="submit" disabled={pending}>{pending ? "Please wait…" : step.invitation ? `Join ${step.invitation.workspaceName}` : "Create workspace"}</Button>
    </form>
    {error && <AuthError ref={alertRef}>{error}</AuthError>}
    <div className="issuedesk-auth-actions"><Button variant="secondary" disabled={pending} onClick={() => { setStep(null); setExisting(true); setName(""); setError(""); }}>Back to sign in</Button></div>
  </AuthFrame>;
  return <AuthFrame title={title} description={description}>
      {(sessionEnded || expired) && <p className="mb-5 rounded-md border bg-muted p-3 text-sm" role="status">Your session has ended. Sign in again.</p>}
      {mode === "signup" && bootstrapAllowed === false && <p className="mb-5 rounded-md border bg-muted p-3 text-sm">This workspace is already claimed. Ask an Admin for an invitation, or <Link className="underline" href="/login">sign in</Link>.</p>}
      {mode === "invite" && <div className="mb-5 rounded-md border bg-muted/50 p-3 text-sm">{invite ? <><p className="font-medium break-words">{invite.workspaceName}</p><p className="break-words">{invite.email} · {invite.role}</p><p className="mt-1 text-muted-foreground">One shared company team · expires {new Date(invite.expiresAt).toISOString().slice(0, 10)} UTC</p></> : <p role={inviteError ? "alert" : "status"}>{inviteError || "Checking invitation…"}</p>}</div>}
      {verifying ? <section aria-label="Verify your email"><div className="issuedesk-auth-form"><p className="break-words text-sm">Check the verification email for <strong>{email}</strong>. Keep this page open. If you reload, sign in with the account you just created.</p><Button className="issuedesk-auth-submit" disabled={pending} onClick={() => void verified()}>I’ve verified my email</Button></div>
        {error && <AuthError ref={alertRef}>{error}</AuthError>}{message && <p role="status" className="mt-4 text-sm">{message}</p>}
        <div className="issuedesk-auth-actions"><Button variant="secondary" disabled={pending} onClick={() => void resend()}>Resend verification email</Button><Button variant="ghost" disabled={pending} onClick={() => { setVerifying(false); setExisting(true); setMessage(""); setError(""); }}>Back to sign in</Button></div></section> : <>
      <form className="issuedesk-auth-form" aria-describedby={error ? "auth-error" : undefined} onSubmit={submit}>
        {(mode === "signup" || mode === "invite") && nameField}
        {mode === "signup" && workspaceFields}
        {mode !== "reset" && <div className="issuedesk-auth-field"><Label htmlFor="email">Email</Label><Input id="email" type="email" autoComplete="email" value={email} readOnly={mode === "invite" && !!invite} onChange={e => setEmail(e.target.value)} required /></div>}
        {mode !== "forgot" && <div className="issuedesk-auth-field"><div className="issuedesk-auth-label-row"><Label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</Label>{mode === "login" && existing && <Link className="issuedesk-auth-forgot" href="/forgot-password">Forgot password?</Link>}</div><Input id="password" type="password" autoComplete={existing ? "current-password" : "new-password"} minLength={existing ? 1 : 12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></div>}
        <Button className="issuedesk-auth-submit" type="submit" disabled={pending || (mode === "signup" && bootstrapAllowed !== true) || (mode === "invite" && !invite)}>{pending ? "Please wait…" : creating ? "Create account" : mode === "login" ? "Sign in" : mode === "signup" ? "Create workspace" : mode === "invite" ? "Join workspace" : mode === "forgot" ? "Request reset email" : "Update password"}</Button>
      </form>
      {error && <AuthError ref={alertRef}>{error}</AuthError>}{message && <p role="status" className="mt-4 text-sm">{message}</p>}
      <div className="issuedesk-auth-actions">{mode === "login" ? <>{bootstrapAllowed && <Button asChild variant="secondary"><Link href="/signup">Create workspace</Link></Button>}{(bootstrapAllowed === false || creating) && switchAccount}</> : <><Button asChild variant="secondary"><Link href="/login">Back to sign in</Link></Button>{switchAccount}</>}</div>
      </>}
  </AuthFrame>;
}

/** Shared sign-in frame: brand above a white card, with a short tagline below. */
export function AuthFrame({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <main className="issuedesk-auth">
    <div className="issuedesk-auth-column">
      <p className="issuedesk-auth-brand"><span data-ui="brand-mark" data-auth="" aria-hidden="true"><ProductIcon /></span><span data-ui="brand-name">IssueDesk</span></p>
      <section className="issuedesk-auth-card">
        <h1 className="issuedesk-auth-title">{title}</h1>
        <p className="issuedesk-auth-description">{description}</p>
        <div className="issuedesk-auth-body">{children}</div>
      </section>
      <p className="issuedesk-auth-footer">Issues, projects and cycles for your whole team.</p>
    </div>
  </main>;
}

export function AuthError({ ref, children }: { ref?: Ref<HTMLParagraphElement>; children: ReactNode }) {
  return <p ref={ref} tabIndex={-1} id="auth-error" role="alert" className="mt-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive outline-none focus:ring-2 focus:ring-ring">{children}</p>;
}
