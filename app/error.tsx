"use client";

import { AuthFrame } from "@/components/auth-frame";

export default function AppError({ retry }: { retry: () => void }) {
  return <AuthFrame title="This page could not be shown" description="Something went wrong here. Your saved work is safe.">
    <button type="button" data-action="primary" onClick={() => retry()}>Try again</button>
  </AuthFrame>;
}
