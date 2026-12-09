import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { tenantAuth } from "../../../../server/auth";
import { session } from "../../../../server/auth-schema";
import { getDb } from "../../../../server/db";
import { jsonError, parseJson, runRoute, validateMutation } from "../../../../server/http";
import { managedIdentities, memberships } from "../../../../server/schema";
export async function POST(request: Request) {
  return runRoute("native-password-session-revocation", async () => {
    const invalid = await validateMutation(request); if (invalid) return invalid;
    const parsed = await parseJson(request, z.object({ idToken: z.string().min(1).max(20000) }).strict()); if ("response" in parsed) return parsed.response;
    try {
      const identity = await tenantAuth().verifyIdToken(parsed.data.idToken, true);
      const [bound] = await getDb().select({ userId: managedIdentities.userId, subject: managedIdentities.subject, tenantId: managedIdentities.tenantId }).from(managedIdentities).innerJoin(memberships, eq(managedIdentities.userId, memberships.userId)).where(and(eq(managedIdentities.subject, identity.uid), eq(managedIdentities.tenantId, identity.firebase?.tenant || ""), eq(memberships.active, true))).limit(1);
      if (!bound || bound.subject !== identity.uid || bound.tenantId !== identity.firebase?.tenant || !identity.email_verified || Date.now()/1000 - identity.auth_time > 300) return jsonError("Sign in again to change your password.", 401);
      await tenantAuth().revokeRefreshTokens(identity.uid);
      await getDb().delete(session).where(eq(session.userId, bound.userId));
      return Response.json({ ok: true });
    } catch { return jsonError("Could not revoke sessions. Sign out and try again.", 503); }
  });
}
