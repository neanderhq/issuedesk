import { ProjectDetailPage } from "@/components/projects/project-detail";
import { PageContent } from "@/components/team-tracker-shell";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const viewer = await openPage();
  return <PageContent viewer={viewer}><ProjectDetailPage key={projectId} projectId={projectId} /></PageContent>;
}
