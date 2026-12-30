"use client";

import { PageLink } from "@/components/page-link";
import { NoticePage } from "@/components/family";
import { Button } from "@/components/ui/button";
import { useRecordPlace } from "@/components/workspace-context";

export function MissingPage() {
  useRecordPlace("Page not found");
  return <NoticePage title="This page does not exist" action={<Button asChild><PageLink href="/my-issues">Go to My issues</PageLink></Button>}>The link may be old or mistyped. Everything else is still where it was.</NoticePage>;
}
