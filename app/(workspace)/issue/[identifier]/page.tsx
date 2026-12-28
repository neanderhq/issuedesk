import { IssueDetailPage } from "@/components/issues/issue-detail";
import { PageContent } from "@/components/team-tracker-shell";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function IssuePage({ params }: { params: Promise<{ identifier: string }> }) {
  const { identifier } = await params;
  const viewer = await openPage(identifier);
  return <PageContent viewer={viewer}><IssueDetailPage key={identifier} identifier={identifier} userId={viewer.userId} role={viewer.role} /></PageContent>;
}
