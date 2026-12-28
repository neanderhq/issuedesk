"use client";

import { useCallback, useEffect, useState } from "react";
import { MailX } from "lucide-react";
import { ContentLoader } from "@/components/content-loader";
import { Problem, SettingsCard, useSlow } from "@/components/family";
import { requestJson } from "@/components/issues/issue-api";
import { useKnownState } from "@/components/known";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";

type Kind = "assigned" | "mentioned" | "comments";
type Settings = { emails: Record<Kind, boolean>; ready: boolean; address: string };

const kinds: Array<{ kind: Kind; label: string; hint: string }> = [
  { kind: "assigned", label: "Someone assigns an issue to you", hint: "Not when you assign it to yourself." },
  { kind: "mentioned", label: "Someone mentions you", hint: "With @ and your name, in a description or a comment." },
  { kind: "comments", label: "Someone comments on an issue you follow", hint: "You follow issues you created, were assigned to, commented on or were mentioned in." },
];

export function EmailSettings() {
  const [settings, setSettings] = useKnownState<Settings | null>("emails", null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoadError("");
    try { setSettings(await requestJson<Settings>("/api/settings/emails")); }
    catch (cause) { setLoadError(cause instanceof Error ? cause.message : "Your email settings could not be loaded."); }
  }, [setSettings]);
  useEffect(() => { void load(); }, [load]);
  const slow = useSlow(!settings && !loadError);

  async function change(kind: Kind, on: boolean) {
    const show = (value: boolean) => setSettings((current) => current && { ...current, emails: { ...current.emails, [kind]: value } });
    setError("");
    show(on);
    try { await requestJson("/api/settings/emails", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [kind]: on }) }); }
    catch (cause) { show(!on); setError(cause instanceof Error ? cause.message : "The change could not be saved."); }
  }

  if (!settings) return loadError ? <Problem title="Your email settings need attention" retry={() => void load()}>{loadError}</Problem> : slow && <ContentLoader label="Loading email settings" />;
  return <div className="settings-cards">
    {error && <Problem title="Not saved">{error}</Problem>}
    {!settings.ready && <Alert><MailX /><AlertTitle>Email is not set up here</AlertTitle><AlertDescription>No emails are sent. Everything arrives in your Inbox.</AlertDescription></Alert>}
    <SettingsCard title="Emails about work" description={settings.ready ? <>Emails go to {settings.address}. Several changes within a few minutes arrive in one email, and what you have already read in your Inbox is not sent.</> : undefined}>
      <ul className="switch-list" aria-label="Emails">{kinds.map(({ kind, label, hint }) => <li key={kind}>
        <div><label htmlFor={`email-${kind}`}>{label}</label><p id={`email-${kind}-hint`}>{hint}</p></div>
        <Switch id={`email-${kind}`} aria-describedby={`email-${kind}-hint`} checked={settings.ready && settings.emails[kind]} disabled={!settings.ready} onCheckedChange={(on) => void change(kind, on)} />
      </li>)}</ul>
    </SettingsCard>
  </div>;
}
