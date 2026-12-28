import { PageContent } from "@/components/team-tracker-shell";
import { TemplateLibrary } from "@/components/templates/template-library";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const viewer = await openPage();
  return <PageContent viewer={viewer}><TemplateLibrary role={viewer.role} /></PageContent>;
}
