"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { authenticateNative, completeNativeSession, confirmNativeReset, nativeError, requestNativeReset, resendVerification, type NextStep } from "@/app/auth-client";
import { AuthField, AuthFrame, AuthMessage, PasswordField } from "@/components/auth-frame";
import { StartLoader } from "@/components/content-loader";
import { forgetUnsaved, useUnsaved } from "@/components/session/unsaved";

type Mode = "login" | "signup" | "invite" | "forgot" | "reset";
type Invitation = { workspaceName: string; logo: string | null; email: string; role: string; expiresAt: string };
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
  // People and password managers fill the form before the scripts are ready. Keep that, and only then let the form go.
  const formRef = useRef<HTMLFormElement>(null); const [ready, setReady] = useState(false);
  useEffect(() => {
    const typed = (id: string) => (formRef.current?.elements.namedItem(id) as HTMLInputElement | null)?.value;
    setEmail(value => typed("email") || value); setPassword(value => typed("password") || value);
    setName(value => typed("name") || value); setWorkspaceName(value => typed("workspace-name") || value); setPrefix(value => typed("issue-prefix")?.toUpperCase() || value);
    setReady(true);
  }, []);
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
  const errorLine = error && <AuthMessage ref={alertRef} tabIndex={-1} id="auth-error">{error}</AuthMessage>;
  const messageLine = message && <AuthMessage kind="notice">{message}</AuthMessage>;
  const switchAccount = (mode === "signup" || mode === "invite" || mode === "login") && <button type="button" data-action="secondary" onClick={() => { setExisting(!existing); setError(""); }}>{!existing ? "Sign in with an existing account" : mode === "login" ? "Invited, but no account yet?" : "Create a new account"}</button>;
  const nameField = <AuthField label="Your name" id="name" autoComplete="name" maxLength={120} value={name} onChange={e => setName(e.target.value)} required />;
  const workspaceFields = <>
    <AuthField label="Workspace name" hint="Everyone you invite joins this shared team. You can rename it later." id="workspace-name" autoComplete="organization" maxLength={120} placeholder="Your company or team" value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} required />
    <AuthField label="Issue key prefix" hint="For example, ACME-1. Start with an empty project area." id="issue-prefix" maxLength={8} pattern="[A-Z][A-Z0-9]{1,7}" title="2 to 8 uppercase letters or numbers, starting with a letter" value={prefix} onChange={e => setPrefix(e.target.value.toUpperCase())} required />
  </>;
  if (step) return <AuthFrame title={step.invitation ? `You are invited to ${step.invitation.workspaceName}` : "Create your workspace"}
    description={step.invitation ? `Join as ${step.invitation.role} with ${email}.` : "Your email is confirmed. Create your company’s shared team. You become its first Admin."}
    options={<button type="button" data-action="secondary" disabled={pending} onClick={() => { setStep(null); setExisting(true); setName(""); setError(""); }}>Back to sign in</button>}>
    <form method="post" data-auth-form="" aria-describedby={error ? "auth-error" : undefined} onSubmit={continueSignIn}>
      {(step.setup || !step.name) && nameField}
      {step.setup && workspaceFields}
      {errorLine}
      <button type="submit" data-action="primary" disabled={pending}>{pending ? "Please wait…" : step.invitation ? `Join ${step.invitation.workspaceName}` : "Create workspace"}</button>
    </form>
  </AuthFrame>;
  if (verifying) return <AuthFrame title={title} tab={mode === "login" && !creating ? "Sign in" : title} description={description} options={<>
    <button type="button" data-action="secondary" disabled={pending} onClick={() => void resend()}>Resend verification email</button>
    <button type="button" data-action="secondary" disabled={pending} onClick={() => { setVerifying(false); setExisting(true); setMessage(""); setError(""); }}>Back to sign in</button>
  </>}>
    <section aria-label="Verify your email" data-auth-form="">
      <p>Check the verification email for <strong>{email}</strong>. Keep this page open. If you reload, sign in with the account you just created.</p>
      {errorLine}{messageLine}
      <button type="button" data-action="primary" disabled={pending} onClick={() => void verified()}>I’ve verified my email</button>
    </section>
  </AuthFrame>;
  const offerSwitch = mode === "login" ? (bootstrapAllowed === false || creating) && switchAccount : switchAccount;
  if (mode === "invite" && !invite && !inviteError) return <StartLoader label="Checking invitation" />;
  return <AuthFrame title={title} tab={mode === "login" && !creating ? "Sign in" : title} description={description} options={mode === "login" ? (bootstrapAllowed || offerSwitch) && <>
    {bootstrapAllowed && <Link data-action="secondary" href="/signup">Create workspace</Link>}{offerSwitch}
  </> : <><Link data-action="secondary" href="/login">Back to sign in</Link>{offerSwitch}</>}>
    <form ref={formRef} method="post" data-auth-form="" aria-describedby={error ? "auth-error" : undefined} onSubmit={submit}>
      {(sessionEnded || expired) && <AuthMessage kind="notice">Your session has ended. Sign in again.</AuthMessage>}
      {mode === "signup" && bootstrapAllowed === false && <p data-auth-message="notice">This workspace is already claimed. Ask an Admin for an invitation, or <Link href="/login">sign in</Link>.</p>}
      {mode === "invite" && (invite ? <div data-auth-message="notice"><p data-company=""><span data-picture="logo" aria-hidden="true">{invite.logo ? <img src={invite.logo} alt="" /> : invite.workspaceName.trim().slice(0, 1).toUpperCase()}</span><strong>{invite.workspaceName}</strong></p><p>{invite.email} · {invite.role}</p><p>One shared company team · expires {new Date(invite.expiresAt).toISOString().slice(0, 10)} UTC</p></div>
        : <AuthMessage kind="error">{inviteError}</AuthMessage>)}
      {(mode === "signup" || mode === "invite") && nameField}
      {mode === "signup" && workspaceFields}
      {mode !== "reset" && <AuthField label="Email address" id="email" type="email" autoComplete="email" value={email} readOnly={mode === "invite" && !!invite} onChange={e => setEmail(e.target.value)} required />}
      {mode !== "forgot" && <PasswordField key={String(existing)} label={mode === "reset" ? "New password" : undefined} autoComplete={existing ? "current-password" : "new-password"} minLength={existing ? 1 : 12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required>
        {mode === "login" && existing && <Link data-auth-link="" href="/forgot-password">Forgot password?</Link>}
      </PasswordField>}
      {errorLine}{messageLine}
      <button type="submit" data-action="primary" style={ready ? undefined : { opacity: 1 }} disabled={!ready || pending || (mode === "signup" && bootstrapAllowed !== true) || (mode === "invite" && !invite)}>{pending ? "Please wait…" : creating ? "Create account" : mode === "login" ? "Sign in" : mode === "signup" ? "Create workspace" : mode === "invite" ? "Join workspace" : mode === "forgot" ? "Request reset email" : "Update password"}</button>
    </form>
  </AuthFrame>;
}
