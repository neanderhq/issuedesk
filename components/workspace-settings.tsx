"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Choice, SettingsCard } from "@/components/family";
import { IssueLink } from "@/components/issues/issue-address";
import { useIssueOptions } from "@/components/issues/issue-options";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/secret-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useWorkspace } from "@/components/workspace-context";
import { ApiError, requestJson } from "@/components/issues/issue-api";
import { authClient, changeNativePassword, nativeError } from "@/app/auth-client";
import { beforeLeaving, forgetUnsaved, useUnsaved } from "@/components/session/unsaved";
import { changedByBoth } from "@/lib/open-draft";

type Role = "Admin" | "Member";
function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

type IntakeProject = { id: string; name: string };
type IntakeSettings = { project: IntakeProject | null };
const intakeUrl = "/api/issue-intake";

function WorkspaceIntake({ role }: { role: Role }) {
  const [settings, setSettings] = useState<IntakeSettings>();
  const projects = useIssueOptions().projects.filter((project) => !project.archivedAt);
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
  }, []);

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

  return <SettingsCard id="issue-intake" title="Issue intake" description={settings && !settings.project ? "Issue intake needs an active destination project." : "Anyone here can send a request. It becomes an issue in one project."}>
    <div className="settings-card-body form-stack sm:max-w-xl">
      {role === "Admin" && <form className="form-stack" onSubmit={saveDestination}>
        <div className="form-field"><Label htmlFor="intake-project">Destination project</Label>
          <Choice id="intake-project" label="Destination project" placeholder="Choose an active project" value={projectId} onChange={setProjectId} disabled={!settings || pending || !projects.length} options={projects.map((project) => ({ value: project.id, label: project.name }))} /></div>
        <Button type="submit" variant="outline" className="w-fit" disabled={!settings || pending || !projectId || projectId === settings.project?.id || !projects.some((project) => project.id === projectId)}>Save destination</Button>
      </form>}
      {settings && (settings.project || title || description) && <form className="form-stack" onSubmit={submitIssue}>
        {settings.project && <p className="text-sm text-muted-foreground">New requests go to {settings.project.name}.</p>}
        <div className="form-field"><Label htmlFor="intake-title">Title</Label><Input id="intake-title" value={title} maxLength={200} disabled={pending} onChange={(event) => setTitle(event.target.value)} required /></div>
        <div className="form-field"><Label htmlFor="intake-description">Description</Label><Textarea id="intake-description" value={description} maxLength={20000} disabled={pending} onChange={(event) => setDescription(event.target.value)} /></div>
        <Button type="submit" className="w-fit" disabled={pending || !settings.project || !title.trim()}>Submit issue</Button>
      </form>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      {issueIdentifier && <p role="status" className="text-sm">Issue <IssueLink className="underline" identifier={issueIdentifier}>{issueIdentifier}</IssueLink> submitted.</p>}
    </div>
  </SettingsCard>;
}

type WorkspaceDetails = { name: string; issueKeyPrefix: string };
const detailsOf = ({ name, issueKeyPrefix }: WorkspaceDetails): WorkspaceDetails => ({ name, issueKeyPrefix });
const changedFrom = (values: WorkspaceDetails, from: WorkspaceDetails): Partial<WorkspaceDetails> => ({
  ...(values.name === from.name ? {} : { name: values.name }),
  ...(values.issueKeyPrefix === from.issueKeyPrefix ? {} : { issueKeyPrefix: values.issueKeyPrefix }),
});

export function WorkspaceSettings() {
  const { viewer: { role, name, email }, refreshViewer } = useWorkspace();
  const [workspaceName, setWorkspaceName] = useState("");
  const [prefix, setPrefix] = useState("");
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
  const [passwordError, setPasswordError] = useState("");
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
          // The menu shows the name too.
          void refreshViewer();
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
    setPasswordError("");
    try {
      await changeNativePassword(email, currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      forgetUnsaved();
      window.location.assign("/login?sessionEnded=1");
    } catch (saveError) {
      setPasswordError(["auth/invalid-credential", "auth/wrong-password"].includes((saveError as { code?: string }).code ?? "") ? "The current password is wrong. Check it and try again." : nativeError(saveError));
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

  return <div className="settings-cards">
    <SettingsCard title="Workspace details" description={role === "Admin" ? "Everyone in this workspace sees them." : "Only Admins can change them."}>
      <form className="settings-card-body form-stack sm:max-w-xl" onSubmit={(event) => {
        event.preventDefault();
        if (!saved) return;
        if (prefix !== saved.issueKeyPrefix) setPrefixQuestion(true);
        else void saveWorkspace(details, saved);
      }}>
        <div className="form-field"><Label htmlFor="workspace-name">Workspace name</Label><Input id="workspace-name" maxLength={120} value={workspaceName} disabled={role !== "Admin" || !saved} onChange={(event) => setWorkspaceName(event.target.value)} required /></div>
        <div className="form-field"><Label htmlFor="issue-prefix">Issue key prefix</Label><Input id="issue-prefix" maxLength={8} value={prefix} disabled={role !== "Admin" || !saved} onChange={(event) => setPrefix(event.target.value.toUpperCase())} required /></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}
        {role === "Admin" && <Button type="submit" className="w-fit" disabled={pending || !saved}>Save workspace</Button>}
      </form>
    </SettingsCard>
    <WorkspaceIntake role={role} />
    <SettingsCard title="Change your password" description="After changing your password, sign in again on every device.">
      <form className="settings-card-body form-stack sm:max-w-xl" onSubmit={changePassword}>
        <div className="form-field"><Label htmlFor="current-password">Current password</Label><SecretInput what="current password" id="current-password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></div>
        <div className="form-field"><Label htmlFor="new-password">New password</Label><SecretInput what="new password" id="new-password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></div>
        {passwordError && <p role="alert" className="text-sm text-destructive">{passwordError}</p>}
        <Button type="submit" variant="outline" className="w-fit" disabled={pending}>Update password</Button>
      </form>
    </SettingsCard>
    <SettingsCard title="Sign out" description={<>Signed in as {name} · {email}, on this device.</>} actions={<Button type="button" variant="outline" disabled={signOutPending} onClick={() => beforeLeaving(() => void signOut())}>Sign out</Button>}>
      {signOutError && <p role="alert" className="settings-card-body text-sm text-destructive">{signOutError}</p>}
    </SettingsCard>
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
  </div>;
}
