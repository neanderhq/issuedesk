"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ContentLoader } from "@/components/content-loader";
import { Confirm, SettingsCard, StatusBadge, useSlow } from "@/components/family";
import { useKnownState } from "@/components/known";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { requestJson } from "@/components/issues/issue-api";
import type { GitHubConnection } from "@/components/issues/github-pull-request";
import { Button } from "@/components/ui/button";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { formatDateTime } from "@/lib/date-format";
type State={configured:boolean;status:string;connection:GitHubConnection|null;canManage:boolean;offeredRepository:string|null};
export function GitHubSettings(){
 const [data,setData]=useKnownState<State|null>("github",null);const [consent,setConsent]=useState(false);const [confirm,setConfirm]=useState(false);const [saving,setSaving]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");const errorRef=useRef<HTMLParagraphElement>(null);const slow=useSlow(!data&&!error);
 const load=useCallback(async()=>{try{setData(await requestJson<State>("/api/integrations/github"));}catch(e){setError(e instanceof Error?e.message:"Could not load GitHub settings.");}},[setData]);useEffect(()=>{void load();},[load]);useLiveUpdates(load);useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 async function mutate(method:string){setSaving(true);setError("");setNotice("");try{await requestJson("/api/integrations/github",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify({version:data?.connection?.version??0,...(method==="POST"?{shareWithWorkspace:true}:{})})});setConfirm(false);setConsent(false);setNotice(method==="DELETE"?"Disconnected. Completion automation is disabled.":"Repository access verified. Link a pull request from an issue.");await load();}catch(e){setError(e instanceof Error?e.message:"GitHub action failed.");await load();}finally{setSaving(false);}}
 const status=!data?"":data.status==="unconfigured"?"Unconfigured":data.status.replaceAll("_"," ").replace(/^./,letter=>letter.toUpperCase());
 const disconnect=data?.connection&&data.status!=="disconnected"&&<Button type="button" variant="outline" className="w-fit" disabled={saving} onClick={()=>setConfirm(true)}>Disconnect GitHub</Button>;
 return <div className="settings-cards">
  {error&&<p ref={errorRef} tabIndex={-1} role="alert" className="break-words text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="text-sm">{notice}</p>}
  {!data?slow&&<ContentLoader compact label="Loading the connection"/>:<SettingsCard title="GitHub integration" description={data.connection?`Last verified ${formatDateTime(data.connection.lastVerifiedAt)}`:"One repository for this workspace."} actions={<StatusBadge tone={data.status==="connected"?"done":data.status==="stale"?"moving":"quiet"}>{status}</StatusBadge>}>
   <div className="settings-card-body form-stack text-sm">
    {data.connection&&<p className="[overflow-wrap:anywhere]">Repository: {data.connection.repository}</p>}{data.connection?.reason&&<p>{data.connection.reason}</p>}
    {!data.configured&&<p className="text-muted-foreground">An operator must configure a GitHub App installation, repository and webhook secret on the IssueDesk server. No credentials are entered in this workspace.</p>}
    {!data.canManage?<p className="text-muted-foreground">An Admin manages this connection. Members can link pull requests after it is verified.</p>:<>
     {data.offeredRepository&&<p className="[overflow-wrap:anywhere]">Operator-configured repository: {data.offeredRepository}</p>}
     {data.configured?<form className="form-stack" onSubmit={(event:FormEvent)=>{event.preventDefault();void mutate("POST");}}><Label className="items-start font-normal leading-5"><Checkbox className="mt-0.5" checked={consent} disabled={saving} onCheckedChange={on=>setConsent(on===true)}/><span>I allow all members of this workspace to see linked pull request titles, states, URLs and target branches from the operator-configured repository.</span></Label><div className="flex flex-wrap gap-2"><Button type="submit" disabled={!consent||saving}>{saving?"Verifying…":"Verify and connect repository"}</Button>{disconnect}</div></form>:disconnect}
    </>}
   </div>
  </SettingsCard>}
  <Confirm open={confirm} title="Disconnect GitHub?" action="Disconnect now" cancel="Keep connection" busy={saving} error={error} onConfirm={()=>void mutate("DELETE")} onClose={()=>setConfirm(false)}>Existing metadata and audit history stay saved. All completion opt-ins are disabled and must be selected again after reconnection.</Confirm>
 </div>;
}
