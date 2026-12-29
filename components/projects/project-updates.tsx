"use client";
import { Choice, Confirm, Problem, StatusBadge, useSlow } from "@/components/family";
import { ContentLoader } from "@/components/content-loader";
import { useKnownState } from "@/components/known";
import { DisclosureSummary } from "@/components/ui/native-controls";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { FormattedText } from "@/components/text/formatted-text";
import { TextEditor, useTextProblem } from "@/components/text/text-editor";
import { tickTask, type Task } from "@/lib/markdown";
import { ApiError, requestJson } from "@/components/issues/issue-api";
import { useLiveUpdates } from "@/components/live-updates/use-live-updates";
import { formatDateTime } from "@/lib/date-format";
import { useUnsaved } from "@/components/session/unsaved";
type Health="On track"|"At risk"|"Off track";
type Revision={id:string;version:number;health:Health;body:string;actorName:string;action:string;createdAt:string};
type Update={id:string;authorName:string;health:Health;body:string;version:number;createdAt:string;updatedAt:string;withdrawnAt:string|null;canEdit:boolean;revisions:Revision[]};
const healths:Health[]=["On track","At risk","Off track"];
type Loaded={updates:Update[];latestId:string|null;canPublish:boolean};
export function ProjectUpdates({projectId,archived}:{projectId:string;archived:boolean}){
 const [{updates:rows,latestId,canPublish},setLoaded,seen]=useKnownState<Loaded>(`updates:${projectId}`,{updates:[],latestId:null,canPublish:false});const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const [body,setBody]=useState("");const [health,setHealth]=useState<Health>("On track");const [editing,setEditing]=useState<Update|null>(null);useUnsaved(body.trim()!==(editing?.body??"").trim(),"the project update");const [saving,setSaving]=useState(false);const [conflictVersion,setConflictVersion]=useState<number|null>(null);const [withdrawing,setWithdrawing]=useState<Update|null>(null);const input=useRef<HTMLDivElement>(null);const toText=()=>input.current?.querySelector<HTMLElement>("[role=textbox], textarea")?.focus();const textProblem=useTextProblem(body);const ticks=useRef<Promise<unknown>>(Promise.resolve());const errorRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 const load=useCallback(async()=>{try{setLoaded(await requestJson<Loaded>(`/api/projects/${projectId}/updates`));}catch(cause){setError(cause instanceof Error?cause.message:"Project updates could not be loaded.");}},[projectId,setLoaded]);const slow=useSlow(!seen&&!error);
 useEffect(()=>{void load();},[load]);useLiveUpdates(load);
 async function publish(event:FormEvent){event.preventDefault();setSaving(true);setError("");setNotice("");try{await requestJson(`/api/projects/${projectId}/updates${editing?'/'+editing.id:''}`,{method:editing?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({body,health,...(editing?{version:editing.version}:{})})});setBody("");setHealth("On track");setEditing(null);setConflictVersion(null);setNotice(editing?"Update saved. Previous revisions remain in history.":"Project update published.");await load();toText();}catch(cause){setError(cause instanceof Error?cause.message:"The update could not be saved. Your draft is kept.");if(cause instanceof ApiError&&cause.status===409&&(cause.current as Update|undefined)?.version)setConflictVersion((cause.current as Update).version);}finally{setSaving(false);}}
 function edit(row:Update){setEditing(row);setBody(row.body);setHealth(row.health);setConflictVersion(null);setError("");toText();}
 /** Ticks an item in the latest text of an update, whoever else is ticking. */
 function tick(row:Update,task:Task,checked:boolean){
  setError("");setLoaded(current=>({...current,updates:current.updates.map(item=>item.id===row.id?{...item,body:tickTask(item.body,task,checked)??item.body}:item)}));
  ticks.current=ticks.current.then(async()=>{try{let latest=(await requestJson<Loaded>(`/api/projects/${projectId}/updates`)).updates.find(item=>item.id===row.id);
   for(let attempt=0;latest;attempt+=1){const next=tickTask(latest.body,task,checked);if(next===null)throw new Error("Someone else changed this item. The latest text is shown now.");
    try{await requestJson(`/api/projects/${projectId}/updates/${row.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({body:next,health:latest.health,version:latest.version})});break;}
    catch(cause){const current=cause instanceof ApiError&&cause.status===409?cause.current as Update|undefined:undefined;if(!current?.version||attempt===3)throw cause;latest=current;}}
  }catch(cause){setError(cause instanceof Error?cause.message:"The item could not be saved.");}await load();});
 }
 async function withdraw(row:Update){setSaving(true);setError("");try{await requestJson(`/api/projects/${projectId}/updates/${row.id}`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({version:row.version})});setWithdrawing(null);setNotice("Update withdrawn. Its text and revisions remain in history.");if(editing?.id===row.id){setEditing(null);setBody("");setConflictVersion(null);}await load();}catch(cause){setError(cause instanceof Error?cause.message:"Could not withdraw this update.");void load();}finally{setSaving(false);}}
 const latest=rows.find(row=>row.id===latestId);
 return <section className="grid min-w-0 gap-4" aria-labelledby="project-updates-heading"><h2 id="project-updates-heading">Project updates</h2>
  {error&&!withdrawing&&<div ref={errorRef} tabIndex={-1}><Problem title="Update needs attention" label="Refresh history (keep draft)" retry={()=>{setError("");void load();}}>{error}</Problem></div>}{notice&&<p role="status" className="text-sm">{notice}</p>}
  {latest&&<Card aria-label="Latest project health"><CardHeader><CardTitle className="flex flex-wrap items-center gap-2">Latest health <StatusBadge>{latest.health}</StatusBadge></CardTitle><p className="text-xs text-muted-foreground">{latest.authorName} · {formatDateTime(latest.createdAt)}</p></CardHeader><CardContent className="min-w-0 break-words"><FormattedText value={latest.body}/></CardContent></Card>}
  {archived?<p className="text-sm text-muted-foreground">Archived project: updates and their revisions are read-only.</p>:canPublish&&<Card><CardContent className="pt-5"><form onSubmit={publish} className="grid min-w-0 gap-3" aria-label={editing?"Edit project update":"Publish project update"}>
   <div className="grid gap-2"><Label htmlFor="project-update-health">Project health</Label><Choice id="project-update-health" label="Project health" value={health} disabled={saving} onChange={value=>setHealth(value as Health)} options={healths.map(value=>({value,label:value,show:<StatusBadge>{value}</StatusBadge>}))}/></div>
   <div ref={input} className="grid gap-2"><TextEditor id="project-update-body" title={editing?"Edit update":"Write an update"} label={editing?"Edit update":"Write an update"} value={body} disabled={saving} onChange={setBody} placeholder="Progress, risks and next steps…"/></div>
   {conflictVersion!==null&&<Button type="button" variant="outline" onClick={()=>{if(editing)setEditing({...editing,version:conflictVersion});setConflictVersion(null);setError("Your draft is kept. Save again to replace the latest update; its previous revision stays in history.");}}>Keep my draft and use latest version</Button>}
   <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving||conflictVersion!==null||!body.trim()||Boolean(textProblem)}>{saving?"Saving…":editing?"Save update":"Publish update"}</Button>{editing&&<Button type="button" variant="outline" disabled={saving} onClick={()=>{setEditing(null);setBody("");setHealth("On track");setConflictVersion(null);setError("");toText();}}>Cancel edit</Button>}</div>
  </form></CardContent></Card>}
  {!seen?slow&&<ContentLoader compact label="Loading project updates"/>:rows.length===0?<p className="text-sm text-muted-foreground">No project updates yet. Share the first health note when ready.</p>:<div className="grid min-w-0 gap-3"><h3 className="text-sm font-medium">History · newest first</h3>{rows.map(row=><Card key={row.id} data-testid={`project-update-${row.id}`} className="min-w-0"><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><StatusBadge>{row.health}</StatusBadge><span className="text-xs text-muted-foreground">{row.authorName} · {formatDateTime(row.createdAt)}</span></div>{row.withdrawnAt&&<p className="text-sm font-medium">Withdrawn · retained for history</p>}</CardHeader><CardContent className="grid min-w-0 gap-3 break-words"><FormattedText value={row.body} onTick={row.canEdit&&!archived&&editing?.id!==row.id?(task,checked)=>tick(row,task,checked):undefined}/>{row.canEdit&&<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={saving} onClick={()=>edit(row)}>Edit update</Button><Button variant="ghost" disabled={saving} onClick={()=>{setError("");setWithdrawing(row);}}>Withdraw</Button></div>}<details className="min-w-0 rounded-md border p-3"><DisclosureSummary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">Revision history ({row.revisions.length})</DisclosureSummary><div className="mt-3 grid gap-3">{row.revisions.map(rev=><div key={rev.id} className="grid min-w-0 gap-1 border-t pt-3 text-sm"><p className="text-xs text-muted-foreground">Version {rev.version} · {rev.action} by {rev.actorName} · {formatDateTime(rev.createdAt)}</p><StatusBadge>{rev.health}</StatusBadge><FormattedText value={rev.body}/></div>)}</div></details></CardContent></Card>)}</div>}
  <Confirm open={Boolean(withdrawing)} title="Withdraw this update?" action="Withdraw update" cancel="Keep update" busy={saving} error={error} onConfirm={()=>{if(withdrawing)void withdraw(withdrawing);}} onClose={()=>setWithdrawing(null)}>Its text and revisions remain visible in history.</Confirm>
 </section>;
}
