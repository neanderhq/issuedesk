"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ContentLoader } from "@/components/content-loader";
import { Choice, SettingsCard, StatusBadge, useSlow } from "@/components/family";
import { IssueLink } from "@/components/issues/issue-address";
import { useIssueOptions } from "@/components/issues/issue-options";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useKnownState } from "@/components/known";
import { PictureSetting } from "@/components/picture-setting";
import { SettingRow, SettingRows } from "@/components/setting-row";
import { useWorkspace } from "@/components/workspace-context";
import { ApiError, requestJson } from "@/components/issues/issue-api";
import { useUnsaved } from "@/components/session/unsaved";
import { changedByBoth } from "@/lib/open-draft";

type Role = "Admin" | "Member";
function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

type IntakeProject = { id: string; name: string };
type IntakeSettings = { project: IntakeProject | null };
const intakeUrl = "/api/issue-intake";

function WorkspaceIntake({ role }: { role: Role }) {
  const [settings, setSettings] = useKnownState<IntakeSettings | null>("intake", null);
  const projects = useIssueOptions().projects.filter((project) => !project.archivedAt);
  // Until somebody chooses another one, the saved project is the chosen one.
  const [chosen, setChosen] = useState<string | null>(null);
  const projectId = chosen ?? settings?.project?.id ?? "";
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  useUnsaved(Boolean(title || description), "your request");
  const [issueIdentifier, setIssueIdentifier] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void requestJson<IntakeSettings>(intakeUrl)
      .then(setSettings)
      .catch((cause) => setError(cause.message));
  }, [setSettings]);

  async function saveDestination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    setIssueIdentifier("");
    try {
      setSettings(await requestJson<IntakeSettings>(intakeUrl, jsonRequest("PATCH", { projectId })));
      setChosen(null);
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
          setChosen(null);
        } catch {
          setError("Could not refresh the intake destination. Your draft is still here. Try submitting again.");
        }
      }
    } finally {
      setPending(false);
    }
  }

  const notes = error ? <p role="alert" className="text-destructive">{error}</p> : message ? <p role="status">{message}</p>
    : issueIdentifier && <p role="status">Issue <IssueLink className="underline" identifier={issueIdentifier}>{issueIdentifier}</IssueLink> submitted.</p>;
  const sending = Boolean(settings && (settings.project || title || description));

  return <SettingsCard id="issue-intake" title="Issue intake" description="Anyone here can send a request. It becomes an issue in one project.">
    {role === "Admin" && <SettingRows inset onSubmit={saveDestination} foot={<>
      {(!sending || message) && notes}
      <Button type="submit" variant="outline" disabled={!settings || pending || !projectId || projectId === settings.project?.id || !projects.some((project) => project.id === projectId)}>Save destination</Button>
    </>}>
      <SettingRow id="intake-project" control="field" label="Destination project" help={!settings ? undefined : settings.project ? `New requests go to ${settings.project.name}.` : "Choose where new requests go. Nobody can send one until then."}>
        <Choice id="intake-project" label="Destination project" placeholder="Choose an active project" value={projectId} onChange={setChosen} disabled={!settings || pending || !projects.length} options={projects.map((project) => ({ value: project.id, label: project.name }))} />
      </SettingRow>
    </SettingRows>}
    {sending && <SettingRows inset onSubmit={submitIssue} foot={<>
      {(role !== "Admin" || !message) && notes}
      <Button type="submit" disabled={pending || !settings?.project || !title.trim()}>Submit issue</Button>
    </>}>
      <SettingRow id="intake-title" control="field" label="Title" help={role === "Admin" || !settings?.project ? "What you need, in a few words." : `New requests go to ${settings.project.name}.`}><Input id="intake-title" value={title} maxLength={200} disabled={pending} onChange={(event) => setTitle(event.target.value)} required /></SettingRow>
      <div data-setting-row="wide"><div><label htmlFor="intake-description">Description</label></div><div data-setting-value=""><Textarea id="intake-description" value={description} maxLength={20000} disabled={pending} onChange={(event) => setDescription(event.target.value)} /></div></div>
    </SettingRows>}
    {settings && !sending && role !== "Admin" && <p className="settings-card-empty">Requests can be sent once an Admin chooses a project for them.</p>}
    {error && !settings && role !== "Admin" && <div className="settings-card-body">{notes}</div>}
  </SettingsCard>;
}

type WorkspaceDetails = { name: string; issueKeyPrefix: string };
const detailsOf = ({ name, issueKeyPrefix }: WorkspaceDetails): WorkspaceDetails => ({ name, issueKeyPrefix });
const changedFrom = (values: WorkspaceDetails, from: WorkspaceDetails): Partial<WorkspaceDetails> => ({
  ...(values.name === from.name ? {} : { name: values.name }),
  ...(values.issueKeyPrefix === from.issueKeyPrefix ? {} : { issueKeyPrefix: values.issueKeyPrefix }),
});

export function WorkspaceSettings() {
  const { viewer: { role, workspace, logo }, refreshViewer } = useWorkspace();
  async function saveLogo(picture: Blob | null) {
    const body = new FormData();
    if (picture) body.set("file", picture, "logo.png");
    await requestJson("/api/settings/workspace/logo", picture ? { method: "PUT", body } : jsonRequest("DELETE", {}));
    await refreshViewer();
  }
  // What these edits started from. Seen before, it is there at once.
  const [saved, setSaved] = useKnownState<WorkspaceDetails | null>("workspace", null);
  const [emailFrom, setEmailFrom] = useKnownState<string | null | undefined>("email-from", undefined);
  const [edits, setEdits] = useState<Partial<WorkspaceDetails>>({});
  const { name: workspaceName, issueKeyPrefix: prefix } = { name: "", issueKeyPrefix: "", ...saved, ...edits };
  const [conflict, setConflict] = useState<{ current: WorkspaceDetails; fields: Array<keyof WorkspaceDetails> } | null>(null);
  const [prefixQuestion, setPrefixQuestion] = useState(false);
  const details = { name: workspaceName.trim(), issueKeyPrefix: prefix };
  useUnsaved(Boolean(saved) && (workspaceName !== saved?.name || prefix !== saved.issueKeyPrefix), "the workspace details");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const slow = useSlow(!saved && !error);

  useEffect(() => {
    // A field that is being changed keeps what is typed.
    void requestJson<{ workspace: WorkspaceDetails; emailFrom?: string | null }>("/api/settings/workspace")
      .then((result) => { setSaved(detailsOf(result.workspace)); setEmailFrom(result.emailFrom); })
      .catch((loadError) => setError(loadError.message));
  }, [setSaved, setEmailFrom]);

  function show(current: WorkspaceDetails) {
    setSaved(current);
    setEdits({});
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
    setEdits(mine);
    if (Object.keys(mine).length) void saveWorkspace(values, conflict.current);
  }

  return <div className="settings-cards">
    <SettingsCard title="Workspace details" description={role === "Admin" ? "Everyone in this workspace sees them." : "Only Admins can change them."}>
      {role === "Admin" && <SettingRows inset>
        <PictureSetting id="workspace-logo" label="Logo" help="Shown in the menu, on invitations and in emails." picture={logo} empty={<span aria-hidden="true">{workspace.trim().slice(0, 1).toUpperCase()}</span>} onSave={saveLogo} />
      </SettingRows>}
      {!saved && !error ? slow && <div className="settings-card-body"><ContentLoader compact label="Loading the workspace details" /></div>
        : role !== "Admin" ? <SettingRows inset foot={error && <p role="alert" className="text-destructive">{error}</p>}>
          <SettingRow id="workspace-name" label="Workspace name">{workspaceName}</SettingRow>
          <SettingRow id="issue-prefix" label="Issue key prefix" help="The letters before the number of every issue.">{prefix}</SettingRow>
        </SettingRows>
        : <SettingRows inset onSubmit={(event) => {
          event.preventDefault();
          if (!saved) return;
          if (prefix !== saved.issueKeyPrefix) setPrefixQuestion(true);
          else void saveWorkspace(details, saved);
        }} foot={<>
          {error && <p role="alert" className="text-destructive">{error}</p>}{message && <p role="status">{message}</p>}
          <Button type="submit" disabled={pending || !saved}>Save workspace</Button>
        </>}>
          <SettingRow id="workspace-name" control="field" label="Workspace name" help="Shown at the top of the menu."><Input id="workspace-name" aria-describedby="workspace-name-help" maxLength={120} value={workspaceName} disabled={!saved} onChange={(event) => setEdits({ ...edits, name: event.target.value })} required /></SettingRow>
          <SettingRow id="issue-prefix" control="field" label="Issue key prefix" help="The letters before the number of every issue."><Input id="issue-prefix" aria-describedby="issue-prefix-help" maxLength={8} value={prefix} disabled={!saved} onChange={(event) => setEdits({ ...edits, issueKeyPrefix: event.target.value.toUpperCase() })} required /></SettingRow>
        </SettingRows>}
    </SettingsCard>
    {role === "Admin" && emailFrom !== undefined && <SettingsCard title="Email" description="Invitations and news about work are sent from here.">
      <SettingRows inset>
        <SettingRow id="email-state" label="Sending" help={emailFrom ? "Everyone chooses their own emails under Your account." : "Nobody gets an email. Copy an invitation’s link on the Members page and send it yourself."}><StatusBadge tone={emailFrom ? "done" : "quiet"}>{emailFrom ? "On" : "Not set up"}</StatusBadge></SettingRow>
        {emailFrom && <SettingRow id="email-from" label="Sent from" help="Comes with the installation, so it can’t be changed here.">{emailFrom}</SettingRow>}
      </SettingRows>
    </SettingsCard>}
    <WorkspaceIntake role={role} />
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
