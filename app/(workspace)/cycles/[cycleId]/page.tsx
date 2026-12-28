import { CycleDetailPage } from "@/components/cycles/cycle-detail";

export default async function CyclePage({ params }: { params: Promise<{ cycleId: string }> }) {
  const { cycleId } = await params;
  return <CycleDetailPage key={cycleId} cycleId={cycleId} />;
}
