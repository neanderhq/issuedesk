"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/app-shell";
import { ContentLoader } from "@/components/content-loader";
import { PanelEnter, SlideMark } from "@/components/motion";
import { settingsPlaces } from "@/components/navigation";
import { PageLink, useComing } from "@/components/page-link";
import { useViewer } from "@/components/workspace-context";

/** The pages under Settings: their menu at the side, one of them beside it. */
export function SettingsFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { role } = useViewer();
  const { coming, slow } = useComing();
  const open = settingsPlaces.findIndex((place) => place.href === path);
  const next = settingsPlaces.findIndex((place) => place.href === coming);
  // The pressed page lights up at once. Its heading and a loader come only when it takes long.
  const waiting = slow && next >= 0;
  const order = Math.max(0, waiting ? next : open);
  const lit = next >= 0 ? next : open;
  const place = settingsPlaces[order];
  const description = place.href === "/settings/members" && role !== "Admin" ? "Only workspace Admins can manage invitations and member roles." : place.description;
  return <div className="settings-layout">
    <nav className="settings-nav" aria-label="Settings" data-slide-track="">
      <SlideMark className="settings-nav-mark" />
      {settingsPlaces.map(({ href, label, icon: Icon }, index) => <PageLink key={href} href={href} prefetch aria-current={index === lit ? "page" : undefined}><Icon aria-hidden="true" /><span>{label}</span></PageLink>)}
    </nav>
    <div className="settings-content"><PanelEnter order={order}><PageHeading title={place.title} description={description} />{waiting ? <ContentLoader /> : children}</PanelEnter></div>
  </div>;
}
