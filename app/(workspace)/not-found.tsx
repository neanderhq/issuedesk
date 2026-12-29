"use client";

import { PageLink } from "@/components/page-link";
import { NoticePage } from "@/components/family";
import { Button } from "@/components/ui/button";
import { useRecordPlace } from "@/components/workspace-context";

export default function NotFound() {
  useRecordPlace("Page not found");
  return <NoticePage title="This page does not exist" action={<Button asChild><PageLink href="/inbox">Go to your inbox</PageLink></Button>}>The link may be old or mistyped. Everything else is still where it was.</NoticePage>;
}
