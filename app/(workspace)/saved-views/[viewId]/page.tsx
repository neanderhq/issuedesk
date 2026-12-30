import { SavedIssueView } from "@/components/issues/saved-issue-view";

export const metadata = { title: "Saved view" };

export default async function SavedViewPage({ params }: { params: Promise<{ viewId: string }> }) {
  const { viewId } = await params;
  return <SavedIssueView key={viewId} viewId={viewId} />;
}
