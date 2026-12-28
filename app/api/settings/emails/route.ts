import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db";
import { jsonError, parseJson, requireWorkspaceAccess, runRoute, validateMutation } from "@/server/http";
import { noticeMailReady } from "@/server/notices";
import { memberships } from "@/server/schema";

export const dynamic = "force-dynamic";

const choice = { assigned: memberships.emailAssigned, mentioned: memberships.emailMentioned, comments: memberships.emailComments };
const changeSchema = z.object({ assigned: z.boolean(), mentioned: z.boolean(), comments: z.boolean() }).partial().strict();
type Member = Extract<Awaited<ReturnType<typeof requireWorkspaceAccess>>, { membership: unknown }>;
const own = ({ membership, session }: Member) => and(eq(memberships.workspaceId, membership.workspaceId), eq(memberships.userId, session.user.id));

/** The signed-in person's own choice. Nobody sets it for somebody else. */
export async function GET(request: Request) {
  return runRoute("settings-emails-read", async () => {
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    const [emails] = await getDb().select(choice).from(memberships).where(own(access));
    return Response.json({ emails, ready: noticeMailReady(), address: access.session.user.email });
  });
}

export async function PATCH(request: Request) {
  return runRoute("settings-emails-update", async () => {
    const invalid = await validateMutation(request);
    if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request);
    if ("response" in access) return access.response;
    const parsed = await parseJson(request, changeSchema);
    if ("response" in parsed) return parsed.response;
    const { assigned, mentioned, comments } = parsed.data;
    if ([assigned, mentioned, comments].every((value) => value === undefined)) return jsonError("Choose what to change", 400);
    const [emails] = await getDb().update(memberships).set({ emailAssigned: assigned, emailMentioned: mentioned, emailComments: comments }).where(own(access)).returning(choice);
    return Response.json({ emails });
  });
}
