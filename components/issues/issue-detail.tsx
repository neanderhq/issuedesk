"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, ArrowLeft, Check, Ellipsis, Eye, EyeOff, LoaderCircle, Maximize2, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { DatePicker } from "@/components/date-field";
import { Choice, Confirm, Problem, StatusBadge, useSlow, type Option } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { LabelPicker } from "@/components/labels/label-picker";
import { useFindKnown, useKnownState } from "@/components/known";
import { announceChange, useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { sessionFetch } from "@/components/session/session";
import { useUnsaved } from "@/components/session/unsaved";
import { FormattedText } from "@/components/text/formatted-text";
import { pictureDeleted, settlePictures, useAddedPictures } from "@/components/text/pictures";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { useRecordPlace, useViewer } from "@/components/workspace-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ControlLabel } from "@/components/ui/native-controls";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/date-format";
import { deletedIssueDays } from "@/lib/deleted-issues";
import { joinLabelIds } from "@/lib/label-colors";
import { picturesIn, tickTask, type Task } from "@/lib/markdown";
import { isIssueClosure, isTerminalIssueStatus } from "@/lib/issue-status";
import { CommentBox } from "./comment-box";
import { deletionText, restoreHint } from "./deleted-issues";
import { GitHubPullRequest } from "./github-pull-request";
import { IssueLink, issuePage } from "./issue-address";
import { ApiError, archiveIssue, deleteIssue, getIssue, issuePriorities, issueStatuses, requestJson, restoreDeletedIssue, restoreIssue, updateIssueField, type DeletedIssue, type IssueActivity, type IssueComment, type IssueEditableField, type IssueFieldValue, type IssueRecord, type IssueRelatedLink, type IssueRelation, type IssueStatus } from "./issue-api";
import { useIssueOptions } from "./issue-options";
import { memberOptions } from "./issue-table";

/** `loaded` is false while only the issue itself is known, from the list it was opened from. */
type DetailData = { loaded: boolean; issue: IssueRecord; issues: IssueRecord[]; children: IssueRecord[]; relations: IssueRelation[]; relatedLinks: IssueRelatedLink[]; comments: IssueComment[]; activity: IssueActivity[]; following: boolean };
type IssueAttachment = { id: string; fileName: string; contentType: string; size: number; uploadedById: string | null; uploaderName: string; createdAt: string; canDelete: boolean };
type Drafts = Partial<Record<IssueEditableField, string | number | string[] | null>>;
type IssueDraftBase = { version: number; value: IssueFieldValue };

const fieldNames: Record<IssueEditableField, string> = { title: "title", description: "description", status: "status", priority: "priority", assigneeId: "assignee", dueDate: "due date", estimate: "estimate", projectId: "project", secondaryProjectId: "secondary project", milestoneId: "milestone", parentIssueId: "parent issue", labelIds: "labels" };
/** Text somebody typed stays when a save fails. Everything else goes back to what is saved. */
const isText = (field: IssueEditableField) => field === "title" || field === "description";

function issueFieldValue(issue: IssueRecord, field: IssueEditableField): IssueFieldValue {
  return field === "labelIds" ? issue.labels.map((label) => label.id) : issue[field] as IssueFieldValue;
}

function sameIssueFieldValue(left: IssueFieldValue, right: IssueFieldValue) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function dateText(date: string) {
  return formatDateTime(date);
}

function fileSizeText(size: number) {
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB"];
  let value = size / 1024;
  let unit = units[0];
  if (value >= 1024) {
    value /= 1024;
    unit = units[1];
  }
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 py-1"><Label className="text-xs text-muted-foreground">{label}</Label><div className="min-w-0">{children}</div></div>;
}

function Panel({ title, note, label, children }: { title: string; note?: ReactNode; label?: string; children: ReactNode }) {
  return <section data-panel="" aria-label={label ?? title} className="grid min-w-0 content-start gap-3 p-4 sm:p-6">
    <div className="flex min-h-6 flex-wrap items-center justify-between gap-2"><h2 data-panel-title="">{title}</h2>{note !== undefined && <span className="text-xs text-muted-foreground">{note}</span>}</div>
    {children}
  </section>;
}

const none = (label: string): Option => ({ value: "none", label });
const issueOptions = (issues: IssueRecord[]): Option[] => issues.map((item) => ({ value: item.id, label: `${item.identifier} · ${item.title}` }));

/** What a list on another page already knows about this issue. */
function useKnownIssue(identifier: string): DetailData | null {
  const find = useFindKnown();
  const [known] = useState(() => {
    const here = (issue: { identifier: string }) => issue.identifier === identifier;
    const listed = find<IssueRecord[]>("issues:", (rows) => rows.some(here));
    const board = find<{ issues: Array<Omit<IssueRecord, "status"> & { sharedStatus: IssueStatus }> }>("board:", ({ issues }) => issues.some(here));
    const card = board?.issues.find(here);
    const issue = listed?.find(here) ?? (card && { ...card, status: card.sharedStatus });
    return issue ? { loaded: false, issue, issues: [], children: [], relations: [], relatedLinks: [], comments: [], activity: [], following: false } : null;
  });
  return known;
}

/** An issue: in the drawer over a list, or as a page of its own. */
export function IssueDetail({ identifier, drawer }: { identifier: string; drawer?: { close: () => void } }) {
  const { userId, role } = useViewer();
  const { members, projects, milestones, cycles, labels } = useIssueOptions();
  const [data, setData] = useKnownState<DetailData | null>(`issue:${identifier}`, useKnownIssue(identifier));
  const [drafts, setDrafts] = useState<Drafts>({});
  const [titleError, setTitleError] = useState("");
  const [editingDescription, setEditingDescription] = useState(false);
  const [tickError, setTickError] = useState<{ comment: string | null; text: string } | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState("");
  const [loadError, setLoadError] = useState("");
  const [issueNotFound, setIssueNotFound] = useState(false);
  const [savingField, setSavingField] = useState<IssueEditableField | "cycle" | "relation" | "archive" | "restore" | "delete" | null>(null);
  const [cycleDraft, setCycleDraft] = useState<string | null>(null);
  const [cycleError, setCycleError] = useState("");
  const [deleted, setDeleted] = useState<DeletedIssue | null>(null);
  const [deleteQuestionOpen, setDeleteQuestionOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [archiveConfirmationOpen, setArchiveConfirmationOpen] = useState(false);
  const [fieldError, setFieldError] = useState<{ field: IssueEditableField; message: string; value: IssueFieldValue } | null>(null);
  const [fieldConflict, setFieldConflict] = useState<{ field: IssueEditableField; current: IssueRecord; theirs: IssueFieldValue; mine: IssueFieldValue } | null>(null);
  const [commentText, setCommentText] = useState("");
  const [commentError, setCommentError] = useState("");
  const [editingComment, setEditingComment] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentConflict, setCommentConflict] = useState<{ current: IssueComment; mine: string } | null>(null);
  const commentDraftBase = useRef<IssueComment | null>(null);
  const [savingComment, setSavingComment] = useState(false);
  const [commentToDelete, setCommentToDelete] = useState<IssueComment | null>(null);
  const [attachments, setAttachments] = useState<IssueAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState("");
  const [selectedAttachment, setSelectedAttachment] = useState<File | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<string | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [fileInText, setFileInText] = useState<{ file: IssueAttachment; places: string } | null>(null);
  const [newBlocker, setNewBlocker] = useState("none");
  const [newBlocked, setNewBlocked] = useState("none");
  const [newRelatedIssue, setNewRelatedIssue] = useState("none");
  const [relationError, setRelationError] = useState("");
  const [relatedLinkError, setRelatedLinkError] = useState("");
  const [childTitle, setChildTitle] = useState("");
  const [childError, setChildError] = useState("");
  const [childSaving, setChildSaving] = useState(false);
  const issueRef = useRef<IssueRecord | null>(data?.issue ?? null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const draftBases = useRef<Partial<Record<IssueEditableField, IssueDraftBase>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const savedComments = useRef(new Map<string, IssueComment>());
  const ticksWaiting = useRef(0);

  function trackDraft(field: IssueEditableField) {
    const current = issueRef.current;
    if (!draftBases.current[field] && current) draftBases.current[field] = { version: current.version, value: issueFieldValue(current, field) };
  }
  function clearDraft(field: IssueEditableField) {
    delete draftBases.current[field];
  }
  function dropDraft(field: IssueEditableField, sent?: IssueFieldValue) {
    // A newer choice in the same field is still on its way and stays on screen.
    setDrafts((current) => { if (sent !== undefined && current[field] !== sent) return current; const next = { ...current }; delete next[field]; return next; });
  }
  const showIssue = useCallback((updated: IssueRecord) => {
    issueRef.current = updated;
    setData((current) => current && { ...current, issue: updated, issues: current.issues.map((row) => row.id === updated.id ? updated : row) });
  }, [setData]);

  const loadAttachments = useCallback(async (issueId: string) => {
    setAttachmentError("");
    try {
      const result = await requestJson<{ attachments: IssueAttachment[] }>(`/api/issues/${encodeURIComponent(issueId)}/attachments`);
      setAttachments(result.attachments);
    } catch (cause) {
      setAttachmentError(cause instanceof Error ? cause.message : "Attachments could not be loaded.");
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const id = issueRef.current?.id ?? (await getIssue(identifier)).id;
      const path = `/api/issues/${encodeURIComponent(id)}`;
      const [found, { issues }, children, { relations }, { links }, { comments }, { activity }, { following }] = await Promise.all([
        getIssue(id),
        requestJson<{ issues: IssueRecord[] }>("/api/issues"),
        requestJson<{ issues: IssueRecord[] }>(`${path}/sub-issues`),
        requestJson<{ relations: IssueRelation[] }>(`${path}/relations`),
        requestJson<{ links: IssueRelatedLink[] }>(`${path}/related-links`),
        requestJson<{ comments: IssueComment[] }>(`${path}/comments`),
        requestJson<{ activity: IssueActivity[] }>(`${path}/activity`),
        requestJson<{ following: boolean }>(`${path}/follow`),
        loadAttachments(id),
      ]);
      const listed = issues.find((row) => row.id === id) ?? found;
      // A save that finished meanwhile is newer than this answer.
      const issue = issueRef.current && issueRef.current.version > listed.version ? issueRef.current : listed;
      issueRef.current = issue;
      setData({ loaded: true, issue, issues: issues.map((row) => row.id === id ? issue : row), children: children.issues, relations, relatedLinks: links, comments, activity, following });
      setLoadError("");
      setIssueNotFound(false);
      setDeleted(null);
    } catch (failure) {
      // Any part can be the first to say that the issue is gone. The issue itself says who deleted it.
      const cause = failure instanceof ApiError && failure.status === 410 && !failure.current ? await getIssue(issueRef.current?.id ?? identifier).then(() => failure, (told) => told) : failure;
      if (cause instanceof ApiError && cause.status === 410 && cause.current) { setDeleted(cause.current as DeletedIssue); setLoadError(""); }
      else if (cause instanceof ApiError && cause.status === 404) setIssueNotFound(true);
      else setLoadError(cause instanceof Error ? cause.message : "The issue could not be loaded.");
    }
  }, [identifier, loadAttachments, setData]);
  const reloadActivity = useCallback(async (issueId: string) => {
    const latest = await requestJson<{ activity: IssueActivity[] }>(`/api/issues/${encodeURIComponent(issueId)}/activity`).catch(() => null);
    if (latest) setData((current) => current && { ...current, activity: latest.activity });
  }, [setData]);

  useLiveUpdates(load, false);
  useEffect(() => { void load(); }, [load]);

  const issue = data?.issue;
  const isArchived = Boolean(issue?.archivedAt);
  const activeIssues = data?.issues.filter((item) => !item.archivedAt && item.id !== issue?.id) ?? [];
  const byId = useMemo(() => new Map(data?.issues.map((item) => [item.id, item])), [data?.issues]);
  const linkedIssueIds = new Set(data?.relatedLinks.map((link) => link.issueId));
  const relatedCandidates = activeIssues.filter((item) => !linkedIssueIds.has(item.id));
  const finishedCycle = cycles.find((cycle) => cycle.id === issue?.cycleId)?.status === "Completed" && isTerminalIssueStatus(issue?.status ?? "");
  const editedComment = data?.comments.find((comment) => comment.id === editingComment);
  useUnsaved(!savingField && ((editingDescription && descriptionDraft !== issue?.description) || (drafts.title !== undefined && drafts.title !== issue?.title)), "this issue");
  useUnsaved(!savingComment && Boolean(commentText.trim() || (editedComment && commentDraft !== editedComment.body)), "your comment");
  const added = useAddedPictures();
  const ownPictures = [...added.values()].filter((picture) => picture.issueId === issue?.id);
  useUnsaved(ownPictures.some((picture) => picture.kept && (picture.state === "sending" || picture.state === "failed")), "a picture that is not uploaded");
  const descriptionProblem = useTextProblem(descriptionDraft);
  const editProblem = useTextProblem(commentDraft);
  const arrived = ownPictures.filter((picture) => picture.state === "sent").length;
  useEffect(() => { if (arrived && issueRef.current) void loadAttachments(issueRef.current.id); }, [arrived, loadAttachments]);
  // Pictures that ended up in no text do not stay behind as files of the issue.
  const texts = useRef<{ saved: string[]; drafts: string[] }>({ saved: [], drafts: [] });
  useEffect(() => { texts.current = { saved: [issue?.description ?? "", ...(data?.comments ?? []).map((comment) => comment.body)], drafts: [commentText, editingDescription ? descriptionDraft : "", editingComment ? commentDraft : ""] }; });
  const settle = useCallback((...justSaved: string[]) => { if (issueRef.current) settlePictures(issueRef.current.id, [...texts.current.saved, ...texts.current.drafts, ...justSaved]); }, []);
  useEffect(() => settle(), [settle, editingDescription, editingComment]);
  useEffect(() => () => { if (issueRef.current) settlePictures(issueRef.current.id, texts.current.saved); }, []);
  useUnsaved(!childSaving && Boolean(childTitle.trim()), "the sub-issue");
  const childrenDone = data?.children.filter((child) => child.status === "Done").length ?? 0;
  const links = (data?.relations ?? []).map((relation) => {
    const blocks = relation.blockerIssueId === issue?.id;
    return { id: relation.id, blocks, related: relation.issue };
  }).sort((a, b) => Number(a.blocks) - Number(b.blocks));
  const isBlocked = Boolean(issue && !isIssueClosure(issue.status) && (data?.loaded ? links.some(({ blocks, related }) => !blocks && !isTerminalIssueStatus(related.status) && !related.archivedAt) : issue.isBlocked));

  /** The new value shows at once. One save at a time: the next starts from what the last one left. */
  function saveField(field: IssueEditableField, value: IssueFieldValue, onLatest?: (latest: IssueRecord) => IssueFieldValue) {
    if (!issueRef.current || issueRef.current.archivedAt) return Promise.resolve();
    trackDraft(field);
    // Labels are ticked one after another, by several people: each press is a change to what is saved by then.
    const before = field === "labelIds" ? drafts.labelIds ?? issueFieldValue(issueRef.current, field) : undefined;
    setDrafts((current) => ({ ...current, [field]: value }));
    setFieldError(null);
    const change = before ? (latest: IssueRecord) => joinLabelIds(before as string[], value as string[], latest.labels.map((label) => label.id)) : onLatest;
    const run = queue.current.then(() => sendField(field, value, change));
    queue.current = run;
    return run;
  }

  /** With `change`, the save is a step on top of whatever is saved by then, not a value that replaces it. */
  async function sendField(field: IssueEditableField, value: IssueFieldValue, change?: (latest: IssueRecord) => IssueFieldValue) {
    const latestIssue = issueRef.current!;
    const base = draftBases.current[field] ?? { version: latestIssue.version, value: issueFieldValue(latestIssue, field) };
    setSavingField(field);
    const failed = (message: string) => {
      if (!isText(field) || change) { clearDraft(field); dropDraft(field); }
      if (isText(field) && change) setTickError({ comment: null, text: message });
      else setFieldError({ field, message, value });
    };
    let requestVersion = base.version;
    let requestIssue = latestIssue;
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const updated = await updateIssueField({ ...requestIssue, version: requestVersion }, field, change ? change(requestIssue) : value);
          clearDraft(field);
          showIssue(updated);
          dropDraft(field, value);
          if (field === "description" && !change) { settle(updated.description); setEditingDescription(false); }
          announceChange();
          void reloadActivity(updated.id);
          return;
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.status === 409 && cause.current && typeof cause.current === "object")) throw cause;
          const current = cause.current as IssueRecord;
          const theirs = issueFieldValue(current, field);
          showIssue(current);
          if (change) { requestIssue = current; requestVersion = current.version; continue; }
          if (!sameIssueFieldValue(base.value, theirs) || (field === "projectId" && current.milestoneId !== latestIssue.milestoneId)) {
            setFieldConflict({ field, current, theirs, mine: value });
            return;
          }
          requestIssue = current;
          requestVersion = current.version;
        }
      }
      failed("This issue keeps changing.");
    } catch (cause) {
      failed(cause instanceof Error ? cause.message : "The change could not be saved.");
    } finally { setSavingField(null); }
  }

  /** Ticks an item where it stands in the latest text, so that two people never undo each other. */
  function tickDescription(task: Task, checked: boolean) {
    if (!issueRef.current) return;
    setTickError(null);
    const shown = String(drafts.description ?? issueRef.current.description);
    void saveField("description", tickTask(shown, task, checked) ?? shown, (latest) => ticked(latest.description, task, checked));
  }

  function tickComment(comment: IssueComment, task: Task, checked: boolean) {
    setTickError(null);
    const show = (change: (item: IssueComment) => IssueComment) => setData((current) => current ? { ...current, comments: current.comments.map((item) => item.id === comment.id ? change(item) : item) } : current);
    show((item) => ({ ...item, body: tickTask(item.body, task, checked) ?? item.body }));
    queue.current = queue.current.then(async () => {
      let latest = savedComments.current.get(comment.id) ?? comment;
      try {
        for (let attempt = 0; ; attempt += 1) {
          try {
            latest = await requestJson<IssueComment>(`/api/comments/${encodeURIComponent(comment.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: ticked(latest.body, task, checked), version: latest.version }) });
            break;
          } catch (cause) {
            if (attempt === 3 || !(cause instanceof ApiError && cause.status === 409 && cause.current && typeof cause.current === "object")) throw cause;
            latest = cause.current as IssueComment;
          }
        }
      } catch (cause) { setTickError({ comment: comment.id, text: cause instanceof Error ? cause.message : "The item could not be saved." }); }
      savedComments.current.set(comment.id, latest);
      ticksWaiting.current -= 1;
      // With another tick on its way, the text on screen is already ahead.
      if (!ticksWaiting.current) { const all = savedComments.current; savedComments.current = new Map(); setData((current) => current ? { ...current, comments: current.comments.map((item) => all.has(item.id) ? { ...item, ...all.get(item.id)! } : item) } : current); }
    });
    ticksWaiting.current += 1;
  }

  async function keepIssueConflict() {
    if (!fieldConflict) return;
    const { field, current, mine } = fieldConflict;
    draftBases.current[field] = { version: current.version, value: issueFieldValue(current, field) };
    issueRef.current = current;
    setFieldConflict(null);
    await saveField(field, mine);
  }

  function takeIssueConflict() {
    if (!fieldConflict) return;
    const { field, current } = fieldConflict;
    setFieldConflict(null);
    clearDraft(field);
    showIssue(current);
    dropDraft(field);
    if (field === "description") { setDescriptionDraft(current.description); setEditingDescription(false); }
    announceChange();
  }

  // Closing the box decides nothing: the text stays, and saving asks again.
  function leaveIssueConflict() {
    if (!fieldConflict) return;
    const { field, mine } = fieldConflict; setFieldConflict(null);
    setFieldError({ field, message: "Your change is still here.", value: mine });
  }

  async function assignCycle(targetCycleId: string) {
    const latestIssue = issueRef.current;
    if (!latestIssue || latestIssue.archivedAt) return;
    const nextCycleId = targetCycleId === "none" ? null : targetCycleId;
    if (nextCycleId === latestIssue.cycleId) return;
    const source = cycles.find((cycle) => cycle.id === latestIssue.cycleId);
    const target = cycles.find((cycle) => cycle.id === nextCycleId);
    if ((source?.status === "Completed" && isTerminalIssueStatus(latestIssue.status)) || target?.status === "Completed") {
      setCycleError("Completed cycles are read-only. Choose an upcoming or active cycle.");
      return;
    }
    setCycleDraft(targetCycleId);
    setSavingField("cycle");
    setCycleError("");
    try {
      const issues = [{ id: latestIssue.id, version: latestIssue.version }];
      const send = (path: string, method: string, body: object) => requestJson(`/api/cycles/${encodeURIComponent(path.split("/")[0])}/${path.split("/")[1]}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!latestIssue.cycleId) await send(`${nextCycleId}/issues`, "POST", { issues });
      else if (!nextCycleId) await send(`${latestIssue.cycleId}/issues`, "DELETE", { issues });
      else await send(`${latestIssue.cycleId}/move`, "POST", { targetCycleId: nextCycleId, issues });
      announceChange();
    } catch (cause) {
      setCycleError(cause instanceof ApiError && cause.status === 409
        ? "This issue or cycle changed meanwhile. The latest is shown now; choose again."
        : cause instanceof Error ? cause.message : "The cycle assignment could not be saved.");
    }
    await load();
    setCycleDraft(null);
    setSavingField(null);
  }

  async function changeArchiveState(restore: boolean) {
    const currentIssue = issueRef.current;
    if (!currentIssue) return;
    setSavingField(restore ? "restore" : "archive");
    setLoadError("");
    try {
      showIssue(restore ? await restoreIssue(currentIssue) : await archiveIssue(currentIssue));
      setArchiveConfirmationOpen(false);
      setDrafts({});
      draftBases.current = {};
      announceChange();
      await load();
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : `The issue could not be ${restore ? "restored" : "archived"}.`);
    } finally {
      setSavingField(null);
    }
  }

  async function changeDeleted(restore: boolean) {
    const currentIssue = issueRef.current;
    if (!restore && !currentIssue) return;
    setSavingField(restore ? "restore" : "delete");
    setLoadError(""); setDeleteError("");
    try {
      if (restore) await restoreDeletedIssue(deleted!.id);
      else {
        // What is being saved belongs to the issue that goes.
        await queue.current;
        await deleteIssue(issueRef.current!);
        setDrafts({}); draftBases.current = {}; setEditingDescription(false); setFieldError(null);
      }
      announceChange();
      await load();
      setDeleteQuestionOpen(false);
    } catch (cause) {
      // Somebody changed the issue since this page loaded. Show the latest before asking again.
      const changed = cause instanceof ApiError && cause.status === 409;
      if (changed || (cause instanceof ApiError && cause.status === 410)) { await load(); setDeleteQuestionOpen(false); }
      if (changed) setLoadError("Someone else changed this issue. Look at the latest version, then delete it again.");
      else if (!(cause instanceof ApiError && cause.status === 410)) (restore ? setLoadError : setDeleteError)(cause instanceof Error ? cause.message : `The issue could not be ${restore ? "restored" : "deleted"}.`);
    } finally {
      setSavingField(null);
    }
  }

  function fieldValue<T extends IssueFieldValue>(field: IssueEditableField, fallback: T): T {
    return Object.prototype.hasOwnProperty.call(drafts, field) ? drafts[field] as T : fallback;
  }

  async function toggleFollow() {
    if (!issue || !data) return;
    const { following } = data;
    const show = (next: boolean) => setData((current) => current && { ...current, following: next });
    show(!following);
    try {
      show((await requestJson<{ following: boolean }>(`/api/issues/${encodeURIComponent(issue.id)}/follow`, { method: following ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).following);
      void reloadActivity(issue.id);
    } catch (cause) { show(following); setLoadError(cause instanceof Error ? cause.message : "Follow preference could not be saved."); }
  }

  async function addRelation(blockerIssueId: string, blockedIssueId: string) {
    if (!issue || isArchived) return;
    setSavingField("relation"); setRelationError("");
    try {
      await requestJson(`/api/issues/${encodeURIComponent(issue.id)}/relations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ blockerIssueId, blockedIssueId }) });
      const [result, issueRows, activity] = await Promise.all([
        requestJson<{ relations: IssueRelation[] }>(`/api/issues/${encodeURIComponent(issue.id)}/relations`),
        requestJson<{ issues: IssueRecord[] }>("/api/issues"),
        requestJson<{ activity: IssueActivity[] }>(`/api/issues/${encodeURIComponent(issue.id)}/activity`),
      ]);
      setData((current) => current ? { ...current, relations: result.relations, issues: issueRows.issues, activity: activity.activity } : current);
      setNewBlocker("none"); setNewBlocked("none");
      announceChange();
    } catch (cause) { setRelationError(cause instanceof Error ? cause.message : "The dependency could not be added."); }
    finally { setSavingField(null); }
  }

  async function removeRelation(relationId: string) {
    if (!issue || isArchived) return;
    setSavingField("relation"); setRelationError("");
    try {
      await requestJson(`/api/issues/${encodeURIComponent(issue.id)}/relations/${encodeURIComponent(relationId)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
      const [issueRows, activity] = await Promise.all([
        requestJson<{ issues: IssueRecord[] }>("/api/issues"),
        requestJson<{ activity: IssueActivity[] }>(`/api/issues/${encodeURIComponent(issue.id)}/activity`),
      ]);
      setData((current) => current ? { ...current, relations: current.relations.filter((relation) => relation.id !== relationId), issues: issueRows.issues, activity: activity.activity } : current);
      announceChange();
    } catch (cause) { setRelationError(cause instanceof Error ? cause.message : "The dependency could not be removed."); }
    finally { setSavingField(null); }
  }

  async function saveRelatedLink(linkId?: string) {
    if (!issue || isArchived) return;
    const path = `/api/issues/${encodeURIComponent(issue.id)}/related-links`;
    setSavingField("relation");
    setRelatedLinkError("");
    try {
      await requestJson(linkId ? `${path}/${encodeURIComponent(linkId)}` : path, {
        method: linkId ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(linkId ? {} : { relatedIssueId: newRelatedIssue }),
      });
      const { links } = await requestJson<{ links: IssueRelatedLink[] }>(path);
      setData((current) => current?.issue.id === issue.id ? { ...current, relatedLinks: links } : current);
      setNewRelatedIssue("none");
    } catch (cause) {
      setRelatedLinkError(cause instanceof Error ? cause.message : "The related link could not be saved.");
    } finally {
      setSavingField(null);
    }
  }

  async function createChildIssue() {
    if (!issue || isArchived || !childTitle.trim() || childSaving) return;
    setChildSaving(true); setChildError("");
    try {
      await requestJson(`/api/issues/${encodeURIComponent(issue.id)}/sub-issues`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: childTitle.trim() }),
      });
      const [children, issueRows, activity] = await Promise.all([
        requestJson<{ issues: IssueRecord[] }>(`/api/issues/${encodeURIComponent(issue.id)}/sub-issues`),
        requestJson<{ issues: IssueRecord[] }>("/api/issues"),
        requestJson<{ activity: IssueActivity[] }>(`/api/issues/${encodeURIComponent(issue.id)}/activity`),
      ]);
      setData((current) => current ? { ...current, children: children.issues, issues: issueRows.issues, activity: activity.activity } : current);
      setChildTitle("");
      announceChange();
    } catch (cause) { setChildError(cause instanceof Error ? cause.message : "The sub-issue could not be created."); }
    finally { setChildSaving(false); }
  }

  async function postComment(mentionedUserIds: string[]) {
    if (!issue || isArchived || !commentText.trim() || savingComment) return false;
    setSavingComment(true); setCommentError("");
    try {
      await requestJson(`/api/issues/${encodeURIComponent(issue.id)}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: commentText.trim(), mentionedUserIds }) });
      settle(commentText);
      setCommentText("");
    } catch (cause) {
      setCommentError(cause instanceof Error ? cause.message : "Your comment could not be posted.");
      setSavingComment(false);
      return false;
    }
    // The comment is saved. If showing it fails now, the next live update brings it.
    try {
      const [comments, activity] = await Promise.all([
        requestJson<{ comments: IssueComment[] }>(`/api/issues/${encodeURIComponent(issue.id)}/comments`),
        requestJson<{ activity: IssueActivity[] }>(`/api/issues/${encodeURIComponent(issue.id)}/activity`),
      ]);
      setData((current) => current ? { ...current, comments: comments.comments, activity: activity.activity } : current);
    } catch { /* See above. */ }
    setSavingComment(false);
    return true;
  }

  async function deleteComment() {
    if (!commentToDelete) return;
    setSavingComment(true); setCommentError("");
    try {
      await requestJson(`/api/comments/${encodeURIComponent(commentToDelete.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: commentToDelete.version }) });
      setData((current) => current ? { ...current, comments: current.comments.filter((comment) => comment.id !== commentToDelete.id) } : current);
    } catch (cause) { setCommentError(cause instanceof Error ? cause.message : "The comment could not be deleted."); }
    finally { setCommentToDelete(null); setSavingComment(false); }
  }

  async function saveComment(comment: IssueComment, body: string) {
    if (body === comment.body) { setEditingComment(null); setCommentDraft(""); return; }
    setSavingComment(true); setCommentError("");
    try {
      const updated = await requestJson<IssueComment>(`/api/comments/${encodeURIComponent(comment.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: body.trim(), version: comment.version }) });
      setData((current) => current ? { ...current, comments: current.comments.map((item) => item.id === updated.id ? { ...item, ...updated } : item) } : current);
      settle(updated.body);
      setEditingComment(null); setCommentDraft(""); setCommentConflict(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && cause.current && typeof cause.current === "object") {
        const current = cause.current as IssueComment;
        setCommentConflict({ current, mine: body });
      } else setCommentError(cause instanceof Error ? cause.message : "The comment could not be saved.");
    } finally { setSavingComment(false); }
  }

  async function resolveCommentConflict(keepMine: boolean) {
    if (!commentConflict) return;
    const pending = commentConflict; setCommentConflict(null);
    if (keepMine) { await saveComment(pending.current, pending.mine); return; }
    setData((current) => current ? { ...current, comments: current.comments.map((item) => item.id === pending.current.id ? pending.current : item) } : current);
    setEditingComment(null); setCommentDraft("");
  }

  async function uploadAttachment() {
    if (!issue || isArchived || !selectedAttachment || uploadingAttachment) return;
    setUploadingAttachment(true);
    setAttachmentError("");
    try {
      const form = new FormData();
      form.append("file", selectedAttachment);
      const url = `/api/issues/${encodeURIComponent(issue.id)}/attachments`;
      const response = await sessionFetch(url, { method: "POST", body: form });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        throw new ApiError(result.error ?? "The file could not be uploaded.", response.status);
      }
      setSelectedAttachment(null);
      if (attachmentInputRef.current) attachmentInputRef.current.value = "";
      await load();
    } catch (cause) {
      setAttachmentError(cause instanceof Error ? cause.message : "The file could not be uploaded.");
    } finally {
      setUploadingAttachment(false);
    }
  }

  /** Where a file is part of a text. Deleting it leaves a gap there, so that is asked first. */
  function askToDelete(attachment: IssueAttachment) {
    const shows = (text: string) => picturesIn(text).has(attachment.id);
    const inComments = data?.comments.filter((comment) => shows(comment.body)).length ?? 0;
    const places = [...(shows(issue?.description ?? "") || shows(descriptionDraft) ? ["the description"] : []), ...(inComments ? [inComments === 1 ? "a comment" : `${inComments} comments`] : []), ...(shows(commentText) || shows(commentDraft) ? ["the comment you are writing"] : [])];
    if (places.length) setFileInText({ file: attachment, places: places.join(" and ") }); else void deleteAttachment(attachment);
  }

  async function deleteAttachment(attachment: IssueAttachment) {
    if (!issue || isArchived || !attachment.canDelete || deletingAttachmentId) return;
    setDeletingAttachmentId(attachment.id);
    setAttachmentError("");
    try {
      await requestJson(`/api/attachments/${encodeURIComponent(attachment.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      pictureDeleted(attachment.id);
      await load();
    } catch (cause) {
      setAttachmentError(cause instanceof Error ? cause.message : "The file could not be deleted.");
    } finally {
      setFileInText(null);
      setDeletingAttachmentId(null);
    }
  }

  async function downloadAttachment(attachment: IssueAttachment) {
    if (downloadingAttachmentId) return;
    setDownloadingAttachmentId(attachment.id);
    setAttachmentError("");
    try {
      const url = `/api/attachments/${encodeURIComponent(attachment.id)}`;
      const response = await sessionFetch(url);
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new ApiError(result.error ?? "The file could not be downloaded.", response.status);
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = attachment.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (cause) {
      setAttachmentError(cause instanceof Error ? cause.message : "The file could not be downloaded.");
    } finally {
      setDownloadingAttachmentId(null);
    }
  }

  useRecordPlace(drawer ? undefined : deleted?.identifier ?? issue?.identifier, deleted || issue?.archivedAt ? "archive" : issue?.status === "Backlog" ? "backlog" : "board");
  const failed = issueNotFound || (Boolean(loadError) && !data);
  const slow = useSlow(!data?.loaded && !failed && !deleted);
  const savingSlow = useSlow(savingField !== null && savingField !== "relation");
  const busy = savingField === "archive" || savingField === "restore" || savingField === "delete" || savingField === "relation";
  const locked = busy || isArchived;

  const canDelete = role === "Admin" || issue?.creatorId === userId;

  const badges = !deleted && <>
    {isArchived && <StatusBadge>Archived</StatusBadge>}{isBlocked && <StatusBadge>Blocked</StatusBadge>}
    {savingSlow && <span role="status" className="flex items-center gap-1 text-xs text-muted-foreground"><LoaderCircle data-loader="spin" className="size-3" />Saving</span>}
  </>;
  const actions = !deleted && issue && <>
    {data.loaded && <Button variant="outline" aria-label={data.following ? "Unfollow" : "Follow"} onClick={() => void toggleFollow()}>{data.following ? <><EyeOff /><span>Unfollow</span></> : <><Eye /><span>Follow</span></>}</Button>}
    {isArchived ? <Button variant="outline" aria-label="Restore issue" disabled={busy} onClick={() => void changeArchiveState(true)}><ArchiveRestore /><span>{savingField === "restore" ? "Restoring…" : "Restore issue"}</span></Button> : <Button variant="outline" aria-label="Archive" disabled={busy} onClick={() => setArchiveConfirmationOpen(true)}><Archive /><span>Archive</span></Button>}
    {data.loaded && canDelete && <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="icon" disabled={busy} aria-label="More actions"><Ellipsis /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {drawer && <DropdownMenuItem asChild className="phone-only"><Link href={issuePage(identifier)} prefetch={false}><Maximize2 />Open as a page</Link></DropdownMenuItem>}
        <DropdownMenuItem variant="destructive" onSelect={() => { setDeleteError(""); setDeleteQuestionOpen(true); }}><Trash2 />Delete issue</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>}
  </>;
  const frame = (content: ReactNode) => drawer ? <>
    <header className="drawer-head">
      <DialogTitle>{issue?.identifier ?? identifier}</DialogTitle>{badges}
      <div className="drawer-head-actions">
        {actions}
        {!failed && !deleted && <Button variant="ghost" size="icon" asChild className={data?.loaded && canDelete ? "wide-only" : undefined}><Link href={issuePage(identifier)} prefetch={false} aria-label="Open as a page" title="Open as a page"><Maximize2 /></Link></Button>}
        <Button variant="ghost" size="icon" aria-label="Close" onClick={drawer.close}><X /></Button>
      </div>
    </header>
    <div className="drawer-body">{content}</div>
  </> : <div className="w-full min-w-0">{content}</div>;

  if (deleted) return frame(<section className="notice-page">
    {drawer ? <h3>{deleted.identifier} was deleted</h3> : <h1>{deleted.identifier} was deleted</h1>}
    <p className="notice-name">{deleted.title}</p>
    <p>{deletionText(deleted)}{!deleted.canRestore && ` ${restoreHint}`}</p>
    {loadError && <p role="alert" className="text-destructive!">{loadError}</p>}
    <div>
      {deleted.canRestore && <Button disabled={savingField === "restore"} onClick={() => void changeDeleted(true)}><ArchiveRestore />{savingField === "restore" ? "Restoring…" : "Restore issue"}</Button>}
      <Button asChild variant="outline"><Link href="/archive/deleted">Deleted issues</Link></Button>
    </div>
  </section>);
  if (issueNotFound || !issue) return frame(failed
    ? <div className="grid min-w-0 gap-4">
      <Problem title={issueNotFound ? "Issue not found" : "Could not load issue"} retry={() => { setIssueNotFound(false); setLoadError(""); void load(); }}>{issueNotFound ? "This issue could not be found. It may have been removed or the link may be incorrect." : loadError}</Problem>
      {!drawer && <Button asChild variant="outline" className="w-fit"><Link href="/list"><ArrowLeft />Back to issues</Link></Button>}
    </div>
    : slow && <ContentLoader label="Loading issue" />);

  const title = fieldValue("title", issue.title);
  const estimate = fieldValue("estimate", issue.estimate);
  const dueDate = fieldValue("dueDate", issue.dueDate);
  const projectId = fieldValue("projectId", issue.projectId);
  // Moving to another project clears the milestone.
  const milestoneId = projectId === issue.projectId ? fieldValue("milestoneId", issue.milestoneId) : null;
  const selectedLabelIds = fieldValue("labelIds", issue.labels.map((label) => label.id)) as string[];
  const archivedCurrentProject = projects.find((project) => project.id === issue.projectId && project.archivedAt);
  const projectOptions = projects.filter((project) => !project.archivedAt).map((project) => ({ value: project.id, label: project.name }));
  const pick = (field: IssueEditableField) => (value: string) => void saveField(field, value === "none" ? null : value);
  /** A list may still be loading, but the chosen value has a name to show. */
  const withChosen = (options: Option[], value: string | null) => !value || options.some((option) => option.value === value) ? options : [...options, { value, label: valueText("projectId", value) }];
  function valueText(field: IssueEditableField, value: IssueFieldValue): string {
    if (field === "assigneeId") return value ? members.find((member) => member.id === value)?.name ?? "Former member" : "Unassigned";
    if (Array.isArray(value)) return value.map((id) => labels.find((label) => label.id === id)?.name ?? "Label").join(", ") || "No labels";
    if (value === null || value === "") return "Empty";
    if (field === "parentIssueId") return byId.get(String(value))?.identifier ?? "Another issue";
    if (field.endsWith("Id")) return [...projects, ...milestones].find((item) => item.id === value)?.name ?? "…";
    return String(value);
  }
  const description = String(fieldValue("description", issue.description));
  const leaveDescription = () => { setEditingDescription(false); setFieldError(null); clearDraft("description"); dropDraft("description"); };
  const editDescription = () => { trackDraft("description"); setTickError(null); setDescriptionDraft(issue.description); setEditingDescription(true); };
  const cannotEdit = locked || savingField === "description";
  const conflictValue = (value: IssueFieldValue) => fieldConflict!.field === "description" && value ? <FormattedText value={String(value)} /> : <p className="break-words">{valueText(fieldConflict!.field, value)}</p>;
  const savingProblem = fieldError && <Problem title={isText(fieldError.field) ? `The ${fieldNames[fieldError.field]} isn’t saved yet` : `Not saved. The ${fieldNames[fieldError.field]} is back to what it was.`} retry={() => void saveField(fieldError.field, fieldError.value)}>{fieldError.message}</Problem>;

  return <>
    {frame(<div className="grid w-full min-w-0 gap-5">
      {isArchived && <Alert><Archive /><AlertTitle>Archived issue</AlertTitle><AlertDescription>This issue is read-only until it is restored. Its details, attachments, and history are preserved.</AlertDescription></Alert>}
      {loadError && <Problem title="Something needs attention" retry={() => void load()} label="Reload">{loadError}</Problem>}
      <div className="flex min-w-0 flex-wrap items-start gap-3">
        <div className="grid min-w-0 flex-1 basis-72 gap-1">
          {!drawer && <h1 className="sr-only">{issue.title}</h1>}
          <Textarea
            rows={1}
            aria-label="Issue title"
            aria-invalid={Boolean(titleError)}
            aria-describedby={titleError ? "issue-title-error" : undefined}
            maxLength={200}
            value={title}
            disabled={locked}
            onChange={(event) => {
              // A long title wraps, but it stays one line of text.
              const next = event.target.value.replace(/\s*\n\s*/g, " ");
              trackDraft("title");
              setDrafts((current) => ({ ...current, title: next }));
              if (next.trim()) setTitleError("");
            }}
            onBlur={() => {
              if (!title.trim()) {
                setTitleError("Enter an issue title. Your previous title is still saved.");
                return;
              }
              setTitleError("");
              if (title !== issue.title) void saveField("title", title.trim());
            }}
            onKeyDown={(event) => { if (event.key !== "Enter") return; event.preventDefault(); event.currentTarget.blur(); }}
            className="-ml-1 h-auto min-h-9 w-[calc(100%+0.25rem)] resize-none border-0 bg-transparent! px-1 py-0.5 text-2xl! leading-8! font-semibold! tracking-tight shadow-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
          />
          {titleError && <p id="issue-title-error" role="alert" className="text-sm text-destructive">{titleError}</p>}
        </div>
        {!drawer && <div className="flex min-h-9 flex-wrap items-center gap-2">{badges}{actions}</div>}
      </div>
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="grid min-w-0 content-start gap-5">
          <section data-panel="" aria-label="Description" className="grid min-w-0 gap-3 p-4 sm:p-6">
            <div className="flex min-h-9 flex-wrap items-center justify-between gap-2"><h2 data-panel-title="">Description</h2>
              {!editingDescription && issue.description && <Button variant="ghost" disabled={cannotEdit} onClick={editDescription}><Pencil />Edit description</Button>}
            </div>
            {tickError?.comment === null && <p role="alert" className="text-xs text-destructive">{tickError.text}</p>}
            {editingDescription ? <>
              <TextEditor id="issue-description" label="Description" focusOnStart value={descriptionDraft} disabled={isArchived} pictures={issue.id} onChange={(value) => { trackDraft("description"); setDescriptionDraft(value); }} />
              <div className="flex flex-wrap gap-2"><Button disabled={cannotEdit || Boolean(descriptionProblem)} title={descriptionProblem?.text} onClick={() => { if (descriptionDraft === (draftBases.current.description?.value ?? issue.description)) leaveDescription(); else void saveField("description", descriptionDraft); }}><Check />Save description</Button><Button variant="outline" disabled={busy} onClick={leaveDescription}>Cancel</Button></div>
            </> : description ? <div className="min-w-0" onDoubleClick={(event) => { if (!cannotEdit && !(event.target as HTMLElement).closest("button, a")) editDescription(); }}><FormattedText value={description} onTick={locked ? undefined : tickDescription} /></div>
              : <Button variant="ghost" className="w-fit" disabled={locked} onClick={editDescription}><Plus />Add a description…</Button>}
          </section>
          {fieldError && isText(fieldError.field) && savingProblem}

          {!data.loaded ? slow && <ContentLoader label="Loading the rest of the issue" /> : <>
            <Panel title="Attachments" note={`${attachments.length}/10`}>
              {isArchived ? <p className="text-xs text-muted-foreground">Attachments are read-only while the issue is archived.</p> : <div className="flex min-w-0 flex-wrap items-center gap-2">
                <input ref={attachmentInputRef} type="file" className="min-w-0 flex-1 basis-60" accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.md,.csv,.json,.docx,.xlsx" aria-label="Choose a file to attach" disabled={uploadingAttachment || attachments.length >= 10} onChange={(event) => setSelectedAttachment(event.target.files?.[0] ?? null)} />
                <Button variant="outline" disabled={!selectedAttachment || uploadingAttachment || attachments.length >= 10} onClick={() => void uploadAttachment()}>{uploadingAttachment ? <><LoaderCircle data-loader="spin" />Uploading…</> : <><Paperclip />Upload file</>}</Button>
              </div>}
              {attachmentError && <Problem title="Attachment error">{attachmentError}</Problem>}
              {attachments.length ? <ul className="divide-y">{attachments.map((attachment) => <li key={attachment.id} className="flex min-w-0 flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1 basis-48"><p className="text-sm font-medium [overflow-wrap:anywhere]">{attachment.fileName}</p><p className="mt-0.5 text-xs text-muted-foreground">{fileSizeText(attachment.size)} · Uploaded by {attachment.uploaderName} · {dateText(attachment.createdAt)}</p></div>
                <Button variant="outline" disabled={downloadingAttachmentId !== null} onClick={() => void downloadAttachment(attachment)}>{downloadingAttachmentId === attachment.id ? <><LoaderCircle data-loader="spin" />Downloading…</> : "Download"}</Button>
                {attachment.canDelete && <Button size="icon" variant="ghost" aria-label={`Delete ${attachment.fileName}`} disabled={isArchived || deletingAttachmentId !== null} onClick={() => askToDelete(attachment)}>{deletingAttachmentId === attachment.id ? <LoaderCircle data-loader="spin" /> : <Trash2 />}</Button>}
              </li>)}</ul> : !attachmentError && <p className="text-sm text-muted-foreground">No attachments yet.</p>}
              {attachments.length >= 10 && !isArchived && <p className="text-xs text-muted-foreground">This issue has reached the 10-attachment limit.</p>}
            </Panel>

            <Panel title="Sub-issues" note={`${childrenDone} of ${data.children.length} complete`}>
              {data.children.length ? <div className="divide-y">{data.children.map((child) => <IssueLink key={child.id} identifier={child.identifier} className="flex min-h-11 min-w-0 flex-wrap items-center gap-2 py-2 text-sm group"><span className="text-xs text-muted-foreground">{child.identifier}</span><span className="min-w-0 flex-1 group-hover:underline [overflow-wrap:anywhere]">{child.title}</span><StatusBadge>{child.status}</StatusBadge></IssueLink>)}</div> : <p className="text-sm text-muted-foreground">No sub-issues yet.</p>}
              {data.children.length > 0 && <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round(childrenDone / data.children.length * 100)}%` }} /></div>}
              {!isArchived && <div className="flex min-w-0 flex-wrap gap-2">
                <Input className="min-w-0 flex-1 basis-48" aria-label="New sub-issue title" value={childTitle} maxLength={200} onChange={(event) => setChildTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void createChildIssue(); } }} placeholder="Add a sub-issue…" />
                <Button variant="outline" disabled={childSaving || !childTitle.trim()} onClick={() => void createChildIssue()}><Plus />Add sub-issue</Button>
              </div>}{childError && <p role="alert" className="text-xs text-destructive">{childError}</p>}
            </Panel>

            <Panel title="Dependencies">
              {links.length ? <div className="grid gap-1">{links.map(({ id, blocks, related }) => <div key={id} className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">{blocks ? "Blocks" : "Blocked by"}</span><IssueLink className="min-w-0 flex-1 basis-40 hover:underline [overflow-wrap:anywhere]" identifier={related.identifier}>{related.identifier} · {related.title}</IssueLink>{related.archivedAt && <StatusBadge>Archived</StatusBadge>}<StatusBadge>{related.status}</StatusBadge>
                <Button size="icon" variant="ghost" aria-label={blocks ? "Remove blocking relation" : "Remove blocker"} disabled={locked} onClick={() => void removeRelation(id)}><X /></Button>
              </div>)}</div> : <p className="text-sm text-muted-foreground">No blocking dependencies.</p>}
              {relationError && <p role="alert" className="text-sm text-destructive">{relationError}</p>}
              {!isArchived && <>
                <div className="flex min-w-0 flex-wrap gap-2"><div className="min-w-0 flex-1 basis-48"><Choice label="Choose an issue that blocks this issue" value={newBlocker} onChange={setNewBlocker} options={[none("Blocked by…"), ...issueOptions(activeIssues.filter((item) => !data.relations.some((relation) => relation.blockerIssueId === item.id && relation.blockedIssueId === issue.id)))]} /></div><Button variant="outline" disabled={busy || newBlocker === "none"} onClick={() => void addRelation(newBlocker, issue.id)}>Add blocker</Button></div>
                <div className="flex min-w-0 flex-wrap gap-2"><div className="min-w-0 flex-1 basis-48"><Choice label="Choose an issue this issue blocks" value={newBlocked} onChange={setNewBlocked} options={[none("Blocks…"), ...issueOptions(activeIssues.filter((item) => !data.relations.some((relation) => relation.blockerIssueId === issue.id && relation.blockedIssueId === item.id)))]} /></div><Button variant="outline" disabled={busy || newBlocked === "none"} onClick={() => void addRelation(issue.id, newBlocked)}>Add blocked issue</Button></div>
              </>}
            </Panel>

            <Panel title="Related issues">
              {data.relatedLinks.length ? <ul className="grid gap-1">{data.relatedLinks.map((link) => <li key={link.id} className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <IssueLink className="min-w-0 flex-1 basis-40 hover:underline [overflow-wrap:anywhere]" identifier={link.identifier}>{link.identifier} · {link.title}</IssueLink>
                {link.archivedAt && <StatusBadge>Archived</StatusBadge>}
                <Button size="icon" variant="ghost" aria-label={`Remove related link to ${link.identifier}`} disabled={locked || Boolean(link.archivedAt)} onClick={() => void saveRelatedLink(link.id)}><X /></Button>
              </li>)}</ul> : <p className="text-sm text-muted-foreground">No related issues.</p>}
              {!isArchived && <div className="flex min-w-0 flex-wrap gap-2">
                <div className="min-w-0 flex-1 basis-48"><Choice label="Choose a related issue" value={newRelatedIssue} disabled={busy || !relatedCandidates.length} onChange={setNewRelatedIssue} options={[none("Choose an issue…"), ...issueOptions(relatedCandidates)]} /></div>
                <Button variant="outline" disabled={busy || !relatedCandidates.some((item) => item.id === newRelatedIssue)} onClick={() => void saveRelatedLink()}>Add related link</Button>
              </div>}
              {relatedLinkError && <p role="alert" className="text-xs text-destructive">{relatedLinkError}</p>}
            </Panel>

            <Panel title="Activity">
              {data.activity.length ? <ol className="grid gap-3">{data.activity.map((entry) => <li key={entry.id} className="grid min-w-0 grid-cols-[0.5rem_minmax(0,1fr)] gap-2 text-xs"><span className="mt-1.5 size-2 rounded-full bg-muted-foreground/50" /><div className="min-w-0 break-words"><span className="font-medium">{entry.actorName ?? "A former member"}</span> {activityText(entry)}<div className="mt-0.5 text-muted-foreground">{dateText(entry.createdAt)}</div></div></li>)}</ol> : <p className="text-sm text-muted-foreground">No activity yet.</p>}
            </Panel>
          </>}
        </div>

        <aside className="grid min-w-0 content-start gap-5">
          <Panel title="Details">
            {fieldError && !isText(fieldError.field) && savingProblem}
            <div className="grid min-w-0 gap-1">
              <Field label="Status"><Choice label="Status" value={fieldValue("status", issue.status)} disabled={locked} onChange={(value) => void saveField("status", value)} options={issueStatuses.map((value) => ({ value, label: value }))} /></Field>
              <Field label="Priority"><Choice label="Priority" value={fieldValue("priority", issue.priority)} disabled={locked} onChange={(value) => void saveField("priority", value)} options={issuePriorities.map((value) => ({ value, label: value }))} /></Field>
              <Field label="Assignee"><Choice label="Assignee" value={fieldValue("assigneeId", issue.assigneeId) ?? "none"} placeholder="Former member" disabled={locked} onChange={pick("assigneeId")} options={memberOptions(members)} /></Field>
              <Field label="Due date"><DatePicker label="Due date" placeholder="Add a date" value={dueDate ?? ""} disabled={locked} onChange={(value) => { trackDraft("dueDate"); setDrafts((current) => ({ ...current, dueDate: value || null })); }} onDone={(value) => { if ((value || null) !== issue.dueDate) void saveField("dueDate", value || null); }} /></Field>
              <Field label="Estimate"><Input aria-label="Estimate" type="number" min={0} max={100} step={1} placeholder="Points" value={estimate ?? ""} disabled={locked} onChange={(event) => { trackDraft("estimate"); const next = event.target.value === "" ? null : Number(event.target.value); setDrafts((current) => ({ ...current, estimate: next })); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} onBlur={() => { if (estimate !== issue.estimate) void saveField("estimate", estimate); }} /></Field>
              <Field label="Cycle"><Choice label="Cycle" value={cycleDraft ?? issue.cycleId ?? "none"} disabled={locked || finishedCycle || savingField === "cycle"} onChange={(value) => void assignCycle(value)} options={[none("No cycle"), ...cycles.map((cycle) => ({ value: cycle.id, label: `${cycle.name} · ${cycle.status}`, disabled: cycle.status === "Completed" && cycle.id !== issue.cycleId }))]} />{cycleError && <p className="mt-1 break-words text-xs text-destructive" role="alert">{cycleError}</p>}{finishedCycle && <p className="mt-1 text-xs text-muted-foreground">Issues in completed cycles are read-only.</p>}</Field>
              <Field label="Project">{archivedCurrentProject && projectId === issue.projectId ? <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 break-words text-sm">{archivedCurrentProject.name} <span className="text-muted-foreground">(archived)</span></span>
                <Button variant="outline" disabled={locked} onClick={() => void saveField("projectId", null)}>Remove</Button>
              </div> : <Choice label="Project" value={projectId ?? "none"} disabled={locked} onChange={(value) => { if ((value === "none" ? null : value) !== projectId) pick("projectId")(value); }} options={withChosen([none("No project"), ...projectOptions], projectId)} />}</Field>
              <Field label="Milestone">{archivedCurrentProject ? <span className="min-w-0 break-words text-sm">{milestoneId ? milestones.find((milestone) => milestone.id === milestoneId)?.name ?? "Milestone" : "No milestone"} <span className="text-muted-foreground">(archived project)</span></span>
                : <Choice label="Milestone" value={milestoneId ?? "none"} disabled={locked || !projectId} onChange={pick("milestoneId")} options={withChosen([none("No milestone"), ...milestones.filter((milestone) => milestone.projectId === projectId).map((milestone) => ({ value: milestone.id, label: milestone.name }))], milestoneId)} />}</Field>
              <Field label="Secondary project"><Choice label="Secondary project" value={fieldValue("secondaryProjectId", issue.secondaryProjectId) ?? "none"} disabled={locked} onChange={pick("secondaryProjectId")} options={[none("None"), ...projects.filter((project) => project.id !== projectId && (!project.archivedAt || project.id === issue.secondaryProjectId)).map((project) => ({ value: project.id, label: `${project.name}${project.archivedAt ? " (archived)" : ""}` }))]} /></Field>
              <Field label="Parent issue"><Choice label="Parent issue" value={fieldValue("parentIssueId", issue.parentIssueId) ?? "none"} placeholder="…" disabled={locked || !data.loaded || data.children.length > 0} onChange={pick("parentIssueId")} options={[none("No parent"), ...issueOptions(activeIssues.filter((item) => !item.parentIssueId || item.id === issue.parentIssueId))]} /></Field>
            </div>
            <Separator /><Field label="Labels"><LabelPicker labels={labels} selected={selectedLabelIds} disabled={locked} inDialog={Boolean(drawer)} onChange={(labelIds) => void saveField("labelIds", labelIds)} /></Field>
          </Panel>
          {data.loaded && <Panel title="Comments" note={data.comments.length}>
            {data.comments.length ? <ol className="grid gap-3">{data.comments.map((comment) => <li key={comment.id} className="min-w-0 rounded-lg bg-muted/50 p-3">
              <div className="flex min-h-9 min-w-0 items-center gap-2 text-xs"><InitialsAvatar id={comment.authorId} name={comment.authorName ?? "A former member"} size="tiny" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{comment.authorName ?? "A former member"}</span><time className="text-muted-foreground">{dateText(comment.createdAt)}</time></span>
                {comment.authorId === userId && !isArchived && editingComment !== comment.id && <Button size="icon" variant="ghost" aria-label="Edit comment" disabled={savingComment} onClick={() => { commentDraftBase.current = comment; setEditingComment(comment.id); setCommentDraft(comment.body); }}><Pencil /></Button>}
                {(comment.authorId === userId || role === "Admin") && !isArchived && editingComment !== comment.id && <Button size="icon" variant="ghost" aria-label="Delete comment" disabled={savingComment} onClick={() => setCommentToDelete(comment)}><Trash2 /></Button>}
              </div>
              {editingComment === comment.id ? <div className="mt-2 grid gap-2"><TextEditor compact focusOnStart label="Edit comment" value={commentDraft} disabled={savingComment} onChange={setCommentDraft} pictures={issue.id} /><div className="flex flex-wrap gap-2"><Button disabled={savingComment || !commentDraft.trim() || Boolean(editProblem)} onClick={() => void saveComment(commentDraftBase.current ?? comment, commentDraft)}>{savingComment ? "Saving…" : "Save comment"}</Button><Button variant="outline" disabled={savingComment} onClick={() => { setEditingComment(null); setCommentDraft(""); }}>Cancel</Button></div></div> : <div className="mt-2 min-w-0"><FormattedText value={comment.body} onTick={comment.authorId === userId && !isArchived ? (task, checked) => tickComment(comment, task, checked) : undefined} />{tickError?.comment === comment.id && <p role="alert" className="mt-1 text-xs text-destructive">{tickError.text}</p>}</div>}
            </li>)}</ol> : <p className="text-sm text-muted-foreground">No comments yet.</p>}
            <CommentBox issueId={issue.id} value={commentText} onChange={setCommentText} members={members.filter((member) => member.id !== userId)} disabled={isArchived} saving={savingComment} error={commentError} onPost={postComment} />
          </Panel>}
          <GitHubPullRequest issueId={issue.id} archived={isArchived} />
        </aside>
      </div>
    </div>)}
    <Dialog open={Boolean(fieldConflict)} onOpenChange={(open) => { if (!open) leaveIssueConflict(); }}>
      <DialogContent><DialogHeader><DialogTitle>Someone else changed this</DialogTitle><DialogDescription>{fieldConflict?.field === "projectId" ? "The project or milestone changed. Keeping your move clears the current milestone." : "Your text is still here. Compare the two values, then keep yours or take the latest value."}</DialogDescription></DialogHeader>
        {fieldConflict && <div className="grid gap-3 rounded-lg border p-3 text-sm"><p className="font-medium first-letter:uppercase">{fieldNames[fieldConflict.field]}</p><div><p className="text-xs text-muted-foreground">Your value</p>{conflictValue(fieldConflict.mine)}</div><div><p className="text-xs text-muted-foreground">Latest value</p>{conflictValue(fieldConflict.theirs)}</div></div>}
        <DialogFooter><Button type="button" variant="outline" onClick={takeIssueConflict}>Take the other value</Button><Button type="button" onClick={() => void keepIssueConflict()}>Keep my value</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(commentConflict)} onOpenChange={(open) => { if (!open) { setCommentConflict(null); setCommentError("Not saved yet. Your change is still here."); } }}>
      <DialogContent><DialogHeader><DialogTitle>Someone else changed this</DialogTitle><DialogDescription>Your comment is still here. Choose which version to keep.</DialogDescription></DialogHeader>
        {commentConflict && <div className="grid gap-3 rounded-md border p-3 text-sm"><div><p className="text-xs text-muted-foreground">Your text</p><FormattedText value={commentConflict.mine} /></div><div><p className="text-xs text-muted-foreground">Latest text</p><FormattedText value={commentConflict.current.body} /></div></div>}
        <DialogFooter><Button variant="outline" onClick={() => void resolveCommentConflict(false)}>Take the other text</Button><Button onClick={() => void resolveCommentConflict(true)}>Keep my text</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={Boolean(commentToDelete)} onOpenChange={(open) => { if (!open && !savingComment) setCommentToDelete(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Delete this comment?</AlertDialogTitle><AlertDialogDescription>This can’t be undone.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={savingComment}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={savingComment} onClick={() => void deleteComment()}>{savingComment ? "Deleting…" : "Delete comment"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={archiveConfirmationOpen} onOpenChange={(open) => { if (!busy) setArchiveConfirmationOpen(open); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Archive {issue.identifier}?</AlertDialogTitle>
          <AlertDialogDescription>The issue and all its details, comments, relations, attachments, and history stay saved. You can restore it from the Archive page.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void changeArchiveState(false)}>{savingField === "archive" ? "Archiving…" : "Archive issue"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <Confirm open={deleteQuestionOpen} title={`Delete ${issue.identifier}?`} action={savingField === "delete" ? "Deleting…" : "Delete issue"} busy={savingField === "delete"} error={deleteError}
      onConfirm={() => void changeDeleted(false)} onClose={() => setDeleteQuestionOpen(false)}>{goesWithIssue(data, attachments.length)}</Confirm>
    <Confirm open={Boolean(fileInText)} title="Delete this file?" action={deletingAttachmentId ? "Deleting…" : "Delete file"} busy={deletingAttachmentId !== null}
      onConfirm={() => { if (fileInText) void deleteAttachment(fileInText.file); }} onClose={() => setFileInText(null)}>{`“${fileInText?.file.fileName}” is shown in ${fileInText?.places}. The text stays, but it will say that the picture is not available. This can’t be undone.`}</Confirm>
  </>;
}

/** The text with one item ticked, or a reason why that is not possible. */
function ticked(text: string, task: Task, checked: boolean) {
  const next = tickTask(text, task, checked);
  if (next === null) throw new Error("Someone else changed this item. The latest text is shown now.");
  return next;
}

/** What a deletion takes along, what it leaves, and how long it can be undone. */
function goesWithIssue(data: DetailData, attachmentCount: number) {
  const counted = (count: number, word: string) => count ? [`${count} ${word}${count === 1 ? "" : "s"}`] : [];
  const along = [...counted(data.comments.length, "comment"), ...counted(attachmentCount, "attachment"), "its history"];
  const waiting = data.relations.filter((relation) => relation.blockerIssueId === data.issue.id && !isTerminalIssueStatus(relation.issue.status) && !relation.issue.archivedAt).length;
  return [
    `It moves to Deleted issues with ${along.length > 1 ? `${along.slice(0, -1).join(", ")} and ${along.at(-1)}` : along[0]}. It can be restored for ${deletedIssueDays} days, then it is removed for good.`,
    ...(data.children.length ? [`Its ${data.children.length === 1 ? "sub-issue stays and stands on its own" : `${data.children.length} sub-issues stay and stand on their own`}.`] : []),
    ...(waiting && !isTerminalIssueStatus(data.issue.status) ? [`${waiting} ${waiting === 1 ? "issue no longer waits" : "issues no longer wait"} for it.`] : []),
  ].join(" ");
}

function activityText(entry: IssueActivity) {
  if (entry.action === "pull_request_automation_enabled") return "enabled completion when the linked pull request merges";
  if (entry.action === "pull_request_automation_disabled") return "disabled pull request completion";
  if (entry.action === "github_completed") return "completed this issue after its linked pull request merged";
  if (entry.action === "pull_request_linked") return "linked a GitHub pull request";
  if (entry.action === "pull_request_unlinked") return "unlinked a GitHub pull request";
  if (entry.action === "created") return "created this issue";
  if (entry.action === "attachment_added") return "added an attachment";
  if (entry.action === "attachment_removed") return "removed an attachment";
  if (entry.action === "commented") return "commented";
  if (entry.action === "comment_edited") return "edited a comment";
  if (entry.action === "comment_deleted") return "deleted a comment";
  if (entry.action === "archived") return "archived this issue";
  if (entry.action === "deleted") return "deleted this issue";
  if (entry.action === "restored" || entry.action === "undeleted") return "restored this issue";
  if (entry.action.startsWith("blocking_relation_")) return entry.action.endsWith("added") ? "updated a blocking dependency" : "removed a blocking dependency";
  if (entry.action === "sub_issue_added") return "added a sub-issue";
  if (entry.action === "reordered") return "moved this issue";
  if (entry.field === "status" && typeof entry.previousValue === "string" && typeof entry.nextValue === "string") {
    return `updated status from ${entry.previousValue} to ${entry.nextValue}`;
  }
  if (entry.field === "labels") return "changed the labels";
  if (entry.field === "secondaryProjectId") return entry.nextValue ? "updated the secondary project" : "removed the secondary project";
  return `updated ${entry.field ?? "this issue"}`;
}
