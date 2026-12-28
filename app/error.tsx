"use client";

import { AuthFrame } from "@/components/auth-form";
import { Button } from "@/components/ui/button";

export default function AppError({ retry }: { retry: () => void }) {
  return <AuthFrame title="This page could not be shown" description="Something went wrong here. Your saved work is safe.">
    <div className="issuedesk-auth-form"><Button className="issuedesk-auth-submit" onClick={() => retry()}>Try again</Button></div>
  </AuthFrame>;
}
