"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ellipsis, GitMerge, LoaderCircle, Pencil, RotateCw, Unlink } from "lucide-react";
import { Confirm, StatusBadge } from "@/components/family";
import { useKnownState } from "@/components/known";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/date-format";
import { DetailRow, ownEscape } from "./inline";
import { requestJson } from "./issue-api";

export type GitHubConnection = { id: string; repository: string; status: string; reason: string | null; version: number; lastVerifiedAt: string };
type PullRequest = { id: string; title: string; number: number; url: string; state: string; baseBranch: string; version: number; completeOnMerge: boolean; completionAppliedAt: string | null; lastVerifiedAt: string };
type State = { configured: boolean; status: string; connection: GitHubConnection | null; link: PullRequest | null };

/** The pull request as one of the details. Without a connection to GitHub there is no field, only a link that is there already. */
export function GitHubPullRequest({ issueId, locked }: { issueId: string; locked: boolean }) {
  const [data, setData] = useKnownState<State | null>(`pull-request:${issueId}`, null);
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const path = `/api/issues/${encodeURIComponent(issueId)}/pull-request`;
  // A connection that cannot be read is no reason for a message on every issue.
  const load = useCallback(async () => { try { setData(await requestJson<State>(path)); } catch { /* The next live update asks again. */ } }, [path, setData]);
  useEffect(() => { void load(); }, [load]);
  useLiveUpdates(load);
  useEffect(() => { if (address === null && !saving && back.current) { back.current = false; button.current?.focus(); } }, [address, saving, data]);
  const link = data?.link;
  const connected = ["connected", "stale"].includes(data?.status ?? "");
  const stop = (byKey: boolean) => { back.current = byKey; setAddress(null); setError(""); };

  async function send(method: string, body: object, part = "") {
    setSaving(true); setError("");
    try { await requestJson(path + part, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return true; }
    catch (cause) { setError(cause instanceof Error ? cause.message : "GitHub did not answer. Try again."); return false; }
    finally { await load(); setSaving(false); }
  }
  async function choose(typed: string) {
    const url = typed.trim();
    if (saving) return;
    if (!url || url === link?.url) { stop(true); return; }
    // One pull request at a time: the new one takes the place of the old one.
    if (link && !await send("DELETE", { version: link.version })) return;
    if (await send("POST", { url, completeOnMerge: link?.completeOnMerge ?? false })) stop(true);
  }

  if (!data || (!link && (!connected || locked))) return null;
  const change = !locked && connected;
  return <DetailRow label="Pull request" note={error && <p role="alert" className="detail-note text-destructive!">{error}</p>}>
    {address !== null ? <div className="pull-request-edit">
      <input {...ownEscape} autoFocus type="url" className="detail-value detail-input" aria-label="Pull request link" aria-invalid={Boolean(error)} value={address} maxLength={500} disabled={saving} placeholder={`github.com/${data.connection?.repository}/pull/…`}
        onChange={(event) => { setAddress(event.target.value); setError(""); }} onBlur={() => { if (!address.trim() || address === link?.url) stop(false); else void choose(address); }}
        onPaste={(event) => { const text = event.clipboardData.getData("text/plain").trim(); if (!address && /^https:\/\/\S+\/pull\/\d+/.test(text)) { event.preventDefault(); setAddress(text); void choose(text); } }}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void choose(address); } if (event.key === "Escape") { event.preventDefault(); stop(true); } }} />
      {saving && <LoaderCircle data-loader="spin" aria-label="Checking with GitHub" />}
    </div>
      : link ? <div className="pull-request">
        <a className="detail-value" href={link.url} target="_blank" rel="noopener noreferrer"><StatusBadge tone={link.state === "Merged" ? "done" : link.state === "Open" ? "moving" : "quiet"}>{link.state}</StatusBadge><span>#{link.number} {link.title}</span></a>
        {!locked && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button ref={button} size="icon" variant="ghost" aria-label="More for the pull request" disabled={saving}>{saving ? <LoaderCircle data-loader="spin" /> : <Ellipsis />}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-80" onCloseAutoFocus={(event) => { if (address !== null) event.preventDefault(); }}>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Into {link.baseBranch} · checked {formatDateTime(link.lastVerifiedAt)}{!connected && <> · {data.connection?.reason ?? "GitHub needs attention"}</>}</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={link.completeOnMerge} disabled={!connected && !link.completeOnMerge} onCheckedChange={(on) => void send("PATCH", { version: link.version, completeOnMerge: on })}><span className="grid"><span className="flex items-center gap-2"><GitMerge />Complete the issue when it merges</span>{link.state === "Merged" && !link.completeOnMerge && !link.completionAppliedAt && <small className="text-muted-foreground">Already merged: this completes the issue now.</small>}</span></DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {connected && <DropdownMenuItem onSelect={() => void send("POST", { version: link.version }, "/refresh")}><RotateCw />Refresh from GitHub</DropdownMenuItem>}
            {change && <DropdownMenuItem onSelect={() => { setError(""); setAddress(link.url); }}><Pencil />Change link</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" onSelect={() => { setError(""); setConfirm(true); }}><Unlink />Unlink</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
        : <button ref={button} type="button" className="detail-value" data-empty="" onClick={() => { setError(""); setAddress(""); }}>Add pull request</button>}
    {link && <Confirm open={confirm} title="Unlink this pull request?" action={saving ? "Unlinking…" : "Unlink"} cancel="Keep link" busy={saving} error={confirm ? error : ""} onConfirm={() => void send("DELETE", { version: link.version }).then((ok) => { if (ok) { back.current = true; setConfirm(false); } })} onClose={() => setConfirm(false)}>Future events on GitHub stop changing this issue. Its status and history stay.</Confirm>}
  </DetailRow>;
}
