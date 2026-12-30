"use client";

import { NoticePage } from "@/components/family";
import { useTabTitle } from "@/components/tab-title";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({ retry }: { retry: () => void }) {
  useTabTitle("This page could not be shown");
  return <NoticePage title="This page could not be shown" action={<><Button onClick={() => retry()}>Try again</Button><Button asChild variant="outline"><a href="/my-issues">Go to My issues</a></Button></>}>Something went wrong here. Your saved work is safe.</NoticePage>;
}
