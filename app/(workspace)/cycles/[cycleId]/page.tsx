import { CycleDetailPage } from "@/components/cycles/cycle-detail";
import { PageContent } from "@/components/team-tracker-shell";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function CyclePage({ params }: { params: Promise<{ cycleId: string }> }) {
  const { cycleId } = await params;
  const viewer = await openPage();
  return <PageContent viewer={viewer}><CycleDetailPage key={cycleId} cycleId={cycleId} /></PageContent>;
}
