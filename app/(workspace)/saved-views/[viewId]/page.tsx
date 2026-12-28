import { SavedIssueView } from "@/components/issues/saved-issue-view";
import { PageContent } from "@/components/team-tracker-shell";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function SavedViewPage({ params }: { params: Promise<{ viewId: string }> }) {
  const { viewId } = await params;
  const viewer = await openPage();
  return <PageContent viewer={viewer}><SavedIssueView key={viewId} viewId={viewId} userId={viewer.userId} /></PageContent>;
}
