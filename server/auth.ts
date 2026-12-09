import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth as firebaseAuth } from "firebase-admin/auth";
import { getDb } from "./db";
import { session, user } from "./auth-schema";
import { managedIdentities } from "./schema";

import { appOrigin, authConfiguration } from "./auth-configuration";
export { appOrigin, authConfiguration } from "./auth-configuration";

export function tenantAuth() {
  const config = authConfiguration();
  const name = "issuedesk-" + config.projectId;
  const app = getApps().find(app => app.name === name) ?? initializeApp({
    projectId: config.projectId,
    ...(config.emulatorUrl ? {} : { credential: applicationDefault() }),
  }, name);
  return firebaseAuth(app).tenantManager().authForTenant(config.tenantId);
}

export function sessionCookieName() { return "issuedesk." + authConfiguration().tenantId + ".session"; }
export function sessionId(token: string) { return createHash("sha256").update(token).digest("hex"); }
export function sessionCookie(headers: Headers) {
  const name = sessionCookieName() + "=";
  const cookie = headers.get("cookie")?.split(";").map(value => value.trim()).find(value => value.startsWith(name));
  return cookie?.slice(name.length);
}

async function getSession({ headers }: { headers: Headers }) {
  // Missing configuration never falls back to legacy credentials or cookies.
  const cookie = (() => { try { return sessionCookie(headers); } catch { return undefined; } })();
  if (!cookie || !/^[A-Za-z0-9_-]{43}$/.test(cookie)) return null;
  const [record] = await getDb().select({ session, user, identity: managedIdentities }).from(session)
    .innerJoin(user, eq(session.userId, user.id))
    .innerJoin(managedIdentities, eq(managedIdentities.userId, user.id))
    .where(and(eq(session.id, sessionId(cookie)), gt(session.expiresAt, new Date()), eq(managedIdentities.tenantId, authConfiguration().tenantId))).limit(1);
  if (!record) return null;
  try {
    const identity = await tenantAuth().getUser(record.identity.subject);
    if (identity.disabled || !identity.emailVerified || record.session.createdAt.getTime() < Date.parse(identity.tokensValidAfterTime || "1970-01-01")) return null;
    return { session: record.session, user: record.user };
  } catch { return null; }
}

// Preserve the app's existing authorization call site; this is one native implementation.
export function getAuth() { return { api: { getSession } }; }
