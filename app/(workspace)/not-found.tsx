"use client";

import Link from "next/link";
import { NoticePage } from "@/components/family";
import { Button } from "@/components/ui/button";
import { useRecordPlace } from "@/components/workspace-context";

export default function NotFound() {
  useRecordPlace("Page not found");
  return <NoticePage title="This page does not exist" action={<Button asChild><Link href="/inbox">Go to your inbox</Link></Button>}>The link may be old or mistyped. Everything else is still where it was.</NoticePage>;
}
