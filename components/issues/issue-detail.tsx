"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { DetailsBox } from "@/components/issues/details-box";
import { PageLink } from "@/components/page-link";
import { Archive, ArchiveRestore, ArrowLeft, Bell, BellOff, BellRing, ChevronDown, Ellipsis, Maximize2, Paperclip, Pencil, Trash2, X } from "lucide-react";
import { ContentLoader, PartLoader } from "@/components/content-loader";
import { Confirm, CountBadge, Problem, StatusBadge, useSlow, type Option } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { LabelInput } from "@/components/labels/label-input";
import { useFindKnown, useKnownState } from "@/components/known";
import { announceChange, useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { sessionFetch } from "@/components/session/session";
import { useSavedOnLeaving, useUnsaved } from "@/components/session/unsaved";
import { FormattedText } from "@/components/text/formatted-text";
import { pictureDeleted, settlePictures, useAddedPictures } from "@/components/text/pictures";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { useTabTitle } from "@/components/tab-title";
import { useRecordPlace, useViewer } from "@/components/workspace-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { afterPress } from "@/lib/after-press";
import { formatDate, formatDateTime } from "@/lib/date-format";
import { deletedIssueDays } from "@/lib/deleted-issues";
import { joinLabelIds } from "@/lib/label-colors";
import { picturesIn, tickTask, type Task } from "@/lib/markdown";
import { isIssueClosure, isTerminalIssueStatus } from "@/lib/issue-status";
import { CommentBox } from "./comment-box";
import { deletionText, restoreHint } from "./deleted-issues";
import { GitHubPullRequest, type PullRequestState } from "./github-pull-request";
import { DetailRow, FlatDate, FlatNumber, FlatSelect, ownEscape, points, PriorityName } from "./inline";
import { issuePage } from "./issue-address";
import { ApiError, archiveIssue, deleteIssue, getIssue, issuePriorities, issueStatuses, requestJson, restoreDeletedIssue, restoreIssue, updateIssueField, type DeletedIssue, type IssueActivity, type IssueComment, type IssueEditableField, type IssueFieldValue, type IssueRecord, type IssueRelatedLink, type IssueRelation, type IssueStatus } from "./issue-api";
import { attachable, FileList, useSendFiles, type IssueAttachment } from "./issue-files";
import { nameOf, useIssueOptions } from "./issue-options";
import { memberOptions } from "./issue-table";
import { LinkedIssues, type LinkedIssue, type LinkKind } from "./linked-issues";
import { PersonName } from "./person-name";
import { SubIssues } from "./sub-issues";

/** `loaded` is false while only the issue itself is known, from the list it was opened from. */
type DetailData = { loaded: boolean; issue: IssueRecord; issues: IssueRecord[]; children: IssueRecord[]; relations: IssueRelation[]; relatedLinks: IssueRelatedLink[]; comments: IssueComment[]; activity: IssueActivity[]; following: boolean; pullRequest: PullRequestState | null };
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
    // The workspace is connected to GitHub or not, whichever issue was open before. So the field is there from the start.
    const github = find<DetailData | null>("issue:", (other) => Boolean(other?.pullRequest))?.pullRequest;
    return issue ? { loaded: false, pullRequest: github ? { ...github, link: null } : null, issue, issues: [], children: [], relations: [], relatedLinks: [], comments: [], activity: [], following: false } : null;
  });
  return known;
}

/** An issue: in the drawer over a list, or as a page of its own. */
export function IssueDetail({ identifier, onClose }: { identifier: string; /** Given in the drawer. */ onClose?: () => void }) {
  const drawer = Boolean(onClose);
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
  const [savingField, setSavingField] = useState<IssueEditableField | "cycle" | "archive" | "restore" | "delete" | null>(null);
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
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<string | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [fileInText, setFileInText] = useState<{ file: IssueAttachment; places: string } | null>(null);
  const [saved, setSaved] = useState(0);
  const [moreFields, setMoreFields] = useState(false);
  const [titleFocus, setTitleFocus] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [wasWriting, setWasWriting] = useState(false);
  const [pressedAt, setPressedAt] = useState<{ left: number; top: number } | null>(null);
  // The person went on while a picture was still on its way: the text is saved when it has arrived.
  const [leftText, setLeftText] = useState(false);
  const issueRef = useRef<IssueRecord | null>(data?.issue ?? null);
  const fileInput = useRef<HTMLInputElement>(null);
  const descriptionButton = useRef<HTMLButtonElement>(null);
  const goBack = useRef(false);
  const draftBases = useRef<Partial<Record<IssueEditableField, IssueDraftBase>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const savedComments = useRef(new Map<string, IssueComment>());
  const ticksWaiting = useRef(0);
  const textSaves = useRef(0);
  const textEnd = useRef<"saved" | "refused" | "asking">("saved");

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
      const [found, { issues }, children, { relations }, { links }, { comments }, { activity }, { following }, pullRequest] = await Promise.all([
        getIssue(id),
        requestJson<{ issues: IssueRecord[] }>("/api/issues"),
        requestJson<{ issues: IssueRecord[] }>(`${path}/sub-issues`),
        requestJson<{ relations: IssueRelation[] }>(`${path}/relations`),
        requestJson<{ links: IssueRelatedLink[] }>(`${path}/related-links`),
        requestJson<{ comments: IssueComment[] }>(`${path}/comments`),
        requestJson<{ activity: IssueActivity[] }>(`${path}/activity`),
        requestJson<{ following: boolean }>(`${path}/follow`),
        // A connection that cannot be read is no reason for a message on every issue.
        requestJson<PullRequestState>(`${path}/pull-request`).catch(() => null),
        loadAttachments(id),
      ]);
      const listed = issues.find((row) => row.id === id) ?? found;
      // A save that finished meanwhile is newer than this answer.
      const issue = issueRef.current && issueRef.current.version > listed.version ? issueRef.current : listed;
      issueRef.current = issue;
      setData((current) => ({ loaded: true, pullRequest: pullRequest ?? (current?.loaded ? current.pullRequest : null), issue, issues: issues.map((row) => row.id === id ? issue : row), children: children.issues, relations, relatedLinks: links, comments, activity, following }));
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
  const finishedCycle = cycles.find((cycle) => cycle.id === issue?.cycleId)?.status === "Completed" && isTerminalIssueStatus(issue?.status ?? "");
  const editedComment = data?.comments.find((comment) => comment.id === editingComment);
  useUnsaved(!savingField && ((editingDescription ? descriptionDraft !== issue?.description : drafts.description !== undefined && drafts.description !== issue?.description) || (drafts.title !== undefined && drafts.title !== issue?.title)), "this issue");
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
  // A text that is still being saved holds its pictures, too.
  useEffect(() => { texts.current = { saved: [issue?.description ?? "", ...(data?.comments ?? []).map((comment) => comment.body)], drafts: [commentText, editingDescription ? descriptionDraft : "", String(drafts.description ?? ""), editingComment ? commentDraft : ""] }; });
  const settle = useCallback((...justSaved: string[]) => { if (issueRef.current) settlePictures(issueRef.current.id, [...texts.current.saved, ...texts.current.drafts, ...justSaved]); }, []);
  useEffect(() => settle(), [settle, editingDescription, editingComment]);
  useEffect(() => () => { if (issueRef.current) settlePictures(issueRef.current.id, texts.current.saved); }, []);
  const files = useSendFiles(issue?.id, attachments.length, async () => { if (issueRef.current) { await loadAttachments(issueRef.current.id); void reloadActivity(issueRef.current.id); } });
  const links: LinkedIssue[] = [
    ...(data?.relations ?? []).map(({ id, blockerIssueId, issue: other }): LinkedIssue => ({ id, kind: blockerIssueId === issue?.id ? "Blocks" : "Blocked by", identifier: other.identifier, title: other.title, status: other.status, archivedAt: other.archivedAt })),
    ...(data?.relatedLinks ?? []).map((link): LinkedIssue => ({ id: link.id, kind: "Related to", identifier: link.identifier, title: link.title, status: byId.get(link.issueId)?.status, archivedAt: link.archivedAt })),
  ];
  const isBlocked = Boolean(issue && !isIssueClosure(issue.status) && (data?.loaded ? links.some((link) => link.kind === "Blocked by" && !isTerminalIssueStatus(link.status ?? "") && !link.archivedAt) : issue.isBlocked));

  /** The new value shows at once. One save at a time: the next starts from what the last one left. */
  function saveField(field: IssueEditableField, value: IssueFieldValue, onLatest?: (latest: IssueRecord) => IssueFieldValue, /** What was on the screen when labels were changed. */ before?: string[]) {
    if (!issueRef.current || issueRef.current.archivedAt) return Promise.resolve();
    trackDraft(field);
    setDrafts((current) => ({ ...current, [field]: value }));
    setFieldError(null);
    const change = before ? (latest: IssueRecord) => joinLabelIds(before, value as string[], latest.labels.map((label) => label.id)) : onLatest;
    const run = queue.current.then(() => sendField(field, value, change));
    queue.current = run;
    if (isText(field)) { textSaves.current += 1; void run.finally(() => { textSaves.current -= 1; }); }
    return run;
  }

  /** With `change`, the save is a step on top of whatever is saved by then, not a value that replaces it. */
  async function sendField(field: IssueEditableField, value: IssueFieldValue, change?: (latest: IssueRecord) => IssueFieldValue) {
    const latestIssue = issueRef.current!;
    const base = draftBases.current[field] ?? { version: latestIssue.version, value: issueFieldValue(latestIssue, field) };
    setSavingField(field);
    textEnd.current = isText(field) && !change ? "refused" : "saved";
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
          textEnd.current = "saved";
          showIssue(updated);
          dropDraft(field, value);
          if (field === "description" && !change) settle(updated.description);
          setSaved((count) => count + 1);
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
            textEnd.current = "asking";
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

  async function reloadPullRequest() {
    const pullRequest = await requestJson<PullRequestState>(`${issuePath}/pull-request`).catch(() => null);
    if (pullRequest) setData((current) => current && { ...current, pullRequest });
    if (issueRef.current) void reloadActivity(issueRef.current.id);
  }

  const issuePath = `/api/issues/${encodeURIComponent(issue?.id ?? "")}`;
  /** Reads again what a new or removed link changes. */
  async function reloadLinks() {
    const [{ relations }, { links }, { issues }, { activity }] = await Promise.all([
      requestJson<{ relations: IssueRelation[] }>(`${issuePath}/relations`),
      requestJson<{ links: IssueRelatedLink[] }>(`${issuePath}/related-links`),
      requestJson<{ issues: IssueRecord[] }>("/api/issues"),
      requestJson<{ activity: IssueActivity[] }>(`${issuePath}/activity`),
    ]);
    setData((current) => current && { ...current, relations, relatedLinks: links, issues, activity });
    announceChange();
  }

  async function linkIssue(kind: LinkKind, other: IssueRecord) {
    const [path, body] = kind === "Related to" ? ["related-links", { relatedIssueId: other.id }]
      : ["relations", kind === "Blocks" ? { blockerIssueId: issue!.id, blockedIssueId: other.id } : { blockerIssueId: other.id, blockedIssueId: issue!.id }];
    await requestJson(`${issuePath}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await reloadLinks();
  }

  async function unlinkIssue(link: LinkedIssue) {
    await requestJson(`${issuePath}/${link.kind === "Related to" ? "related-links" : "relations"}/${encodeURIComponent(link.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    await reloadLinks();
  }

  async function createChildIssue(title: string) {
    await requestJson(`${issuePath}/sub-issues`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
    await childrenChanged();
  }

  async function childrenChanged() {
    const [children, { issues }, { activity }] = await Promise.all([
      requestJson<{ issues: IssueRecord[] }>(`${issuePath}/sub-issues`),
      requestJson<{ issues: IssueRecord[] }>("/api/issues"),
      requestJson<{ activity: IssueActivity[] }>(`${issuePath}/activity`),
    ]);
    setData((current) => current && { ...current, children: children.issues, issues, activity });
    announceChange();
  }

  function childSaved(child: IssueRecord) {
    const swap = (rows: IssueRecord[]) => rows.map((row) => row.id === child.id ? { ...row, ...child } : row);
    setData((current) => current && { ...current, children: swap(current.children), issues: swap(current.issues) });
    announceChange();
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

  const tab = issueNotFound ? "Issue not found" : deleted ? `${deleted.identifier} was deleted` : issue && `${issue.identifier} ${issue.title}`;
  useTabTitle(drawer ? tab : undefined, true);
  useRecordPlace(drawer ? undefined : deleted?.identifier ?? issue?.identifier, deleted || issue?.archivedAt ? "archive" : issue?.status === "Backlog" ? "backlog" : "board", drawer ? undefined : tab);
  const failed = issueNotFound || (Boolean(loadError) && !data);
  const slow = useSlow(!data?.loaded && !failed && !deleted);
  const savingSlow = useSlow(savingField !== null);
  const busy = savingField === "archive" || savingField === "restore" || savingField === "delete";
  const canDelete = role === "Admin" || issue?.creatorId === userId;

  const locked = busy || isArchived;
  const title = String(issue ? fieldValue("title", issue.title) : "");

  function startDescription(at: { left: number; top: number } | null = null) {
    if (!issueRef.current || locked || editingDescription) return;
    // The last text is still being saved: writing starts after that, at the place that was pressed.
    if (savingField === "description") { void queue.current.then(() => setTimeout(() => { if (descriptionButton.current) begin.current(at); })); return; }
    trackDraft("description"); setTickError(null); setPressedAt(at); setLeftText(false);
    setDescriptionDraft(String(drafts.description ?? issueRef.current.description));
    setEditingDescription(true);
  }
  const begin = useRef(startDescription);
  useEffect(() => { begin.current = startDescription; });
  /** Leaving the text saves it. What cannot be saved stays open, with the reason. */
  function finishDescription(byKey = false) {
    if (!editingDescription || !issue) return;
    if (descriptionProblem) { setLeftText(descriptionProblem.wait); return; }
    goBack.current = byKey;
    setLeftText(false);
    setWasWriting(true);
    setEditingDescription(false);
    if (descriptionDraft === issue.description && descriptionDraft === (draftBases.current.description?.value ?? issue.description)) { setFieldError((current) => current?.field === "description" ? null : current); clearDraft("description"); dropDraft("description"); }
    else void saveField("description", descriptionDraft);
  }
  const uploaded = leftText && !descriptionProblem;
  const finish = useRef(finishDescription);
  useEffect(() => { finish.current = finishDescription; });
  useEffect(() => { if (uploaded) finish.current(); }, [uploaded]);
  useEffect(() => { if (!editingDescription && goBack.current) { goBack.current = false; descriptionButton.current?.focus(); } }, [editingDescription]);
  // Going anywhere else is leaving, too: what was typed is saved first.
  useSavedOnLeaving({
    what: "this issue",
    pending: () => textSaves.current > 0 || (editingDescription && descriptionDraft !== issue?.description) || (titleFocus && title !== issue?.title),
    finish: () => { finish.current(); if (titleFocus) document.getElementById("issue-title")?.blur(); return queue.current.then(() => textEnd.current); },
  });

  function finishTitle() {
    setTitleFocus(false);
    if (!issue) return;
    if (!title.trim()) { setTitleError("Enter an issue title. Your previous title is still saved."); return; }
    setTitleError("");
    if (title !== issue.title) void saveField("title", title.trim()); else { clearDraft("title"); dropDraft("title"); }
  }

  const attach = (picked: File[]) => { if (picked.length && !isArchived) files.add(picked); };
  const canAttach = Boolean(data?.loaded) && !isArchived;
  /** Files dropped or pasted anywhere on the issue belong to it. In a text, the text takes them. */
  const inText = (target: EventTarget) => (target as HTMLElement).closest?.("[contenteditable=true], input, textarea") !== null;
  const takesFiles = canAttach ? {
    onDragOver: (event: DragEvent) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); setDropping(!inText(event.target)); },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false); },
    onDrop: (event: DragEvent) => { setDropping(false); if (event.defaultPrevented || !event.dataTransfer.files.length) return; event.preventDefault(); attach([...event.dataTransfer.files]); },
    onPaste: (event: ClipboardEvent) => { if (event.defaultPrevented || inText(event.target) || !event.clipboardData.files.length) return; event.preventDefault(); attach([...event.clipboardData.files]); },
  } : {};

  const showSaved = useShortly(saved);
  const action = (label: string, icon: ReactNode, run: () => void, extra: { pressed?: boolean; className?: string } = {}) => <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" aria-label={label} aria-pressed={extra.pressed} className={extra.className} onClick={run}>{icon}</Button></TooltipTrigger><TooltipContent side="bottom" sideOffset={4}>{label}</TooltipContent></Tooltip>;
  const chooseFiles = () => fileInput.current?.click();
  const actions = <TooltipProvider delayDuration={300}><div className="issue-actions">
    {!deleted && issue && <>
      {canAttach && action("Attach files", <Paperclip />, chooseFiles, { className: "wide-only" })}
      {data.loaded && action(data.following ? "Following" : "Follow", data.following ? <BellRing /> : <Bell />, () => void toggleFollow(), { pressed: data.following, className: "wide-only" })}
      {data.loaded && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" disabled={busy} aria-label="More actions" title="More actions"><Ellipsis /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canAttach && <DropdownMenuItem className="phone-only" onSelect={() => setTimeout(chooseFiles)}><Paperclip />Attach files</DropdownMenuItem>}
          <DropdownMenuItem className="phone-only" onSelect={() => void toggleFollow()}>{data.following ? <BellOff /> : <Bell />}{data.following ? "Unfollow" : "Follow"}</DropdownMenuItem>
          {drawer && <DropdownMenuItem asChild className="phone-only"><PageLink href={issuePage(identifier)}><Maximize2 />Open as a page</PageLink></DropdownMenuItem>}
          {isArchived ? <DropdownMenuItem onSelect={() => void changeArchiveState(true)}><ArchiveRestore />Restore issue</DropdownMenuItem> : <DropdownMenuItem onSelect={() => setArchiveConfirmationOpen(true)}><Archive />Archive</DropdownMenuItem>}
          {canDelete && <DropdownMenuItem variant="destructive" onSelect={() => { setDeleteError(""); setDeleteQuestionOpen(true); }}><Trash2 />Delete issue</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>}
      {drawer && <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" asChild className="wide-only"><PageLink href={issuePage(identifier)} aria-label="Open as a page"><Maximize2 /></PageLink></Button></TooltipTrigger><TooltipContent side="bottom" sideOffset={4}>Open as a page</TooltipContent></Tooltip>}
    </>}
    {drawer && <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button>}
  </div></TooltipProvider>;
  const head = <header className="issue-head">
    <div className="issue-id">
      {drawer ? <DialogTitle>{deleted?.identifier ?? issue?.identifier ?? identifier}{issue && !deleted && <span className="sr-only">: {issue.title}</span>}</DialogTitle> : null}
      {!deleted && isArchived && <StatusBadge>Archived</StatusBadge>}{!deleted && isBlocked && <StatusBadge>Blocked</StatusBadge>}
      <span role="status" className="save-state">{savingSlow ? "Saving…" : showSaved && !savingField && !fieldError ? "Saved" : ""}</span>
    </div>
    {actions}
    {issue && !deleted && <div className="issue-title" data-focus={titleFocus || undefined}>
      {!drawer && <h1 className="sr-only">{issue.title}</h1>}
      {locked ? <p>{issue.title}</p> : <>
        <span aria-hidden="true">{title || "\u00a0"}<Pencil className="touch-mark" /></span>
        <textarea id="issue-title" {...ownEscape} rows={1} aria-label="Issue title" aria-invalid={Boolean(titleError)} aria-describedby={titleError ? "issue-title-error" : undefined} maxLength={200} value={title}
          onFocus={() => setTitleFocus(true)} onBlur={finishTitle}
          onChange={(event) => {
            // A long title wraps, but it stays one line of text.
            const next = event.target.value.replace(/\s*\n\s*/g, " ");
            trackDraft("title");
            setDrafts((current) => ({ ...current, title: next }));
            if (next.trim()) setTitleError("");
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
            // Escape puts the saved title back, and only then does it belong to the drawer again.
            if (event.key === "Escape") { event.preventDefault(); const field = event.currentTarget; flushSync(() => { clearDraft("title"); dropDraft("title"); setTitleError(""); }); field.blur(); }
          }} />
      </>}
    </div>}
    {titleError && !deleted && <p id="issue-title-error" role="alert" className="text-sm text-destructive">{titleError}</p>}
  </header>;
  const frame = (content: ReactNode) => drawer ? <>{head}<div className="drawer-body" data-dropping={dropping || undefined} {...takesFiles}>{content}</div></>
    : <div className="issue-page" data-dropping={dropping || undefined} {...takesFiles}>{issue && !deleted && head}{content}</div>;

  if (deleted) return frame(<section className="notice-page">
    {drawer ? <h3>{deleted.identifier} was deleted</h3> : <h1>{deleted.identifier} was deleted</h1>}
    <p className="notice-name">{deleted.title}</p>
    <p>{deletionText(deleted)}{!deleted.canRestore && ` ${restoreHint}`}</p>
    {loadError && <p role="alert" className="text-destructive!">{loadError}</p>}
    <div>
      {deleted.canRestore && <Button disabled={savingField === "restore"} onClick={() => void changeDeleted(true)}><ArchiveRestore />{savingField === "restore" ? "Restoring…" : "Restore issue"}</Button>}
      <Button asChild variant="outline"><PageLink href="/archive/deleted">Deleted issues</PageLink></Button>
    </div>
  </section>);
  if (issueNotFound || !issue) return frame(failed
    ? <div className="grid min-w-0 gap-4">
      <Problem title={issueNotFound ? "Issue not found" : "Could not load issue"} retry={() => { setIssueNotFound(false); setLoadError(""); void load(); }}>{issueNotFound ? "This issue could not be found. It may have been removed or the link may be incorrect." : loadError}</Problem>
      {!drawer && <Button asChild variant="outline" className="w-fit"><PageLink href="/list"><ArrowLeft />Back to issues</PageLink></Button>}
    </div>
    : slow && <ContentLoader size={drawer ? "small" : undefined} label="Loading issue" />);

  const estimate = fieldValue("estimate", issue.estimate);
  const status = String(fieldValue("status", issue.status));
  const priority = String(fieldValue("priority", issue.priority));
  const assigneeId = fieldValue("assigneeId", issue.assigneeId);
  const parentId = fieldValue("parentIssueId", issue.parentIssueId);
  const parent = parentId ? byId.get(parentId) : undefined;
  const secondaryId = fieldValue("secondaryProjectId", issue.secondaryProjectId);
  const cycleId = cycleDraft === "none" ? null : cycleDraft ?? issue.cycleId;
  const cycle = cycles.find((item) => item.id === cycleId);
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? "…";
  const dueDate = fieldValue("dueDate", issue.dueDate);
  const projectId = fieldValue("projectId", issue.projectId);
  // Moving to another project clears the milestone.
  const milestoneId = projectId === issue.projectId ? fieldValue("milestoneId", issue.milestoneId) : null;
  const selectedLabelIds = fieldValue("labelIds", issue.labels.map((label) => label.id)) as string[];
  // Several people change labels at once: each press is a change to what is saved by then. It is compared with what
  // was on the screen, not with the newest state, or a label that just arrived would count as removed here.
  const saveLabels = (labelIds: string[]) => void saveField("labelIds", labelIds, undefined, selectedLabelIds);
  const archivedCurrentProject = projects.find((project) => project.id === issue.projectId && project.archivedAt);
  const projectOptions = projects.filter((project) => !project.archivedAt).map((project) => ({ value: project.id, label: project.name }));
  const pick = (field: IssueEditableField) => (value: string) => void saveField(field, value === "none" ? null : value);
  /** An emptied value stays in sight, so that it does not vanish from under the pointer or the focus. */
  const pickRare = (field: IssueEditableField) => (value: string) => { setMoreFields(true); pick(field)(value); };
  /** A list may still be loading, but the chosen value has a name to show. */
  const withChosen = (options: Option[], value: string | null) => !value || options.some((option) => option.value === value) ? options : [...options, { value, label: valueText("projectId", value) }];
  function valueText(field: IssueEditableField, value: IssueFieldValue): string {
    if (field === "assigneeId") return value ? nameOf(members, value as string) : "Unassigned";
    if (Array.isArray(value)) return value.map((id) => labels.find((label) => label.id === id)?.name ?? "Label").join(", ") || "No labels";
    if (value === null || value === "") return "Empty";
    if (field === "parentIssueId") return byId.get(String(value))?.identifier ?? "Another issue";
    if (field.endsWith("Id")) return [...projects, ...milestones].find((item) => item.id === value)?.name ?? "…";
    return String(value);
  }
  const description = String(fieldValue("description", issue.description));
  const conflictValue = (value: IssueFieldValue) => fieldConflict!.field === "description" && value ? <FormattedText value={String(value)} /> : <p className="break-words">{valueText(fieldConflict!.field, value)}</p>;
  const savingProblem = fieldError && <Problem title={isText(fieldError.field) ? `The ${fieldNames[fieldError.field]} isn’t saved yet` : `Not saved. The ${fieldNames[fieldError.field]} is back to what it was.`} retry={() => void saveField(fieldError.field, fieldError.value)}>{fieldError.message}</Problem>;

  return <>
    {frame(<div className="issue-content">
      <input ref={fileInput} type="file" hidden multiple accept={attachable} aria-label="Choose files to attach" onChange={(event) => { const picked = [...(event.target.files ?? [])]; event.target.value = ""; attach(picked); }} />
      {isArchived && <Alert><Archive /><AlertTitle>Archived issue</AlertTitle><AlertDescription>This issue is read-only until it is restored. Its details, attachments, and history are preserved.</AlertDescription></Alert>}
      {loadError && <Problem title="Something needs attention" retry={() => void load()} label="Reload">{loadError}</Problem>}
      {fieldError && savingProblem}
      <div className="issue-columns">
        <div className="issue-main">
          <section aria-label="Description" className="issue-description">
            {editingDescription ? <div {...ownEscape} onBlur={(event) => {
              // The toolbar's menus and windows belong to the text.
              const to = event.relatedTarget as HTMLElement | null;
              const element = event.currentTarget;
              if (to ? element.contains(to) || to.closest("[data-radix-popper-content-wrapper]") : false) return;
              if (to) afterPress(() => { if (element.isConnected && !element.contains(document.activeElement)) finish.current(); });
              else setTimeout(() => { const now = document.activeElement; if (element.isConnected && document.hasFocus() && !element.contains(now) && !now?.closest("[data-radix-popper-content-wrapper], [role=dialog]:not(.record-drawer)")) finish.current(); }, 120);
            }} onKeyDownCapture={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing && event.currentTarget.contains(event.target as Node)) { event.preventDefault(); finishDescription(true); } }}>
              <TextEditor id="issue-description" label="Description" flat focusOnStart startAt={pressedAt} value={descriptionDraft} pictures={issue.id} placeholder="Add a description…" onFiles={attach} onAttach={canAttach ? chooseFiles : undefined} onSubmit={() => finishDescription(true)}
                onChange={(value) => { trackDraft("description"); setDescriptionDraft(value); }} />
            </div> : description ? <div className="inline-text" data-left={wasWriting || undefined} data-still={locked || undefined} onClick={(event) => {
              // A press on the words starts writing right there. Selecting some to copy them does not.
              if (locked || !event.currentTarget.contains(event.target as Node) || (event.target as HTMLElement).closest("button, a") || !window.getSelection()?.isCollapsed) return;
              // From the words themselves: they may still be sliding into place inside their box. Above them is the first line.
              const corner = event.currentTarget.querySelector(".formatted")!.getBoundingClientRect();
              startDescription({ left: event.clientX - corner.left, top: Math.max(1, event.clientY - corner.top) });
            }}><FormattedText value={description} onTick={locked || fieldError?.field === "description" ? undefined : tickDescription} />
              {!locked && <Button ref={descriptionButton} variant="ghost" size="icon" className="inline-edit" aria-label="Edit description" onClick={() => startDescription()}><Pencil /></Button>}
            </div> : !locked && <button ref={descriptionButton} type="button" className="inline-text inline-empty" data-left={wasWriting || undefined} onClick={() => startDescription()}>Add a description…</button>}
            {tickError?.comment === null && <p role="alert" className="text-xs text-destructive">{tickError.text}</p>}
          </section>

          {!data.loaded ? slow && <PartLoader label="Loading the rest of the issue" /> : <>
            {(attachments.length > 0 || files.sending.length > 0 || attachmentError) && <section className="flat-section" aria-label="Attachments">
              <div className="flat-head"><h2>Attachments</h2><span>{attachments.length}</span></div>
              {attachmentError && <Problem title="Attachment error">{attachmentError}</Problem>}
              <FileList files={attachments} sending={files.sending} locked={isArchived} busyId={downloadingAttachmentId ?? deletingAttachmentId} onAgain={files.again} onDrop={files.drop} onDownload={(file) => void downloadAttachment(file)} onDelete={askToDelete} />
            </section>}
            {/* Sub-issues go one level deep, so a sub-issue offers none of its own. */}
            {(isArchived || parentId ? data.children.length > 0 : true) && <SubIssues issues={data.children} members={members} locked={isArchived} mayDelete={(child) => role === "Admin" || child.creatorId === userId} onCreate={createChildIssue} onSaved={childSaved} onLeft={childrenChanged} />}
            {(!isArchived || links.length > 0) && <LinkedIssues links={links} locked={isArchived} onLink={linkIssue} onUnlink={unlinkIssue} candidates={(kind) => { const taken = new Set(links.filter((link) => link.kind === kind).map((link) => link.identifier)); return activeIssues.filter((item) => !taken.has(item.identifier)); }} />}
            <Tabs defaultValue="comments" className="issue-tabs">
              <TabsList><TabsTrigger value="comments">Comments{data.comments.length > 0 && <CountBadge value={data.comments.length} />}</TabsTrigger><TabsTrigger value="activity">Activity</TabsTrigger></TabsList>
              <TabsContent value="comments" className="issue-comments">
                {data.comments.length > 0 && <ol>{data.comments.map((comment) => <li key={comment.id} className="issue-comment">
                  <InitialsAvatar id={comment.authorId} name={comment.authorName} size="small" />
                  <div className="min-w-0">
                    <div className="comment-head"><span><strong>{comment.authorName ?? "A former member"}</strong> <time>{dateText(comment.createdAt)}</time></span>
                      {(comment.authorId === userId || role === "Admin") && !isArchived && editingComment !== comment.id && <span className="comment-actions">
                        {comment.authorId === userId && <Button size="icon" variant="ghost" aria-label="Edit comment" disabled={savingComment} onClick={() => { commentDraftBase.current = comment; setEditingComment(comment.id); setCommentDraft(comment.body); }}><Pencil /></Button>}
                        <Button size="icon" variant="ghost" aria-label="Delete comment" disabled={savingComment} onClick={() => setCommentToDelete(comment)}><Trash2 /></Button></span>}
                    </div>
                    {editingComment === comment.id ? <div className="grid gap-2"><TextEditor compact focusOnStart label="Edit comment" value={commentDraft} disabled={savingComment} onChange={setCommentDraft} pictures={issue.id} onFiles={attach} /><div className="flex flex-wrap gap-2"><Button disabled={savingComment || !commentDraft.trim() || Boolean(editProblem)} onClick={() => void saveComment(commentDraftBase.current ?? comment, commentDraft)}>{savingComment ? "Saving…" : "Save comment"}</Button><Button variant="outline" disabled={savingComment} onClick={() => { setEditingComment(null); setCommentDraft(""); }}>Cancel</Button></div></div>
                      : <><FormattedText value={comment.body} onTick={comment.authorId === userId && !isArchived ? (task, checked) => tickComment(comment, task, checked) : undefined} />{tickError?.comment === comment.id && <p role="alert" className="mt-1 text-xs text-destructive">{tickError.text}</p>}</>}
                  </div>
                </li>)}</ol>}
                {isArchived ? !data.comments.length && <p className="text-note">No comments.</p> : <CommentBox issueId={issue.id} value={commentText} onChange={setCommentText} me={members.find((member) => member.id === userId)} members={members.filter((member) => member.id !== userId)} disabled={false} saving={savingComment} error={commentError} onPost={postComment} onFiles={attach} />}
              </TabsContent>
              <TabsContent value="activity"><ol className="issue-activity">{data.activity.map((entry) => <li key={entry.id}><InitialsAvatar id={entry.actorId} name={entry.actorName} size="tiny" /><span>{entry.actorName ?? "A former member"} {activityText(entry, valueText)}</span><time>{dateText(entry.createdAt)}</time></li>)}</ol></TabsContent>
            </Tabs>
          </>}
        </div>

        <DetailsBox>
          <h2>Details</h2>
          <DetailRow label="Status"><FlatSelect label="Status" value={status} locked={locked} onChange={(value) => void saveField("status", value)} options={() => issueStatuses.map((value) => ({ value, label: value, show: <StatusBadge>{value}</StatusBadge> }))}><StatusBadge>{status}</StatusBadge></FlatSelect></DetailRow>
          <DetailRow label="Priority"><FlatSelect label="Priority" value={priority} locked={locked} empty={priority === "No priority"} onChange={(value) => void saveField("priority", value)} options={() => issuePriorities.map((value) => ({ value, label: value, show: <PriorityName value={value} /> }))}><PriorityName value={priority} /></FlatSelect></DetailRow>
          <DetailRow label="Assignee"><FlatSelect label="Assignee" value={assigneeId ?? "none"} locked={locked} empty={!assigneeId} onChange={pick("assigneeId")} options={() => memberOptions(members)}>{assigneeId ? <PersonName id={assigneeId} name={valueText("assigneeId", assigneeId)} /> : "Unassigned"}</FlatSelect></DetailRow>
          <DetailRow label="Labels"><LabelInput labels={labels} selected={selectedLabelIds} locked={locked} onChange={saveLabels} /></DetailRow>
          <DetailRow label="Due date"><FlatDate label="Due date" value={dueDate ?? ""} locked={locked} prompt="Add due date" late={Boolean(dueDate && dueDate < new Date().toISOString().slice(0, 10) && !isTerminalIssueStatus(status))} onChange={(value) => void saveField("dueDate", value)} /></DetailRow>
          <DetailRow label="Estimate"><FlatNumber label="Estimate" value={estimate} locked={locked} prompt="Add estimate" max={100} unit={points} onChange={(value) => void saveField("estimate", value)} /></DetailRow>
          <DetailRow label="Project"><FlatSelect label="Project" value={projectId ?? "none"} locked={locked} empty={!projectId} onChange={(value) => { if ((value === "none" ? null : value) !== projectId) pick("projectId")(value); }} options={() => withChosen([none("No project"), ...projectOptions], projectId)}>{projectId ? <span>{projectName(projectId)}{archivedCurrentProject && projectId === issue.projectId && <span className="quiet"> (archived)</span>}</span> : locked ? "None" : "Add to project"}</FlatSelect></DetailRow>
          {(projectId || milestoneId) && <DetailRow label="Milestone"><FlatSelect label="Milestone" value={milestoneId ?? "none"} locked={locked || Boolean(archivedCurrentProject)} empty={!milestoneId} onChange={pick("milestoneId")} options={() => withChosen([none("No milestone"), ...milestones.filter((milestone) => milestone.projectId === projectId).map((milestone) => ({ value: milestone.id, label: milestone.name }))], milestoneId)}>{milestoneId ? valueText("milestoneId", milestoneId) : locked || archivedCurrentProject ? "None" : "Add milestone"}</FlatSelect></DetailRow>}
          <DetailRow label="Cycle" note={<>{cycleError && <p className="detail-note text-destructive!" role="alert">{cycleError}</p>}{finishedCycle && <p className="detail-note">Issues in completed cycles are read-only.</p>}</>}><FlatSelect label="Cycle" value={cycleId ?? "none"} locked={locked || finishedCycle} empty={!cycleId} onChange={(value) => void assignCycle(value)} options={() => [none("No cycle"), ...cycles.map((cycle) => ({ value: cycle.id, label: `${cycle.name} · ${cycle.status}`, disabled: cycle.status === "Completed" && cycle.id !== issue.cycleId }))]}>{cycle ? <span>{cycle.name}<span className="quiet"> · {cycle.status}</span></span> : cycleId ? "…" : locked ? "None" : "Add to cycle"}</FlatSelect></DetailRow>
          {(parentId || moreFields) && <DetailRow label="Parent"><FlatSelect label="Parent issue" value={parentId ?? "none"} locked={locked || !data.loaded || data.children.length > 0} empty={!parentId} onChange={pickRare("parentIssueId")} options={() => [none("No parent"), ...issueOptions(activeIssues.filter((item) => !item.parentIssueId || item.id === issue.parentIssueId))]}>{parentId ? parent ? <span><span className="quiet">{parent.identifier}</span> {parent.title}</span> : "…" : data.children.length ? "Has sub-issues of its own" : locked ? "None" : "Add parent"}</FlatSelect></DetailRow>}
          <GitHubPullRequest issueId={issue.id} locked={locked} data={data.pullRequest} loaded={data.loaded} onChanged={reloadPullRequest} />
          {(secondaryId || moreFields) && <DetailRow label="Secondary project"><FlatSelect label="Secondary project" value={secondaryId ?? "none"} locked={locked} empty={!secondaryId} onChange={pickRare("secondaryProjectId")} options={() => [none("None"), ...projects.filter((project) => project.id !== projectId && (!project.archivedAt || project.id === issue.secondaryProjectId)).map((project) => ({ value: project.id, label: `${project.name}${project.archivedAt ? " (archived)" : ""}` }))]}>{secondaryId ? projectName(secondaryId) : locked ? "None" : "Add secondary project"}</FlatSelect></DetailRow>}
          {!moreFields && !(parentId && secondaryId) && !locked && <button type="button" className="link-button quiet-link" onClick={() => setMoreFields(true)}><ChevronDown aria-hidden="true" />More fields</button>}
        </DetailsBox>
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

/** True for a moment after each save. */
function useShortly(count: number) {
  const [seen, setSeen] = useState(count);
  useEffect(() => { if (seen === count) return; const timer = setTimeout(() => setSeen(count), 2000); return () => clearTimeout(timer); }, [seen, count]);
  return seen !== count;
}

const detailedFields = ["priority", "dueDate", "estimate", "assigneeId", "projectId", "milestoneId", "parentIssueId", "title"];
function activityText(entry: IssueActivity, name: (field: IssueEditableField, value: IssueFieldValue) => string) {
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
  if (entry.field && detailedFields.includes(entry.field)) {
    const field = entry.field as IssueEditableField;
    const said = (value: unknown) => typeof value === "string" || typeof value === "number" ? field === "dueDate" ? formatDate(String(value)) : field === "title" ? `“${value}”` : name(field, value) : null;
    const [before, after] = [said(entry.previousValue), said(entry.nextValue)];
    if (!after) return before ? `removed the ${fieldNames[field]} ${before}` : `updated the ${fieldNames[field]}`;
    return before ? `changed the ${fieldNames[field]} from ${before} to ${after}` : `set the ${fieldNames[field]} to ${after}`;
  }
  return entry.field && entry.field in fieldNames ? `updated the ${fieldNames[entry.field as IssueEditableField]}` : `updated ${entry.field ?? "this issue"}`;
}
