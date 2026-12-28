"use client";

import { NativeSelect } from "@/components/ui/native-controls";
import { useEffect, useState, type FormEvent } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, requestJson } from "@/components/issues/issue-api";
import { authClient, changeNativePassword, requestNativeReset, nativeError } from "@/app/auth-client";
import { beforeLeaving, forgetUnsaved, useUnsaved } from "@/components/session/unsaved";
import { changedByBoth } from "@/lib/open-draft";

type Role = "Admin" | "Member";
type Member = { id: string; name: string; email: string; role: Role; active: boolean; createdAt: string };
type Delivery = "sent" | "sending" | "unsure" | "failed" | "none";
type Invitation = { id: string; email: string; role: Role; expiresAt: string; expired: boolean; delivery: Delivery };
type ResetRequest = { id: string; email: string; createdAt: string };
type MembersData = { members: Member[]; invitations: Invitation[]; resetRequests: ResetRequest[]; emailReady: boolean };

function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

function dateLabel(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

function deliveryText(delivery: Delivery | "off", email: string) {
  if (delivery === "sent") return `Invitation emailed to ${email}.`;
  if (delivery === "sending") return `The invitation email to ${email} is on its way.`;
  if (delivery === "unsure") return `The email to ${email} may not have arrived. Copy the link, or send it again.`;
  if (delivery === "failed") return `The email to ${email} could not be sent. Copy the link, or send it again.`;
  return "Invitation created. Email is not set up here, so copy the link and send it yourself.";
}

const deliveryLabel: Record<Delivery, string> = { sent: "Waiting, email sent", sending: "Sending email", unsure: "Email may not have arrived", failed: "Email not sent", none: "Waiting" };

export function MembersSettings({ role }: { role: Role }) {
  const [data, setData] = useState<MembersData | null>(null);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("Member");
  useUnsaved(Boolean(email), "the invitation");
  const [inviteLink, setInviteLink] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [toRevoke, setToRevoke] = useState<Invitation | null>(null);

  async function reload() {
    const result = await requestJson<MembersData>("/api/settings/members");
    setData(result);
  }

  useEffect(() => {
    if (role === "Admin") void reload().catch((loadError) => setError(loadError.message));
  }, [role]);

  async function createInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    setInviteLink("");
    try {
      const result = await requestJson<{ inviteUrl: string; delivery: Delivery | "off" }>("/api/settings/invitations", jsonRequest("POST", { email: email.trim(), role: inviteRole }));
      setInviteLink(result.inviteUrl);
      setEmail("");
      setMessage(deliveryText(result.delivery, email.trim()));
      await reload();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not create invitation");
    } finally {
      setPending(false);
    }
  }

  async function copyLink(link: string, copied: string) {
    setInviteLink(link);
    await navigator.clipboard.writeText(link).then(() => setMessage(copied), () => setMessage("The link is ready. Copy it from the field above."));
  }

  async function copyInvitation(invitation: Invitation) {
    setPending(true); setError(""); setMessage("");
    try {
      const { inviteUrl, replaced } = await requestJson<{ inviteUrl: string; replaced: boolean }>(`/api/settings/invitations/${encodeURIComponent(invitation.id)}`, jsonRequest("POST", { action: "link" }));
      await copyLink(inviteUrl, `Link for ${invitation.email} copied.${replaced ? " It is a new link. The earlier one no longer works." : ""}`);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not copy the link");
    } finally { setPending(false); }
  }

  async function sendAgain(invitation: Invitation) {
    setPending(true); setError(""); setMessage("");
    try {
      const { delivery, replaced } = await requestJson<{ delivery: Delivery | "off"; replaced: boolean }>(`/api/settings/invitations/${encodeURIComponent(invitation.id)}`, jsonRequest("POST", { action: "send" }));
      setMessage(deliveryText(delivery, invitation.email) + (replaced ? " The earlier link no longer works." : ""));
      await reload();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not send the invitation");
    } finally { setPending(false); }
  }

  async function runAction(action: () => Promise<unknown>, successMessage: string) {
    setError("");
    setMessage("");
    setPending(true);
    try {
      await action();
      setMessage(successMessage);
      await reload();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not complete this action");
    } finally {
      setPending(false);
    }
  }

  if (role !== "Admin") return <section className="space-y-2"><h2 className="text-lg font-semibold">Members</h2><p className="text-sm text-muted-foreground">Only workspace Admins can manage invitations and member roles. To change a lost password, use Forgot password on the sign-in page.</p></section>;

  return <section className="space-y-6">
    <div className="space-y-1"><h2 className="text-lg font-semibold">Members</h2><p className="text-sm text-muted-foreground">Manage invitations and access for up to 10 active members and pending invitations combined.</p></div>
    <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end" onSubmit={createInvite}>
      <div className="space-y-2"><Label htmlFor="invite-email">Invite by email</Label><Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
      <div className="space-y-2"><Label htmlFor="invite-role">Role</Label><NativeSelect id="invite-role" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)}><option value="Member">Member</option><option value="Admin">Admin</option></NativeSelect></div>
      <Button type="submit" disabled={pending}>{pending ? "Working…" : data?.emailReady ? "Send invite" : "Create invite"}</Button>
    </form>
    {data && !data.emailReady && <p className="text-sm text-muted-foreground">Email is not set up here. After you create an invitation, copy its link and send it yourself.</p>}
    {inviteLink && <div className="space-y-2 rounded-lg border bg-muted/50 p-3"><Label htmlFor="invite-link">Copyable invitation link</Label><div className="flex min-w-0 flex-col gap-2 sm:flex-row"><Input id="invite-link" readOnly value={inviteLink} className="min-w-0" /><Button type="button" variant="outline" onClick={() => void copyLink(inviteLink, "Link copied.")}>Copy link</Button></div></div>}
    {data && <>
      <div className="space-y-3"><h3 className="font-medium">Team members</h3><div className="space-y-2">
        {data.members.map((member) => <div key={member.id} className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><p className="truncate font-medium">{member.name}{member.active ? "" : " (removed)"}</p><p className="truncate text-sm text-muted-foreground">{member.email}</p></div>
          {member.active ? <div className="flex flex-wrap items-center gap-2">
            <NativeSelect aria-label={`Role for ${member.name}`} className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={member.role} disabled={pending} onChange={(event) => void runAction(() => requestJson(`/api/settings/members/${member.id}`, jsonRequest("PATCH", { role: event.target.value })), "Member role updated")}><option value="Admin">Admin</option><option value="Member">Member</option></NativeSelect>
            <Button type="button" variant="outline" size="sm" disabled={pending} aria-label={`Request reset email for ${member.name}`} onClick={() => void runAction(async () => { const target = await requestJson<{ email: string }>(`/api/settings/members/${member.id}/password-reset`, jsonRequest("POST", {})); await requestNativeReset(target.email); }, `Password reset email requested for ${member.email}. Their workspace role is unchanged.`)}>Request reset email</Button>
            <Button type="button" variant="destructive" size="sm" disabled={pending || (member.role === "Admin" && data.members.filter((item) => item.active && item.role === "Admin").length === 1)} onClick={() => { if (window.confirm(`Remove ${member.name} from this workspace?`)) void runAction(() => requestJson(`/api/settings/members/${member.id}`, jsonRequest("DELETE", {})), "Member removed and their sessions revoked"); }}>Remove</Button>
          </div> : <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void runAction(() => requestJson(`/api/settings/members/${member.id}`, jsonRequest("PATCH", { active: true })), "Member restored")}>Restore</Button>}
        </div>)}
      </div></div>
      <div className="space-y-3"><h3 className="font-medium">Invitations</h3>{data.invitations.length ? data.invitations.map((invitation) => <div key={invitation.id} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="truncate font-medium">{invitation.email}</p><p className="text-sm text-muted-foreground">{invitation.role} · {invitation.expired ? "Expired" : deliveryLabel[invitation.delivery]} · {invitation.expired ? "ended" : "expires"} {dateLabel(invitation.expiresAt)} UTC</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {data.emailReady && <Button type="button" variant="outline" size="sm" disabled={pending} aria-label={`Send the invitation to ${invitation.email} again`} onClick={() => void sendAgain(invitation)}>Send again</Button>}
          {!invitation.expired && <Button type="button" variant="outline" size="sm" disabled={pending} aria-label={`Copy the invitation link for ${invitation.email}`} onClick={() => void copyInvitation(invitation)}>Copy link</Button>}
          <Button type="button" variant="outline" size="sm" disabled={pending} aria-label={`Revoke the invitation for ${invitation.email}`} onClick={() => setToRevoke(invitation)}>Revoke</Button>
        </div></div>) : <p className="text-sm text-muted-foreground">No invitations are waiting.</p>}</div>
      <p className="text-sm text-muted-foreground">Members can choose a new password themselves with Forgot password on the sign-in page. A new password does not give a removed member access again.</p>
    </>}
    <AlertDialog open={Boolean(toRevoke)} onOpenChange={(open) => { if (!open) setToRevoke(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Revoke this invitation?</AlertDialogTitle><AlertDialogDescription>The link for {toRevoke?.email} stops working. You can invite this person again later.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { const id = encodeURIComponent(toRevoke?.id ?? ""); setInviteLink(""); void runAction(() => requestJson(`/api/settings/invitations/${id}`, jsonRequest("DELETE", {})), "Invitation revoked"); }}>Revoke invitation</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}

type IntakeProject = { id: string; name: string };
type IntakeSettings = { project: IntakeProject | null };
const intakeUrl = "/api/issue-intake";

function WorkspaceIntake({ role }: { role: Role }) {
  const [settings, setSettings] = useState<IntakeSettings>();
  const [projects, setProjects] = useState<IntakeProject[]>([]);
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  useUnsaved(Boolean(title || description), "your request");
  const [issueIdentifier, setIssueIdentifier] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void requestJson<IntakeSettings>(intakeUrl)
      .then((result) => {
        setSettings(result);
        setProjectId(result.project?.id ?? "");
      })
      .catch((cause) => setError(cause.message));
    if (role === "Admin") {
      void requestJson<{ projects: (IntakeProject & { archivedAt: string | null })[] }>("/api/projects")
        .then((result) => setProjects(result.projects.filter((project) => !project.archivedAt)))
        .catch((cause) => setError(cause.message));
    }
  }, [role]);

  async function saveDestination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    setIssueIdentifier("");
    try {
      setSettings(await requestJson<IntakeSettings>(intakeUrl, jsonRequest("PATCH", { projectId })));
      setMessage("Intake destination saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the intake destination.");
    } finally {
      setPending(false);
    }
  }

  async function submitIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const expectedProjectId = settings?.project?.id;
    if (!expectedProjectId || pending) return;
    setPending(true);
    setError("");
    setMessage("");
    setIssueIdentifier("");
    try {
      const issue = await requestJson<{ identifier: string }>(intakeUrl, jsonRequest("POST", { title, description, expectedProjectId }));
      setIssueIdentifier(issue.identifier);
      setTitle("");
      setDescription("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit the issue.");
      if (cause instanceof ApiError && cause.status === 409) {
        try {
          const current = await requestJson<IntakeSettings>(intakeUrl, { cache: "no-store" });
          setSettings(current);
          setProjectId(current.project?.id ?? "");
        } catch {
          setError("Could not refresh the intake destination. Your draft is still here. Try submitting again.");
        }
      }
    } finally {
      setPending(false);
    }
  }

  return <section id="issue-intake" aria-labelledby="issue-intake-heading" className="grid gap-4 border-t pt-5">
    <h3 id="issue-intake-heading" className="font-medium">Issue intake</h3>
    {role === "Admin" && <form className="grid gap-3 sm:max-w-xl" onSubmit={saveDestination}>
      <div className="space-y-2">
        <Label htmlFor="intake-project">Destination project</Label>
        <NativeSelect id="intake-project" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={projectId}
          onChange={(event) => setProjectId(event.target.value)} disabled={!settings || pending || !projects.length} required>
          <option value="" disabled>Choose an active project</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </NativeSelect>
      </div>
      <Button type="submit" variant="outline" className="w-fit" disabled={!settings || pending || !projectId || projectId === settings.project?.id || !projects.some((project) => project.id === projectId)}>Save destination</Button>
    </form>}
    {settings && !settings.project && <p className="text-sm text-muted-foreground">Issue intake needs an active destination project.</p>}
    {settings && (settings.project || title || description) && <form className="grid gap-3 sm:max-w-xl" onSubmit={submitIssue}>
      {settings.project && <p className="text-sm text-muted-foreground">New requests go to {settings.project.name}.</p>}
      <div className="space-y-2">
        <Label htmlFor="intake-title">Title</Label>
        <Input id="intake-title" value={title} maxLength={200} disabled={pending} onChange={(event) => setTitle(event.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="intake-description">Description</Label>
        <Textarea id="intake-description" value={description} maxLength={20000} disabled={pending} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <Button type="submit" className="w-fit" disabled={pending || !settings.project || !title.trim()}>Submit issue</Button>
    </form>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {issueIdentifier && <p role="status" className="text-sm">Issue <a className="underline" href={`/issue/${encodeURIComponent(issueIdentifier)}`}>{issueIdentifier}</a> submitted.</p>}
  </section>;
}

type WorkspaceDetails = { name: string; issueKeyPrefix: string };
const detailsOf = ({ name, issueKeyPrefix }: WorkspaceDetails): WorkspaceDetails => ({ name, issueKeyPrefix });
const changedFrom = (values: WorkspaceDetails, from: WorkspaceDetails): Partial<WorkspaceDetails> => ({
  ...(values.name === from.name ? {} : { name: values.name }),
  ...(values.issueKeyPrefix === from.issueKeyPrefix ? {} : { issueKeyPrefix: values.issueKeyPrefix }),
});

export function WorkspaceSettings({ role, name, email }: { role: Role; name: string; email: string }) {
  const [workspaceName, setWorkspaceName] = useState("");
  const [prefix, setPrefix] = useState("TT");
  // What these edits started from.
  const [saved, setSaved] = useState<WorkspaceDetails | null>(null);
  const [conflict, setConflict] = useState<{ current: WorkspaceDetails; fields: Array<keyof WorkspaceDetails> } | null>(null);
  const [prefixQuestion, setPrefixQuestion] = useState(false);
  const details = { name: workspaceName.trim(), issueKeyPrefix: prefix };
  useUnsaved(Boolean(saved) && (workspaceName !== saved?.name || prefix !== saved.issueKeyPrefix), "the workspace details");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [signOutPending, setSignOutPending] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    void requestJson<{ workspace: { name: string; issueKeyPrefix: string } }>("/api/settings/workspace")
      .then((result) => { setSaved(detailsOf(result.workspace)); setWorkspaceName(result.workspace.name); setPrefix(result.workspace.issueKeyPrefix); })
      .catch((loadError) => setError(loadError.message));
  }, []);

  function show(current: WorkspaceDetails) {
    setSaved(current);
    setWorkspaceName(current.name);
    setPrefix(current.issueKeyPrefix);
  }

  async function saveWorkspace(values: WorkspaceDetails, from: WorkspaceDetails) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      // A change to another field is joined. The same field changed twice is the person's decision.
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const { workspace } = await requestJson<{ workspace: WorkspaceDetails }>("/api/settings/workspace", jsonRequest("PUT", { ...values, from }));
          show(detailsOf(workspace));
          setMessage("Workspace settings saved.");
          return;
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.status === 409 && cause.current)) throw cause;
          const current = detailsOf(cause.current as WorkspaceDetails);
          const fields = changedByBoth(changedFrom(values, from), from, current);
          if (fields.length) { setConflict({ current, fields }); return; }
          values = { ...current, ...changedFrom(values, from) };
          from = current;
        }
      }
      setError("The workspace details keep changing. Your change is still here; try saving again.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save workspace settings");
    } finally {
      setPending(false);
    }
  }

  function settle(keepMine: boolean) {
    if (!conflict || !saved) return;
    const mine = changedFrom(details, saved);
    if (!keepMine) for (const field of conflict.fields) delete mine[field];
    const values = { ...conflict.current, ...mine };
    setConflict(null);
    show(conflict.current);
    setWorkspaceName(values.name);
    setPrefix(values.issueKeyPrefix);
    if (Object.keys(mine).length) void saveWorkspace(values, conflict.current);
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    try {
      await changeNativePassword(email, currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      forgetUnsaved();
      window.location.assign("/login?sessionEnded=1");
    } catch (saveError) {
      setError(nativeError(saveError));
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    setSignOutPending(true);
    setSignOutError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message || "Could not sign out");
      forgetUnsaved();
      window.location.assign("/login");
    } catch (signOutActionError) {
      setSignOutError(signOutActionError instanceof Error ? signOutActionError.message : "Could not sign out");
    } finally {
      setSignOutPending(false);
    }
  }

  return <section className="space-y-6">
    <div className="space-y-1"><h2 className="text-lg font-semibold">Workspace</h2><p className="text-sm text-muted-foreground">Signed in as {name} · {email}</p></div>
    <form className="grid gap-4 sm:max-w-xl" onSubmit={(event) => {
      event.preventDefault();
      if (!saved) return;
      if (prefix !== saved.issueKeyPrefix) setPrefixQuestion(true);
      else void saveWorkspace(details, saved);
    }}>
      <div className="space-y-2"><Label htmlFor="workspace-name">Workspace name</Label><Input id="workspace-name" maxLength={120} value={workspaceName} disabled={role !== "Admin"} onChange={(event) => setWorkspaceName(event.target.value)} required /></div>
      <div className="space-y-2"><Label htmlFor="issue-prefix">Issue key prefix</Label><Input id="issue-prefix" maxLength={8} value={prefix} disabled={role !== "Admin"} onChange={(event) => setPrefix(event.target.value.toUpperCase())} required /></div>
      {role === "Admin" && <Button type="submit" className="w-fit" disabled={pending}>Save workspace</Button>}
    </form>
    <AlertDialog open={prefixQuestion} onOpenChange={setPrefixQuestion}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Change the issue prefix?</AlertDialogTitle><AlertDialogDescription>{saved?.issueKeyPrefix}-12 becomes {prefix}-12, for every issue and everyone in this workspace. Links with the old prefix keep working.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { if (saved) void saveWorkspace(details, saved); }}>Change prefix</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <Dialog open={Boolean(conflict)} onOpenChange={(open) => { if (!open) { setConflict(null); setError("Not saved yet. Your change is still here."); } }}>
      <DialogContent><DialogHeader><DialogTitle>Someone else changed this</DialogTitle><DialogDescription>Your change is still here. Compare the two values, then choose one.</DialogDescription></DialogHeader>
        {conflict?.fields.map((field) => <div key={field} className="grid gap-3 rounded-md border p-3 text-sm"><p className="font-medium">{field === "name" ? "Workspace name" : "Issue key prefix"}</p><div><p className="text-xs text-muted-foreground">Your value</p><p className="break-words">{details[field]}</p></div><div><p className="text-xs text-muted-foreground">Latest value</p><p className="break-words">{conflict.current[field]}</p></div></div>)}
        <DialogFooter><Button type="button" variant="outline" onClick={() => settle(false)}>Take the other values</Button><Button type="button" onClick={() => settle(true)}>Keep my changes</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <WorkspaceIntake role={role} />
    <div className="border-t pt-5"><h3 className="font-medium">Change your password</h3><p className="mt-1 text-sm text-muted-foreground">After changing your password, sign in again on every device.</p>
      <form className="mt-4 grid gap-4 sm:max-w-xl" onSubmit={changePassword}>
        <div className="space-y-2"><Label htmlFor="current-password">Current password</Label><Input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></div>
        <div className="space-y-2"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></div>
        <Button type="submit" variant="outline" className="w-fit" disabled={pending}>Update password</Button>
      </form>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}
    <div className="border-t pt-5"><h3 className="font-medium">Sign out</h3><p className="mt-1 text-sm text-muted-foreground">Sign out of this workspace on this device.</p>
      <Button type="button" variant="outline" className="mt-4 w-fit" disabled={signOutPending} onClick={() => beforeLeaving(() => void signOut())}>Sign out</Button>
      {signOutError && <p role="alert" className="mt-2 text-sm text-destructive">{signOutError}</p>}
    </div>
  </section>;
}
