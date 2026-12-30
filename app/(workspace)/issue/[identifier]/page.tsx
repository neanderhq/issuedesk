import { IssueDetail } from "@/components/issues/issue-detail";
import { openIssuePage } from "@/server/workspace-page";

export const metadata = { title: "Issue" };

export default async function IssuePage({ params }: { params: Promise<{ identifier: string }> }) {
  const { identifier } = await params;
  await openIssuePage(identifier);
  return <IssueDetail key={identifier} identifier={identifier} />;
}
