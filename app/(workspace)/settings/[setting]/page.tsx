import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { EmailSettings } from "@/components/email-settings";
import { GitHubSettings } from "@/components/integrations/github-settings";
import { LabelSettings } from "@/components/labels/label-settings";
import { MembersSettings } from "@/components/members-settings";
import { WorkspaceSettings } from "@/components/workspace-settings";

const pages: Record<string, () => ReactNode> = {
  workspace: () => <WorkspaceSettings />,
  members: () => <MembersSettings />,
  labels: () => <LabelSettings />,
  emails: () => <EmailSettings />,
  github: () => <GitHubSettings />,
};

export default async function SettingsSectionPage({ params }: { params: Promise<{ setting: string }> }) {
  const { setting } = await params;
  if (!Object.hasOwn(pages, setting)) notFound();
  return pages[setting]();
}
