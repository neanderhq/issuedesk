import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CyclesListPage } from "@/components/cycles/cycle-list";
import { InboxPage } from "@/components/inbox-page";
import { IssueArchivePage } from "@/components/issues/issue-archive";
import { IssueBoardPage } from "@/components/issues/issue-board";
import { IssueListPage } from "@/components/issues/issue-list";
import { places } from "@/components/navigation";
import { ProjectsListPage } from "@/components/projects/projects-list";

// These hold nothing about anybody, so a menu can fetch them ahead. Each asks the API for its own data.
const pages: Record<string, () => ReactNode> = {
  inbox: () => <InboxPage />,
  "my-issues": () => <IssueListPage key="my-issues" view="my-issues" />,
  backlog: () => <IssueListPage key="backlog" view="backlog" />,
  board: () => <IssueBoardPage />,
  list: () => <IssueListPage key="list" view="list" />,
  projects: () => <ProjectsListPage />,
  cycles: () => <CyclesListPage />,
  archive: () => <IssueArchivePage />,
};

type SectionProps = { params: Promise<{ section: string }> };

/** The browser tab says the word of the menu. */
export async function generateMetadata({ params }: SectionProps) {
  const href = `/${(await params).section}`;
  return { title: Object.values(places).find((place) => place.href === href)?.label };
}

export default async function SectionPage({ params }: SectionProps) {
  const { section } = await params;
  if (!Object.hasOwn(pages, section)) notFound();
  return pages[section]();
}
