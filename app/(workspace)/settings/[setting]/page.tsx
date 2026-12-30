import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { GitHubSettings } from "@/components/integrations/github-settings";
import { LabelSettings } from "@/components/labels/label-settings";
import { MembersSettings } from "@/components/members-settings";
import { settingsPlaces } from "@/components/navigation";
import { WorkspaceSettings } from "@/components/workspace-settings";

const pages: Record<string, () => ReactNode> = {
  workspace: () => <WorkspaceSettings />,
  members: () => <MembersSettings />,
  labels: () => <LabelSettings />,
  github: () => <GitHubSettings />,
};

type SettingsProps = { params: Promise<{ setting: string }> };

/** The browser tab says the word of the settings menu. */
export async function generateMetadata({ params }: SettingsProps) {
  const href = `/settings/${(await params).setting}`;
  return { title: settingsPlaces.find((place) => place.href === href)?.label };
}

export default async function SettingsSectionPage({ params }: SettingsProps) {
  const { setting } = await params;
  // Emails sent before still lead here.
  if (setting === "emails") redirect("/account");
  if (!Object.hasOwn(pages, setting)) notFound();
  return pages[setting]();
}
