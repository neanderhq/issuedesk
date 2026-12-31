"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, MailX, MoreHorizontal, Send, UserCheck, UserMinus, UserPlus } from "lucide-react";
import { requestNativeReset } from "@/app/auth-client";
import { ContentLoader } from "@/components/content-loader";
import { Choice, Confirm, Problem, SettingsCard, StatusBadge, useSlow } from "@/components/family";
import { InitialsAvatar } from "@/components/initials-avatar";
import { requestJson } from "@/components/issues/issue-api";
import { useIssueOptions } from "@/components/issues/issue-options";
import { useKnownState } from "@/components/known";
import { useUnsaved } from "@/components/session/unsaved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useViewer } from "@/components/workspace-context";
import { formatDate } from "@/lib/date-format";

type Role = "Admin" | "Member";
type Member = { id: string; userId: string; name: string; email: string; role: Role; active: boolean; createdAt: string };
type Delivery = "sent" | "sending" | "unsure" | "failed" | "none";
type Invitation = { id: string; email: string; role: Role; expiresAt: string; expired: boolean; delivery: Delivery };
type MembersData = { members: Member[]; invitations: Invitation[]; emailReady: boolean };

const send = <T,>(path: string, method: string, body: unknown = {}) => requestJson<T>(`/api/settings/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const roles = [{ value: "Member", label: "Member" }, { value: "Admin", label: "Admin" }];

function deliveryText(delivery: Delivery | "off", email: string) {
  if (delivery === "sent") return `Invitation emailed to ${email}.`;
  if (delivery === "sending") return `The invitation email to ${email} is on its way.`;
  if (delivery === "unsure") return `The email to ${email} may not have arrived. Copy the link, or send it again.`;
  if (delivery === "failed") return `The email to ${email} could not be sent. Copy the link, or send it again.`;
  return "Invitation created. Email is not set up here, so copy the link and send it yourself.";
}
const deliveryLabel: Record<Delivery, string> = { sent: "Waiting, email sent", sending: "Sending email", unsure: "Email may not have arrived", failed: "Email not sent", none: "Waiting" };

function LinkField({ link, copy }: { link: string; copy: () => void }) {
  return <div className="form-field"><Label htmlFor="invite-link">Copyable invitation link</Label><div className="flex min-w-0 gap-2"><Input id="invite-link" readOnly value={link} onFocus={(event) => event.target.select()} /><Button type="button" variant="outline" onClick={copy}><Copy />Copy link</Button></div></div>;
}

export function MembersSettings() {
  return useViewer().role === "Admin" ? <ManageMembers /> : <TeamList />;
}

/** Everyone may see who is here. */
function TeamList() {
  const { userId } = useViewer();
  const members = useIssueOptions().members.filter((member) => member.active);
  return <SettingsCard title="Team members" description="To change a lost password, use Forgot password on the sign-in page.">
    {members.length > 0 && <Table aria-label="Team members"><TableHeader><TableRow><TableHead>Name</TableHead></TableRow></TableHeader>
      <TableBody>{members.map((member) => <TableRow key={member.id}><TableCell><Person id={member.id} name={member.name} you={member.id === userId} /></TableCell></TableRow>)}</TableBody></Table>}
  </SettingsCard>;
}

function Person({ id, name, email, you }: { id: string; name: string; email?: string; you: boolean }) {
  return <div className="team-person"><InitialsAvatar id={id} name={name} size="small" /><div><strong>{name}{you && <span className="team-you"> (you)</span>}</strong>{email && <span>{email}</span>}</div></div>;
}

function ManageMembers() {
  const viewer = useViewer();
  const [data, setData] = useKnownState<MembersData | null>("members", null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("Member");
  const beforeClosing = useUnsaved(inviting && Boolean(email), "the invitation");
  // The link of the invitation just made, or one the browser would not copy.
  const [inviteLink, setInviteLink] = useState("");
  const [toRevoke, setToRevoke] = useState<Invitation | null>(null);
  const [toRemove, setToRemove] = useState<Member | null>(null);
  const slow = useSlow(!data && !error);

  const reload = useCallback(async () => setData(await requestJson<MembersData>("/api/settings/members")), [setData]);
  const load = useCallback(() => { setError(""); reload().catch((cause) => setError(cause.message)); }, [reload]);
  useEffect(load, [load]);

  /** One thing at a time. Says what happened, and shows the list as it is afterwards. */
  async function run(action: () => Promise<string>, problem: string) {
    setPending(true); setError(""); setMessage("");
    try {
      setMessage(await action());
      await reload();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : problem);
      return false;
    } finally { setPending(false); }
  }
  /** A role shows at once and goes back if it could not be saved. */
  async function changeRole(member: Member, role: Role) {
    const show = (next: Role) => setData((current) => current && { ...current, members: current.members.map((item) => item.id === member.id ? { ...item, role: next } : item) });
    show(role);
    if (!await run(async () => { await send(`members/${encodeURIComponent(member.id)}`, "PATCH", { role }); return "Member role updated."; }, "The role could not be saved.")) show(member.role);
  }

  const createInvite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setInviteLink("");
    void run(async () => {
      const address = email.trim();
      const result = await send<{ inviteUrl: string; delivery: Delivery | "off" }>("invitations", "POST", { email: address, role: inviteRole });
      setInviteLink(result.inviteUrl);
      setEmail("");
      return deliveryText(result.delivery, address);
    }, "The invitation could not be created.");
  };
  const copyLink = async (link: string, copied: string) => {
    try { await navigator.clipboard.writeText(link); setMessage(copied); if (!inviting) setInviteLink(""); }
    catch { setInviteLink(link); setMessage("The link is ready. Copy it from the field."); }
  };
  async function copyInvitation(invitation: Invitation) {
    setPending(true); setError(""); setMessage("");
    try {
      const { inviteUrl, replaced } = await send<{ inviteUrl: string; replaced: boolean }>(`invitations/${encodeURIComponent(invitation.id)}`, "POST", { action: "link" });
      await copyLink(inviteUrl, `Link for ${invitation.email} copied.${replaced ? " It is a new link. The earlier one no longer works." : ""}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The link could not be copied."); }
    finally { setPending(false); }
  }
  const sendAgain = (invitation: Invitation) => run(async () => {
    const { delivery, replaced } = await send<{ delivery: Delivery | "off"; replaced: boolean }>(`invitations/${encodeURIComponent(invitation.id)}`, "POST", { action: "send" });
    return deliveryText(delivery, invitation.email) + (replaced ? " The earlier link no longer works." : "");
  }, "The invitation could not be sent.");

  const admins = data?.members.filter((member) => member.active && member.role === "Admin").length ?? 0;
  const active = data?.members.filter((member) => member.active).length ?? 0;
  const notes = <>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div role="status">{message && <p className="text-sm">{message}</p>}</div></>;
  const asking = inviting || Boolean(toRevoke) || Boolean(toRemove);

  if (!data) return error ? <Problem title="Members could not be loaded" retry={load}>{error}</Problem> : slow ? <ContentLoader label="Loading members" /> : null;
  return <div className="settings-cards">
    {!asking && (error || message || inviteLink) && <div className="form-stack">{notes}{inviteLink && <LinkField link={inviteLink} copy={() => void copyLink(inviteLink, "Link copied.")} />}</div>}
    <SettingsCard title="Team members" description={`${active} ${active === 1 ? "person" : "people"} with access to this workspace.`}
      actions={<Button type="button" disabled={pending} onClick={() => { setError(""); setMessage(""); setInviteLink(""); setInviting(true); }}><UserPlus />Invite teammate</Button>}>
      <Table aria-label="Team members" className="people-table"><TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Status</TableHead><TableHead>Role</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{data.members.map((member) => <TableRow key={member.id}>
          <TableCell><Person id={member.userId} name={member.name} email={member.email} you={member.userId === viewer.userId} /></TableCell>
          <TableCell><StatusBadge tone={member.active ? "done" : "stopped"}>{member.active ? "Active" : "Access removed"}</StatusBadge></TableCell>
          <TableCell className="role-cell">{member.active ? <Choice label={`Role for ${member.name}`} value={member.role} disabled={pending} onChange={(role) => void changeRole(member, role as Role)} options={roles} /> : <span className="quiet-cell">{member.role}</span>}</TableCell>
          <TableCell className="row-actions"><DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" disabled={pending} data-hint="More actions" aria-label={`More actions for ${member.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">{member.active ? <>
              <DropdownMenuItem onSelect={() => void run(async () => { const target = await send<{ email: string }>(`members/${encodeURIComponent(member.id)}/password-reset`, "POST"); await requestNativeReset(target.email); return `Password reset email requested for ${member.email}. Their workspace role is unchanged.`; }, "The reset email could not be requested.")}><KeyRound />Request reset email</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" disabled={member.role === "Admin" && admins === 1} onSelect={() => { setError(""); setMessage(""); setToRemove(member); }}><UserMinus />Remove access</DropdownMenuItem>
            </> : <DropdownMenuItem onSelect={() => void run(async () => { await send(`members/${encodeURIComponent(member.id)}`, "PATCH", { active: true }); return "Member restored."; }, "The member could not be restored.")}><UserCheck />Restore access</DropdownMenuItem>}</DropdownMenuContent>
          </DropdownMenu></TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </SettingsCard>
    <SettingsCard title="Invitations" description={data.emailReady ? "These people can join until their link expires." : "Email is not set up here. After you create an invitation, copy its link and send it yourself."}>
      {data.invitations.length ? <Table aria-label="Invitations" className="people-table"><TableHeader><TableRow><TableHead>Email</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Link</span></TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{data.invitations.map((invitation) => <TableRow key={invitation.id}>
          <TableCell><div className="team-person"><div><strong>{invitation.email}</strong><span>{invitation.role} · {invitation.expired ? "ended" : "expires"} {formatDate(invitation.expiresAt)}</span></div></div></TableCell>
          <TableCell><StatusBadge tone={invitation.expired || invitation.delivery === "failed" ? "stopped" : invitation.delivery === "unsure" ? "moving" : "quiet"}>{invitation.expired ? "Expired" : deliveryLabel[invitation.delivery]}</StatusBadge></TableCell>
          <TableCell className="link-cell">{!invitation.expired ? <Button type="button" variant="outline" disabled={pending} aria-label={`Copy the invitation link for ${invitation.email}`} onClick={() => void copyInvitation(invitation)}><Copy />Copy link</Button>
            : data.emailReady && <Button type="button" variant="outline" disabled={pending} aria-label={`Send the invitation to ${invitation.email} again`} onClick={() => void sendAgain(invitation)}><Send />Send again</Button>}</TableCell>
          <TableCell className="row-actions"><DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" disabled={pending} data-hint="More actions" aria-label={`More actions for ${invitation.email}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {data.emailReady && !invitation.expired && <DropdownMenuItem onSelect={() => void sendAgain(invitation)}><Send />Send again</DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onSelect={() => { setError(""); setMessage(""); setInviteLink(""); setToRevoke(invitation); }}><MailX />Revoke invitation</DropdownMenuItem>
            </DropdownMenuContent></DropdownMenu></TableCell>
        </TableRow>)}</TableBody>
      </Table> : <p className="settings-card-empty">No invitations are waiting.</p>}
    </SettingsCard>
    <p className="text-sm text-muted-foreground">Members can choose a new password themselves with Forgot password on the sign-in page. A new password does not give a removed member access again.</p>

    <Dialog open={inviting} onOpenChange={(open) => { if (!open && !pending) beforeClosing(() => { setInviting(false); setInviteLink(""); setMessage(""); }); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Invite a teammate</DialogTitle><DialogDescription>{data.emailReady ? "They get an email with a link to join this workspace." : "Email is not set up here. After you create the invitation, copy its link and send it yourself."}</DialogDescription></DialogHeader>
        <form className="form-stack" onSubmit={createInvite}>
          <div className="form-field"><Label htmlFor="invite-email">Email address</Label><Input id="invite-email" type="email" autoComplete="off" placeholder="name@company.com" value={email} disabled={pending} onChange={(event) => setEmail(event.target.value)} required /></div>
          <div className="form-field"><Label htmlFor="invite-role">Role</Label><Choice id="invite-role" label="Role" value={inviteRole} disabled={pending} onChange={(role) => setInviteRole(role as Role)} options={roles} /></div>
          {notes}
          {inviteLink && <LinkField link={inviteLink} copy={() => void copyLink(inviteLink, "Link copied.")} />}
          <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => beforeClosing(() => { setInviting(false); setInviteLink(""); setMessage(""); })}>Close</Button><Button type="submit" disabled={pending || !email.trim()}><Send />{pending ? "Working…" : data.emailReady ? "Send invite" : "Create invite"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Confirm open={Boolean(toRemove)} title={`Remove access for ${toRemove?.name}?`} action="Remove access" busy={pending} error={error} onClose={() => { setToRemove(null); setError(""); }}
      onConfirm={() => void run(async () => { await send(`members/${encodeURIComponent(toRemove!.id)}`, "DELETE"); return "Member removed. They are signed out everywhere."; }, "The member could not be removed.").then((done) => { if (done) setToRemove(null); })}>They are signed out at once and cannot sign in again. Their work and history stay. You can restore them later.</Confirm>
    <Confirm open={Boolean(toRevoke)} title="Revoke this invitation?" action="Revoke invitation" busy={pending} error={error} onClose={() => { setToRevoke(null); setError(""); }}
      onConfirm={() => void run(async () => { await send(`invitations/${encodeURIComponent(toRevoke!.id)}`, "DELETE"); return "Invitation revoked."; }, "The invitation could not be revoked.").then((done) => { if (done) setToRevoke(null); })}>{`The link for ${toRevoke?.email} stops working. You can invite this person again later.`}</Confirm>
  </div>;
}
