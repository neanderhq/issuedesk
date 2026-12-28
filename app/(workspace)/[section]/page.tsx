import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CyclesListPage } from "@/components/cycles/cycle-list";
import { InboxPage } from "@/components/inbox-page";
import { IssueArchivePage } from "@/components/issues/issue-archive";
import { IssueBoardPage } from "@/components/issues/issue-board";
import { IssueListPage } from "@/components/issues/issue-list";
import { ProjectsListPage } from "@/components/projects/projects-list";
import { PageContent } from "@/components/team-tracker-shell";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

const pages: Record<string, (userId: string) => ReactNode> = {
  inbox: () => <InboxPage />,
  "my-issues": (userId) => <IssueListPage key="my-issues" view="my-issues" userId={userId} />,
  backlog: (userId) => <IssueListPage key="backlog" view="backlog" userId={userId} />,
  board: () => <IssueBoardPage />,
  list: (userId) => <IssueListPage key="list" view="list" userId={userId} />,
  projects: () => <ProjectsListPage />,
  cycles: () => <CyclesListPage />,
  archive: () => <IssueArchivePage />,
};

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!Object.hasOwn(pages, section)) notFound();
  const viewer = await openPage();
  return <PageContent viewer={viewer}>{pages[section](viewer.userId)}</PageContent>;
}
