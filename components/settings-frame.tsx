"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/app-shell";
import { PanelEnter, SlideMark } from "@/components/motion";
import { settingsPlaces } from "@/components/navigation";
import { useViewer } from "@/components/workspace-context";

/** The pages under Settings: their menu at the side, one of them beside it. */
export function SettingsFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { role } = useViewer();
  const order = Math.max(0, settingsPlaces.findIndex((place) => place.href === path));
  const place = settingsPlaces[order];
  const description = place.href === "/settings/members" && role !== "Admin" ? "Only workspace Admins can manage invitations and member roles." : place.description;
  return <div className="settings-layout">
    <nav className="settings-nav" aria-label="Settings" data-slide-track="">
      <SlideMark className="settings-nav-mark" />
      {settingsPlaces.map(({ href, label }) => <Link key={href} href={href} prefetch aria-current={href === path ? "page" : undefined}>{label}</Link>)}
    </nav>
    <div className="settings-content"><PanelEnter order={order}><PageHeading title={place.title} description={description} />{children}</PanelEnter></div>
  </div>;
}
