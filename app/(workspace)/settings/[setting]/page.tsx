import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { GitHubSettings } from "@/components/integrations/github-settings";
import { LabelSettings } from "@/components/labels/label-settings";
import { MembersSettings } from "@/components/members-settings";
import { WorkspaceSettings } from "@/components/workspace-settings";

const pages: Record<string, () => ReactNode> = {
  workspace: () => <WorkspaceSettings />,
  members: () => <MembersSettings />,
  labels: () => <LabelSettings />,
  github: () => <GitHubSettings />,
};

export default async function SettingsSectionPage({ params }: { params: Promise<{ setting: string }> }) {
  const { setting } = await params;
  // Emails sent before still lead here.
  if (setting === "emails") redirect("/account");
  if (!Object.hasOwn(pages, setting)) notFound();
  return pages[setting]();
}
