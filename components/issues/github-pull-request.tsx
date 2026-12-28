"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Confirm, StatusBadge } from "@/components/family";
import { useKnownState } from "@/components/known";
import { Checkbox } from "@/components/ui/checkbox";
import { requestJson } from "./issue-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { formatDateTime } from "@/lib/date-format";
export type GitHubConnection={id:string;repository:string;status:string;reason:string|null;version:number;lastVerifiedAt:string};
type PullRequest={id:string;title:string;number:number;url:string;state:string;baseBranch:string;version:number;completeOnMerge:boolean;completionAppliedAt:string|null;lastVerifiedAt:string};
type State={configured:boolean;status:string;connection:GitHubConnection|null;link:PullRequest|null};
export function GitHubPullRequest({issueId,archived}:{issueId:string;archived:boolean}){
 const [data,setData]=useKnownState<State|null>(`pull-request:${issueId}`,null);const [url,setUrl]=useState("");const [optIn,setOptIn]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");const [saving,setSaving]=useState(false);const [confirm,setConfirm]=useState(false);const input=useRef<HTMLInputElement>(null);const errorRef=useRef<HTMLParagraphElement>(null);const focusAfterUnlink=useRef(false);
 const path=`/api/issues/${issueId}/pull-request`;
 const load=useCallback(async()=>{try{setData(await requestJson<State>(path));}catch(e){setError(e instanceof Error?e.message:"Could not load GitHub.");}},[path,setData]);
 useEffect(()=>{void load();},[load]);useLiveUpdates(load);useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 useEffect(()=>{if(focusAfterUnlink.current&&data&&!data.link&&!saving){input.current?.focus();focusAfterUnlink.current=false;}},[data,saving]);
 async function mutate(method:string,body:unknown,refresh=false){setSaving(true);setError("");setNotice("");try{await requestJson(path+(refresh?"/refresh":""),{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(method==="DELETE")focusAfterUnlink.current=true;setConfirm(false);setUrl("");setOptIn(false);setNotice(method==="DELETE"?"Pull request unlinked. Future events will not change this issue.":refresh?"Pull request verified with GitHub.":"Pull request saved.");await load();}catch(e){setError(e instanceof Error?e.message:"GitHub action failed. Your input is kept.");await load();}finally{setSaving(false);}}
 const link=data?.link;const connected=["connected","stale"].includes(data?.status??"");
 return <section data-panel="" aria-labelledby="github-pr-heading" className="grid min-w-0 content-start gap-3 p-4 sm:p-6"><h2 id="github-pr-heading" data-panel-title="">GitHub pull request</h2>
 {error&&<p ref={errorRef} tabIndex={-1} role="alert" className="break-words text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="text-sm">{notice}</p>}
 {!data?null:<>
 {data.status!=="connected"&&<div className="grid gap-1 text-sm"><p className="font-medium">{data.status==="unconfigured"?"GitHub is unconfigured":data.status==="unconnected"?"GitHub is not connected":`GitHub connection: ${data.status.replaceAll('_',' ')}`}</p><p className="text-muted-foreground">{data.status==="unconfigured"?"An operator must configure the GitHub App before an Admin can connect it.":data.connection?.reason??"An Admin must verify repository access."}</p><Link href="/settings/github" className="w-fit underline">GitHub settings</Link></div>}
 {link?<div className="grid min-w-0 gap-3"><div className="flex flex-wrap items-center gap-2"><StatusBadge tone={link.state==="Merged"?"done":link.state==="Open"?"moving":"quiet"}>{link.state}</StatusBadge><a href={link.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-words text-sm underline [overflow-wrap:anywhere]">#{link.number} · {link.title}</a></div><p className="break-words text-xs text-muted-foreground">Target branch: {link.baseBranch} · Last verified {formatDateTime(link.lastVerifiedAt)}</p><p className="text-xs text-muted-foreground">{link.completionAppliedAt?"Merge completion already applied. Later manual status changes are respected.":"Completion means this pull request merged into its target branch; it does not mean a deployment finished."}</p>
 <Label className="items-start font-normal leading-5"><Checkbox className="mt-0.5" aria-label="Complete issue when this pull request merges" checked={link.completeOnMerge} disabled={archived||saving||(!connected&&!link.completeOnMerge)} onCheckedChange={on=>void mutate("PATCH",{version:link.version,completeOnMerge:on===true})}/><span>Complete issue when this pull request merges{link.state==="Merged"&&!link.completeOnMerge&&!link.completionAppliedAt?" (already merged: enabling completes it now)":""}</span></Label>
 {!archived&&<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={saving||!connected} onClick={()=>void mutate("POST",{version:link.version},true)}>Refresh from GitHub</Button><Button variant="ghost" disabled={saving} onClick={()=>setConfirm(true)}>Unlink pull request</Button></div>}
 <Confirm open={confirm} title="Unlink this pull request?" action="Unlink now" cancel="Keep link" busy={saving} error={error} onConfirm={()=>void mutate("DELETE",{version:link.version})} onClose={()=>setConfirm(false)}>Future events stop changing this issue. Its status and audit history stay saved.</Confirm>
 </div>:connected&&!archived?<form className="grid min-w-0 gap-3" onSubmit={(event:FormEvent)=>{event.preventDefault();void mutate("POST",{url,completeOnMerge:optIn});}}><div className="grid gap-2"><Label htmlFor="github-pr-url">Pull request URL</Label><Input ref={input} id="github-pr-url" type="url" required maxLength={500} value={url} disabled={saving} onChange={e=>setUrl(e.target.value)} placeholder={`https://github.com/${data.connection?.repository}/pull/123`}/><p className="break-words text-xs text-muted-foreground">Only {data.connection?.repository} · visible to all workspace members.</p></div><Label className="items-start font-normal leading-5"><Checkbox className="mt-0.5" checked={optIn} disabled={saving} onCheckedChange={on=>setOptIn(on===true)}/><span>Complete issue when merged (an already merged pull request completes it now)</span></Label><Button className="w-fit" disabled={saving} type="submit">{saving?"Verifying…":"Link pull request"}</Button></form>:null}
 {archived&&<p className="text-xs text-muted-foreground">Archived issue: GitHub links are read-only and merge events do not complete it.</p>}
 </>}
 </section>;
}
