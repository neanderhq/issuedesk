"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor, TouchSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertCircle, RotateCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, getIssues, issuePriorities, issueStatuses, moveIssue, optimisticallyMoveIssue, requestJson, type IssueMovePlacement, type IssueRecord, type IssueMember } from "./issue-api";
import { PersonName } from "./person-name";
import { KanbanCard, DropSlot } from "../ui/kanban";
import { IssueMoveControl } from "./issue-move-control";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { IssueViewControls, type SavedViewRecord } from "./issue-view-controls";
import { hasIssueFilters, type IssueFilters } from "./issue-filters";
import { useIssueFilters } from "./use-issue-filters";
import { formatDate as formatDateOnly } from "@/lib/date-format";
import { configurableBoardStatuses, isIssueClosure, isTerminalIssueStatus, projectBoardColumns } from "@/lib/issue-status";

import { ProjectBoardSettings, type ProjectBoard } from "./project-board-settings";

type BoardIssue = Omit<IssueRecord, "status"> & { status: string; sharedStatus: IssueRecord["status"] };

// Near the edge the board scrolls slowly enough to stop at a column.
const slowScroll = { threshold: { x: 0.1, y: 0.15 }, acceleration: 2 };
const columnId = (status: string) => `column:${status}`;

function canMoveToStatus(sharedStatus: string, targetStatus: string) {
  return !isIssueClosure(sharedStatus) || issueStatuses.some((status) => status === targetStatus);
}

const boardCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  const sharedStatus = args.active.data.current?.sharedStatus ?? "";
  const eligible = args.droppableContainers.filter(({ data }) => canMoveToStatus(sharedStatus, data.current?.status ?? ""));
  const eligibleIds = new Set(eligible.map(({ id }) => id));
  const pointerTargets = pointerCollisions.filter(({ id }) => eligibleIds.has(id));
  const issueCollisions = pointerTargets.filter(({ id }) => !String(id).startsWith("column:"));
  if (issueCollisions.length) return issueCollisions;
  return pointerCollisions.length ? pointerTargets : closestCorners({ ...args, droppableContainers: eligible });
};

const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { context } = args;
  const sharedStatus = context.active?.data.current?.sharedStatus ?? "";
  if (!isIssueClosure(sharedStatus)) return sortableKeyboardCoordinates(event, args);

  const droppableRects = new Map([...context.droppableRects].filter(([id]) =>
    canMoveToStatus(sharedStatus, context.droppableContainers.get(id)?.data.current?.status ?? "")));
  return sortableKeyboardCoordinates(event, { ...args, context: { ...context, droppableRects } });
};

function formatDate(date: string) {
  return formatDateOnly(date);
}

function BoardCardContent({ issue, assigneeName, issues, statuses, moveDisabled, onMove, showMove = true }: {
  issue: BoardIssue;
  assigneeName?: string;
  issues: BoardIssue[];
  statuses: readonly string[];
  moveDisabled: boolean;
  onMove: (issue: BoardIssue, status: string, placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;
  showMove?: boolean;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const overdue = Boolean(issue.dueDate && issue.dueDate < today && !isTerminalIssueStatus(issue.sharedStatus));
  const moveStatuses = statuses.filter((status) => canMoveToStatus(issue.sharedStatus, status));

  return <div className="grid min-w-0 gap-3 rounded-xl border bg-card p-3 shadow-sm">
    <div className="flex min-w-0 items-start gap-2">
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="w-fit max-w-full break-all font-mono text-xs text-muted-foreground">{issue.identifier}</span>
        <Link href={`/issue/${encodeURIComponent(issue.identifier)}`} className="min-w-0 break-words text-sm font-medium leading-5 text-foreground hover:underline [overflow-wrap:anywhere]">{issue.title}</Link>
      </div>
      {showMove && <IssueMoveControl issue={issue} issues={issues} statuses={moveStatuses} disabled={moveDisabled} onMove={onMove} />}
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Badge variant="secondary" className="max-w-full whitespace-normal break-all">{issue.priority || issuePriorities[0]}</Badge>
      {issue.isBlocked && <Badge className="bg-red-100 text-red-900">Blocked</Badge>}
      {issue.labels.map((label) => <Badge key={label.id} variant="secondary" className="max-w-full whitespace-normal break-all">{label.name}</Badge>)}
    </div>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
      <span className="min-w-0 break-words text-muted-foreground">{assigneeName ? <PersonName name={assigneeName} /> : "Unassigned"}</span>
      {issue.dueDate && <time dateTime={issue.dueDate} className={overdue ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>Due {formatDate(issue.dueDate)}</time>}
    </div>
  </div>;
}

function SortableIssueCard({ issue, issues, statuses, assigneeName, moveDisabled, onMove }: {
  issue: BoardIssue;
  issues: BoardIssue[];
  statuses: readonly string[];
  assigneeName?: string;
  moveDisabled: boolean;
  onMove: BoardColumnProps["onMove"];
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: issue.id,
    disabled: moveDisabled,
    data: { status: issue.status, sharedStatus: issue.sharedStatus },
  });

  return <KanbanCard nodeRef={setNodeRef} dragging={isDragging}
    style={{ transform: CSS.Transform.toString(transform), transition }}
    attributes={attributes} listeners={listeners}>
    <BoardCardContent
      issue={issue}
      assigneeName={assigneeName}
      issues={issues}
      statuses={statuses}
      moveDisabled={moveDisabled}
      onMove={onMove}
    />
  </KanbanCard>;
}

type BoardColumnProps = {
  target: string | null;
  dragging: boolean;
  canDrop: boolean;
  status: string;
  issues: BoardIssue[];
  statuses: readonly string[];
  allIssues: BoardIssue[];
  membersById: Map<string, string>;
  moveDisabled: boolean;
  onMove: (issue: BoardIssue, status: string, placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;
};

function BoardColumn({ target, dragging, canDrop, status, issues, statuses, allIssues, membersById, moveDisabled, onMove }: BoardColumnProps) {
  const { isOver, setNodeRef } = useDroppable({ id: columnId(status), data: { status } });

  return <section ref={setNodeRef} aria-label={`${status}: ${issues.length} issues`} className={`flex w-[85vw] min-w-[17rem] max-w-[20rem] shrink-0 snap-start flex-col rounded-lg border bg-muted/30 p-2 sm:w-[18rem] sm:min-w-[18rem] sm:max-w-none ${isOver ? "border-primary bg-accent/70" : ""}`}>
    <header className="flex min-w-0 items-center justify-between gap-2 px-1 pb-2 pt-1">
      <h2 className="min-w-0 break-words text-sm font-semibold">{status}</h2>
      <Badge variant="secondary" aria-label={`${issues.length} issues`}>{issues.length}</Badge>
    </header>
    <SortableContext id={`status:${status}`} items={issues.map((issue) => issue.id)} strategy={verticalListSortingStrategy}>
      <div className="grid min-h-40 min-w-0 flex-1 content-start gap-2 rounded-md p-1">
        {issues.map((issue) => <div className="relative" key={issue.id}>
          <DropSlot ready={dragging && canDrop} target={target === issue.id}/>
          <SortableIssueCard
          issue={issue}
          issues={allIssues}
          statuses={statuses}
          assigneeName={issue.assigneeId ? membersById.get(issue.assigneeId) : undefined}
          moveDisabled={moveDisabled}
          onMove={onMove}
        /></div>)}
        <DropSlot ready={dragging && canDrop} target={target === columnId(status)}/>
        {!issues.length && <div className={`flex min-h-28 items-center justify-center rounded-md border border-dashed px-4 text-center text-xs text-muted-foreground ${isOver ? "border-primary bg-background" : ""}`}>
          {canDrop ? "Drop an issue here" : "No issues"}
        </div>}
      </div>
    </SortableContext>
  </section>;
}

export function IssueBoardPage({ savedView, canManageSavedView, onSavedViewChange }: { savedView?: SavedViewRecord; canManageSavedView?: boolean; onSavedViewChange?: (view: SavedViewRecord | null) => void } = {}) {
  const initialFilters = useMemo(() => (savedView?.filters ?? {}) as IssueFilters, [savedView?.filters]);
  const [filters, setFilters] = useIssueFilters(initialFilters, Boolean(savedView), true);
  const projectId = filters.projectId === "none" ? undefined : filters.projectId;
  const [project, setProject] = useState<ProjectBoard | null>(null);
  const currentProject = project?.id === projectId ? project : null;
  const configuredStatuses = currentProject?.boardStatuses ?? null;
  const statuses = projectBoardColumns(configuredStatuses);
  const [issues, setIssues] = useState<BoardIssue[]>([]);
  const [loadedFilters, setLoadedFilters] = useState<IssueFilters>();
  const loadSequence = useRef(0);
  const [members, setMembers] = useState<IssueMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [moveError, setMoveError] = useState("");
  const [movingIssueId, setMovingIssueId] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);

  const readIssues = useCallback(async () => {
    const rows = await getIssues({ ...filters, projectBoard: projectId ? "true" : undefined });
    return rows.map((issue): BoardIssue => ({ ...issue, sharedStatus: issue.status, status: issue.boardStatus ?? issue.status }));
  }, [filters, projectId]);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoadError("");
    try {
      const [rows, memberResponse, board] = await Promise.all([
        readIssues(),
        requestJson<{ members: IssueMember[] }>("/api/members"),
        projectId ? requestJson<ProjectBoard>(`/api/projects/${encodeURIComponent(projectId)}`) : null,
      ]);
      if (sequence !== loadSequence.current) return;
      setProject((previous) => previous && board?.id === previous.id && previous.version > board.version ? previous : board);
      setLoadedFilters(filters);
      setIssues(rows);
      setMembers(memberResponse.members);
    } catch (cause) {
      if (sequence !== loadSequence.current) return;
      setLoadedFilters(filters);
      setLoadError(cause instanceof Error ? cause.message : "Issues could not be loaded.");
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [filters, projectId, readIssues]);

  useLiveUpdates(load);

  useEffect(() => {
    const timer = window.setTimeout(() => { setLoading(true); void load(); }, 180);
    return () => {
      window.clearTimeout(timer);
      loadSequence.current++;
    };
  }, [load]);

  const activeIssues = useMemo(() => issues.filter((issue) => !issue.archivedAt), [issues]);
  const membersById = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
  const issueById = useMemo(() => new Map(activeIssues.map((issue) => [issue.id, issue])), [activeIssues]);
  const sensors = useSensors(
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );
  const activeIssue = activeIssueId ? issueById.get(activeIssueId) : undefined;

  async function moveBoardIssue(issue: BoardIssue, status: string, placement: IssueMovePlacement, relativeIssueId?: string) {
    if (movingIssueId || loadedFilters !== filters || currentProject?.archivedAt || !canMoveToStatus(issue.sharedStatus, status)) return false;
    const sequence = loadSequence.current;
    const previous = issues;
    setMoveError("");
    setMovingIssueId(issue.id);
    setIssues(optimisticallyMoveIssue(issues, issue.id, status, placement, relativeIssueId, statuses));
    try {
      await moveIssue(issue, status, placement, relativeIssueId, projectId);
      try {
        const rows = await readIssues();
        if (sequence === loadSequence.current) setIssues(rows);
      } catch {
        if (sequence === loadSequence.current) setMoveError("The move was saved, but the latest order could not be refreshed. Refresh this page to verify it.");
      }
      return true;
    } catch (cause) {
      if (sequence !== loadSequence.current) return false;
      setIssues(previous);
      setMoveError(cause instanceof ApiError
        ? `The move could not be saved: ${cause.message}. Your issue was put back.`
        : "Could not reach the server. Your move was reverted; check your connection and try again.");
      return false;
    } finally {
      setMovingIssueId(null);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveIssueId(null);
    const issue = issueById.get(String(event.active.id));
    const overId = event.over ? String(event.over.id) : "";
    if (!issue || !overId || overId === issue.id) return;

    if (overId.startsWith("column:")) {
      const status = overId.slice("column:".length);
      if (statuses.includes(status)) void moveBoardIssue(issue, status, "bottom");
      return;
    }

    const relative = issueById.get(overId);
    if (!relative) return;
    const translated = event.active.rect.current.translated;
    const activeCenter = translated ? translated.top + translated.height / 2 : null;
    const overCenter = event.over?.rect ? event.over.rect.top + event.over.rect.height / 2 : null;
    const placement: IssueMovePlacement = activeCenter !== null && overCenter !== null
      ? activeCenter > overCenter ? "after" : "before"
      : event.delta.y > 0 ? "after" : "before";
    void moveBoardIssue(issue, relative.status, placement, relative.id);
  }

  return <section className="mx-auto w-full min-w-0 max-w-7xl overflow-hidden px-4 py-4 sm:px-6 sm:py-6">
    <IssueViewControls filters={filters} onFiltersChange={setFilters} layout="Board" statuses={statuses} savedView={savedView} canManageSavedView={canManageSavedView} onSavedViewChange={onSavedViewChange} />
    {currentProject?.canManageBoard && <ProjectBoardSettings key={currentProject.id} project={currentProject} statuses={configuredStatuses ?? configurableBoardStatuses}
      onSaved={(updated) => setProject((previous) => previous?.id === currentProject.id && previous.version < updated.version ? { ...previous, ...updated } : previous)} />}
    <div className="mb-4 min-w-0">
      <p className="break-words text-sm text-muted-foreground">Drag an issue to change its status or order. For precise placement, choose More actions.</p>
    </div>

    {loadError && <Alert variant="destructive" className="mb-4 min-w-0">
      <AlertCircle /><AlertTitle>Could not load the board</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2"><span className="break-words">{loadError}</span><Button size="xs" variant="outline" onClick={() => { setLoading(true); void load(); }}><RotateCw />Try again</Button></AlertDescription>
    </Alert>}
    {moveError && <Alert variant="destructive" className="mb-4 min-w-0"><AlertCircle /><AlertTitle>Issue move needs attention</AlertTitle><AlertDescription className="break-words">{moveError}</AlertDescription></Alert>}

    {loading || loadedFilters !== filters ? <div className="flex min-w-0 gap-3 overflow-hidden" aria-label="Loading board">
      {statuses.map((status) => <div key={status} className="grid w-[18rem] shrink-0 gap-2 rounded-lg border p-3"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-20 w-full" /></div>)}
    </div> : !loadError && !projectId && activeIssues.length === 0 ? <div className="flex min-h-48 flex-col items-center justify-center rounded-lg border px-5 py-10 text-center">
      <h2 className="text-base font-medium">{hasIssueFilters(filters) ? "No issues match these filters" : "No issues yet"}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{hasIssueFilters(filters) ? "Try changing a filter or clear them to see more work." : "Create an issue to start tracking your team's work."}</p>
      {hasIssueFilters(filters) && <Button variant="outline" className="mt-4" onClick={() => setFilters({})}>Clear filters</Button>}
    </div> : !loadError && <div className="w-full min-w-0 max-w-full overflow-hidden">
      <DndContext
        id="team-tracker-issue-board"
        sensors={sensors}
        autoScroll={slowScroll}
        collisionDetection={boardCollisionDetection}
        onDragMove={({ active, over }) => {
          if (!over || over.id === active.id) return setTarget(null);
          const id = String(over.id);
          const card = issueById.get(id);
          const box = active.rect.current.translated;
          if (!card || !box || box.top + box.height / 2 <= over.rect.top + over.rect.height / 2) return setTarget(id);
          const column = activeIssues.filter(item => item.status === card.status);
          setTarget(column[column.indexOf(card) + 1]?.id ?? columnId(card.status));
        }}
        onDragStart={({ active }) => setActiveIssueId(String(active.id))}
        onDragCancel={() => { setTarget(null); setActiveIssueId(null); }}
        onDragEnd={event => { setTarget(null); handleDragEnd(event); }}
      >
        <div data-kanban="" role="region" tabIndex={0} className={`flex min-w-0 max-w-full ${activeIssue ? "" : "snap-x snap-mandatory"} gap-3 overflow-x-auto overscroll-x-contain px-1 pb-3 pt-1 [scrollbar-width:thin]`} aria-label="Issue status columns">
          {statuses.map((status) => <BoardColumn
            key={status}
            target={target}
            dragging={Boolean(activeIssue)}
            canDrop={!activeIssue || canMoveToStatus(activeIssue.sharedStatus, status)}
            status={status}
            statuses={statuses}
            issues={activeIssues.filter((issue) => issue.status === status)}
            allIssues={activeIssues}
            membersById={membersById}
            moveDisabled={Boolean(movingIssueId || currentProject?.archivedAt)}
            onMove={moveBoardIssue}
          />)}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeIssue && <div className="w-[min(85vw,20rem)]">
            <BoardCardContent issue={activeIssue} assigneeName={activeIssue.assigneeId ? membersById.get(activeIssue.assigneeId) : undefined} issues={activeIssues} statuses={statuses} moveDisabled onMove={moveBoardIssue} showMove={false} />
          </div>}
        </DragOverlay>
      </DndContext>
    </div>}
  </section>;
}
