import { ProjectDetailPage } from "@/components/projects/project-detail";

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <ProjectDetailPage key={projectId} projectId={projectId} />;
}
