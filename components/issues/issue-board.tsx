"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { EmptyState, Problem, RecordsCard, SectionHeader, StatusBadge, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { LabelChip } from "@/components/labels/label-chip";
import { useSteps } from "@/components/use-steps";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, getIssues, issuePriorities, issueStatuses, moveIssue, optimisticallyMoveIssue, requestJson, type IssueMember, type IssueMovePlacement, type IssueRecord } from "./issue-api";
import { PersonName } from "./person-name";
import { KanbanCard, DropSlot } from "../ui/kanban";
import { IssueMenu, useLeaving, type Leaving } from "./issue-menu";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { IssueViewControls, type SavedViewRecord } from "./issue-view-controls";
import { hasIssueFilters, issueFiltersToSearch, type IssueFilters } from "./issue-filters";
import { useIssueFilters } from "./use-issue-filters";
import { formatDate as formatDateOnly } from "@/lib/date-format";
import { configurableBoardStatuses, isIssueClosure, isTerminalIssueStatus, projectBoardColumns } from "@/lib/issue-status";

import { ProjectBoardSettings, type ProjectBoard } from "./project-board-settings";
import { IssueLink } from "./issue-address";
import { nameOf, useIssueOptions } from "./issue-options";
import { NewIssueButton } from "./new-issue";

type BoardIssue = Omit<IssueRecord, "status"> & { status: string; sharedStatus: IssueRecord["status"] };

type LoadedBoard = { issues: BoardIssue[]; project: ProjectBoard | null };
const emptyBoard: LoadedBoard = { issues: [], project: null };

// Near the edge the board scrolls slowly enough to stop at a column.
const slowScroll = { threshold: { x: 0.1, y: 0.15 }, acceleration: 2 };
const columnId = (status: string) => `column:${status}`;

/** After Escape the button is still down. Letting go of it is no click on the card under the pointer. */
function ignoreRelease() {
  const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerup", () => window.setTimeout(() => window.removeEventListener("click", swallow, true), 60), { capture: true, once: true });
}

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

function BoardCardContent({ issue, assigneeName, issues, statuses, moveDisabled, onMove, onLeave }: {
  issue: BoardIssue;
  assigneeName?: string;
  issues: BoardIssue[];
  statuses: readonly string[];
  moveDisabled: boolean;
  onMove: (issue: BoardIssue, status: string, placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;
  /** Not there while the card is being dragged. */ onLeave?: (kind: Leaving, issue: BoardIssue) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const overdue = Boolean(issue.dueDate && issue.dueDate < today && !isTerminalIssueStatus(issue.sharedStatus));
  const moveStatuses = statuses.filter((status) => canMoveToStatus(issue.sharedStatus, status));

  return <div className="grid min-w-0 gap-3 rounded-xl border bg-card p-3">
    <div className="flex min-w-0 items-start gap-2">
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="w-fit max-w-full break-all text-xs text-muted-foreground">{issue.identifier}</span>
        <IssueLink identifier={issue.identifier} className="min-w-0 break-words text-sm font-medium leading-5 text-foreground hover:underline [overflow-wrap:anywhere]">{issue.title}</IssueLink>
      </div>
      {onLeave && <IssueMenu issue={issue} issues={() => issues} statuses={moveStatuses} disabled={moveDisabled} onMove={onMove} onLeave={(kind) => onLeave(kind, issue)} />}
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Badge variant="secondary" className="max-w-full whitespace-normal break-all">{issue.priority || issuePriorities[0]}</Badge>
      {issue.isBlocked && <StatusBadge>Blocked</StatusBadge>}
      {issue.labels.map((label) => <LabelChip key={label.id} label={label} />)}
    </div>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
      <span className="min-w-0 break-words text-muted-foreground">{issue.assigneeId ? <PersonName id={issue.assigneeId} name={assigneeName ?? ""} /> : "Unassigned"}</span>
      {issue.dueDate && <time dateTime={issue.dueDate} className={overdue ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>Due {formatDate(issue.dueDate)}</time>}
    </div>
  </div>;
}

function SortableIssueCard({ issue, issues, statuses, assigneeName, moveDisabled, onMove, onLeave }: {
  issue: BoardIssue;
  issues: BoardIssue[];
  statuses: readonly string[];
  assigneeName?: string;
  moveDisabled: boolean;
  onLeave: BoardColumnProps["onLeave"];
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
      onLeave={onLeave}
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
  members: IssueMember[];
  moveDisabled: boolean;
  onMove: (issue: BoardIssue, status: string, placement: IssueMovePlacement, relativeIssueId?: string) => Promise<boolean>;
  onLeave: (kind: Leaving, issue: BoardIssue) => void;
};

function BoardColumn({ target, dragging, canDrop, status, issues, statuses, allIssues, members, moveDisabled, onMove, onLeave }: BoardColumnProps) {
  const { isOver, setNodeRef } = useDroppable({ id: columnId(status), data: { status } });
  const ready = useSteps(issues.length, 6);

  return <section ref={setNodeRef} aria-label={`${status}: ${issues.length} issues`} className={`flex w-[85vw] min-w-[17rem] max-w-[20rem] shrink-0 snap-start flex-col rounded-lg border bg-muted/30 p-2 sm:w-[18rem] sm:min-w-[18rem] sm:max-w-none ${isOver ? "border-primary bg-accent/70" : ""}`}>
    <header className="flex min-w-0 items-center justify-between gap-2 px-1 pb-2 pt-1">
      <h2 className="min-w-0 break-words text-sm font-semibold">{status}</h2>
      <Badge variant="secondary" aria-label={`${issues.length} issues`}>{issues.length}</Badge>
    </header>
    <SortableContext id={`status:${status}`} items={issues.map((issue) => issue.id)} strategy={verticalListSortingStrategy}>
      <div className="grid min-h-40 min-w-0 flex-1 content-start gap-2 rounded-md p-1">
        {issues.slice(0, ready).map((issue) => <div className="relative" key={issue.id}>
          <DropSlot ready={dragging && canDrop} target={target === issue.id}/>
          <SortableIssueCard
          issue={issue}
          issues={allIssues}
          statuses={statuses}
          assigneeName={nameOf(members, issue.assigneeId)}
          moveDisabled={moveDisabled}
          onMove={onMove}
          onLeave={onLeave}
        /></div>)}
        {ready < issues.length && <div aria-hidden="true" style={{ height: (issues.length - ready) * 130 }} />}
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
  const [board, setBoard, seen] = useKnownState<LoadedBoard>(`board:${issueFiltersToSearch(filters)}`, emptyBoard);
  const { issues, project } = board;
  const setIssues = useCallback((next: BoardIssue[]) => setBoard((current) => ({ ...current, issues: next })), [setBoard]);
  const currentProject = project && project.id === projectId ? project : null;
  const configuredStatuses = currentProject?.boardStatuses ?? null;
  const statuses = projectBoardColumns(configuredStatuses);
  const loadSequence = useRef(0);
  const { members } = useIssueOptions();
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
    try {
      const [rows, latest] = await Promise.all([
        readIssues(),
        projectId ? requestJson<ProjectBoard>(`/api/projects/${encodeURIComponent(projectId)}`) : null,
      ]);
      if (sequence !== loadSequence.current) return;
      setLoadError("");
      setBoard((previous) => ({ issues: rows, project: previous.project && latest?.id === previous.project.id && previous.project.version > latest.version ? previous.project : latest }));
    } catch (cause) {
      if (sequence === loadSequence.current) setLoadError(cause instanceof Error ? cause.message : "Issues could not be loaded.");
    }
  }, [projectId, readIssues, setBoard]);

  useLiveUpdates(load);
  const { ask, question } = useLeaving(load);

  // Only typing waits for a pause. Everything else answers at once.
  const searched = useRef(filters.q);
  useEffect(() => {
    const typing = searched.current !== filters.q;
    searched.current = filters.q;
    const timer = window.setTimeout(() => { void load(); }, typing ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      loadSequence.current++;
    };
  }, [load, filters.q]);

  const activeIssues = useMemo(() => issues.filter((issue) => !issue.archivedAt), [issues]);
  const issueById = useMemo(() => new Map(activeIssues.map((issue) => [issue.id, issue])), [activeIssues]);
  const sensors = useSensors(
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );
  const activeIssue = activeIssueId ? issueById.get(activeIssueId) : undefined;

  async function moveBoardIssue(issue: BoardIssue, status: string, placement: IssueMovePlacement, relativeIssueId?: string) {
    if (movingIssueId || !seen || currentProject?.archivedAt || !canMoveToStatus(issue.sharedStatus, status)) return false;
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

  const filtered = hasIssueFilters(filters);
  // Another project has other columns, so its board waits. Other filters keep the cards until the answer is there.
  const waiting = !seen && !loadError && (!issues.length || project?.id !== projectId);
  const slow = useSlow(waiting);

  return <RecordsCard aria-busy={!seen && !loadError}>
    <SectionHeader title={savedView?.name ?? "Board"} description="Drag an issue to change its status or order."><NewIssueButton /></SectionHeader>
    <IssueViewControls filters={filters} onFiltersChange={setFilters} layout="Board" statuses={statuses} savedView={savedView} canManageSavedView={canManageSavedView} onSavedViewChange={onSavedViewChange} />
    <div className="records-notes">
      {currentProject?.canManageBoard && <ProjectBoardSettings key={currentProject.id} project={currentProject} statuses={configuredStatuses ?? configurableBoardStatuses}
        onSaved={(updated) => setBoard((current) => current.project?.id === currentProject.id && current.project.version < updated.version ? { ...current, project: { ...current.project, ...updated } } : current)} />}
      {loadError && <Problem title="Could not load the board" retry={() => { void load(); }}>{loadError}</Problem>}
      {moveError && <Problem title="Issue move needs attention">{moveError}</Problem>}
    </div>

    {waiting ? slow && <div className="flex min-w-0 gap-3 overflow-hidden px-6 pb-6" role="status" aria-label="Loading board">
      {statuses.map((status) => <div key={status} className="grid w-[18rem] shrink-0 gap-2 rounded-lg border p-3"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-20 w-full" /></div>)}
    </div> : !loadError && !projectId && activeIssues.length === 0 ? <EmptyState title={filtered ? "No issues match these filters" : "No issues yet"} action={filtered && <Button variant="outline" onClick={() => setFilters({})}>Clear filters</Button>}>
      {filtered ? "Try changing a filter or clear them to see more work." : "Create an issue to start tracking your team's work."}
    </EmptyState> : !(loadError && !seen) && <div className="w-full min-w-0 max-w-full overflow-hidden">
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
        onDragCancel={() => { ignoreRelease(); setTarget(null); setActiveIssueId(null); }}
        onDragEnd={event => { setTarget(null); handleDragEnd(event); }}
      >
        <div data-kanban="" role="region" tabIndex={0} className={`flex min-w-0 max-w-full ${activeIssue ? "" : "snap-x snap-mandatory"} gap-3 overflow-x-auto overscroll-x-contain px-6 pb-6 max-md:px-4 scroll-px-6 max-md:scroll-px-4 [scrollbar-width:thin]`} aria-label="Issue status columns">
          {statuses.map((status) => <BoardColumn
            key={status}
            target={target}
            dragging={Boolean(activeIssue)}
            canDrop={!activeIssue || canMoveToStatus(activeIssue.sharedStatus, status)}
            status={status}
            statuses={statuses}
            issues={activeIssues.filter((issue) => issue.status === status)}
            allIssues={activeIssues}
            members={members}
            moveDisabled={Boolean(movingIssueId || currentProject?.archivedAt)}
            onMove={moveBoardIssue}
            onLeave={ask}
          />)}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeIssue && <div data-carried-card="">
            <BoardCardContent issue={activeIssue} assigneeName={nameOf(members, activeIssue.assigneeId)} issues={activeIssues} statuses={statuses} moveDisabled onMove={moveBoardIssue} />
          </div>}
        </DragOverlay>
      </DndContext>
    </div>}
    {question}
  </RecordsCard>;
}
