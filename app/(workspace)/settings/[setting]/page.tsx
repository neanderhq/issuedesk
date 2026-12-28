import { notFound } from "next/navigation";
import { PageHeading } from "@/components/app-shell";
import { GitHubSettings } from "@/components/integrations/github-settings";
import { PageContent } from "@/components/team-tracker-shell";
import { Card, CardContent } from "@/components/ui/card";
import { MembersSettings, WorkspaceSettings } from "@/components/workspace-settings";
import { openPage } from "@/server/workspace-page";

export const dynamic = "force-dynamic";

export default async function SettingsSectionPage({ params }: { params: Promise<{ setting: string }> }) {
  const { setting } = await params;
  if (setting !== "members" && setting !== "workspace" && setting !== "github") notFound();
  const viewer = await openPage();
  const { name, email, role } = viewer;
  return <PageContent viewer={viewer}>
    {setting === "github" ? <GitHubSettings />
      : setting === "members" ? <>
        <PageHeading title="Members" description={role === "Admin"
          ? "Manage invitations and access for up to 10 active members and pending invitations combined."
          : "Only workspace Admins can manage invitations and member roles. To change a lost password, use Forgot password on the sign-in page."} />
        {role === "Admin" && <Card><CardContent><MembersSettings /></CardContent></Card>}
      </> : <>
        <PageHeading title="Workspace" description={<>Signed in as {name} · {email}</>} />
        <Card><CardContent><WorkspaceSettings role={role} email={email} /></CardContent></Card>
      </>}
  </PageContent>;
}
