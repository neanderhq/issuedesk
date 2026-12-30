import assert from "node:assert/strict";
import { test } from "node:test";
import { and, eq, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { NodePgTransaction } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { PATCH } from "../app/api/settings/members/[memberId]/route";
import { POST as signIn } from "../app/api/auth/managed/route";
import { sessionCookieName, tenantAuth } from "../server/auth";
import { session as authSession } from "../server/auth-schema";
import { getDb } from "../server/db";
import type { withWorkspaceAdminLock } from "../server/http";
import { updateIntakeDestination } from "../server/issue-intake";
import { managedIdentities, memberships, workspaceLogos, workspaces } from "../server/schema";

type Transaction = Parameters<Parameters<typeof withWorkspaceAdminLock>[1]>[0];

test("pending Admin writes recheck access and the original session", async (t) => {
  const origin = "http://localhost:3000";
  const testEnv = {
    DATABASE_URL: "postgresql://test.invalid/workspace",
    ISSUEDESK_APP_URL: origin,
    NEANDER_AUTH_PROJECT_ID: "demo-issuedesk-workspace",
    NEANDER_AUTH_TENANT_ID: "fixture-tenant",
    NEANDER_AUTH_API_KEY: "fixture-key",
    NEANDER_AUTH_DOMAIN: "example.test",
  };
  for (const [name, value] of Object.entries(testEnv)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }

  const dialect = new PgDialect();
  const identity = { user: { id: "caller-user" }, session: { id: "original-session" } };
  const membership = { id: "caller-member", workspaceId: "workspace", role: "Admin" };
  const targetId = "00000000-0000-4000-8000-000000000001";

  for (const scenario of [
    { name: "the caller is demoted", active: true, role: "Member", session: "current", error: "Admin role required" },
    { name: "the caller is removed", active: false, role: "Admin", session: "removed", error: "Active workspace membership required" },
    { name: "the caller is restored with a different session", active: true, role: "Admin", session: "replaced", error: "Session is no longer valid" },
    { name: "the original session expires", active: true, role: "Admin", session: "expired", error: "Session is no longer valid" },
    { name: "the native provider revokes the original session", active: true, role: "Admin", session: "revoked", error: "Session is no longer valid" },
    { name: "the original session expires during the final provider lookup", active: true, role: "Admin", session: "expires-during-provider", error: "Session is no longer valid" },
    { name: "intake settings stay unchanged when the caller is demoted", active: true, role: "Member", session: "current", error: "Admin role required", intake: true },
    { name: "intake settings stay unchanged when the caller is removed", active: false, role: "Admin", session: "removed", error: "Active workspace membership required", intake: true },
  ]) {
    await t.test(scenario.name, { timeout: 1000 }, async (t) => {
      const queued = Promise.withResolvers<void>();
      const acquired = Promise.withResolvers<void>();
      const providerStarted = Promise.withResolvers<void>();
      const providerReleased = Promise.withResolvers<void>();
      const expiresDuringProvider = scenario.session === "expires-during-provider";
      if (expiresDuringProvider) t.mock.timers.enable({ apis: ["Date"] });
      t.mock.method(Pool.prototype, "connect", async () => ({
        release() {},
        async query(query: { text: string }) {
          if (query.text.startsWith("SELECT pg_try_advisory_xact_lock")) {
            queued.resolve();
            await acquired.promise;
            return { rows: [{ acquired: true }] };
          }
          assert.match(query.text, /^(begin|commit|rollback)$/);
          return { rows: [] };
        },
      }));
      const db = getDb();
      const auth = tenantAuth();
      let tokensValidAfterTime: string | undefined;
      let lookups = 0;
      const getUser = t.mock.method(auth, "getUser", (async (subject: string) => {
        assert.equal(subject, "fixture-subject");
        if (++lookups === 2 && expiresDuringProvider) {
          providerStarted.resolve();
          await providerReleased.promise;
        }
        return { disabled: false, emailVerified: true, tokensValidAfterTime };
      }) as typeof auth.getUser);
      const createdAt = new Date();

      const selectAccess = () => ({
        from(table: unknown) {
          if (table === authSession) {
            return {
              innerJoin: () => ({
                innerJoin: () => ({
                  where: () => ({
                    limit: async () => [{
                      user: identity.user,
                      session: { ...identity.session, createdAt },
                      identity: { subject: "fixture-subject" },
                    }],
                  }),
                }),
              }),
            };
          }
          assert.equal(table, memberships);
          return {
            innerJoin(table: unknown) {
              assert.equal(table, workspaces);
              const query = {
                leftJoin(table: unknown) {
                  assert.equal(table, workspaceLogos);
                  return query;
                },
                where(predicate: SQL) {
                  const expected = and(eq(memberships.userId, identity.user.id), eq(memberships.active, true));
                  assert.deepEqual(dialect.sqlToQuery(predicate), dialect.sqlToQuery(expected!));
                  return { limit: async () => [membership] };
                },
              };
              return query;
            },
          };
        },
      });
      t.mock.method(db, "select", selectAccess as unknown as typeof db.select);

      const caller = { active: true, role: membership.role };
      let storedSession: { id: string; expiresAt: Date } | undefined = {
        id: identity.session.id,
        expiresAt: new Date(Date.now() + 60_000),
      };
      const update = t.mock.fn(() => assert.fail("A denied restore must not write to memberships"));
      const insert = t.mock.fn(() => assert.fail("A denied intake configuration must not write settings"));
      t.mock.method(db, "update", update as unknown as typeof db.update);
      t.mock.method(db, "insert", insert as unknown as typeof db.insert);
      const lockedSelect = t.mock.fn((fields: Record<string, unknown>) => ({
        from(table: unknown) {
          const query = { where: (predicate: SQL) => ({
            for: async (strength: string) => {
              if (table === memberships) {
                assert.deepEqual(fields, { role: memberships.role });
                assert.equal(strength, "no key update");
                const expected = and(
                  eq(memberships.id, membership.id),
                  eq(memberships.workspaceId, membership.workspaceId),
                  eq(memberships.userId, identity.user.id),
                  eq(memberships.active, true),
                );
                assert.deepEqual(dialect.sqlToQuery(predicate), dialect.sqlToQuery(expected!));
                return caller.active ? [{ role: caller.role }] : [];
              }

              assert.equal(table, authSession);
              assert.deepEqual(fields, { expiresAt: authSession.expiresAt, createdAt: authSession.createdAt, subject: managedIdentities.subject });
              assert.equal(strength, "share");
              const expected = and(eq(authSession.id, identity.session.id), eq(authSession.userId, identity.user.id));
              assert.deepEqual(dialect.sqlToQuery(predicate), dialect.sqlToQuery(expected!));
              return storedSession?.id === identity.session.id
                ? [{ expiresAt: storedSession.expiresAt, createdAt, subject: "fixture-subject" }]
                : [];
            },
          }) };
          if (table === memberships) return query;
          return {
            innerJoin(joined: unknown, predicate: SQL) {
              assert.equal(joined, managedIdentities);
              const expected = and(eq(managedIdentities.userId, authSession.userId), eq(managedIdentities.tenantId, testEnv.NEANDER_AUTH_TENANT_ID));
              assert.deepEqual(dialect.sqlToQuery(predicate), dialect.sqlToQuery(expected!));
              return query;
            },
          };
        },
      }));
      t.mock.method(NodePgTransaction.prototype, "select", lockedSelect as unknown as Transaction["select"]);
      t.mock.method(NodePgTransaction.prototype, "update", update as unknown as Transaction["update"]);
      t.mock.method(NodePgTransaction.prototype, "insert", insert as unknown as Transaction["insert"]);

      const path = scenario.intake ? "/api/issue-intake" : `/api/settings/members/${targetId}`;
      const request = new Request(origin + path, {
        method: "PATCH",
        headers: { origin, "content-type": "application/json", cookie: sessionCookieName() + "=" + "x".repeat(43) },
        body: JSON.stringify(scenario.intake ? { projectId: targetId } : { active: true }),
      });
      const pending = scenario.intake
        ? updateIntakeDestination(request)
        : PATCH(request, { params: Promise.resolve({ memberId: targetId }) });
      try {
        assert.equal(await Promise.race([queued.promise, pending]), undefined);
        assert.equal(lockedSelect.mock.callCount(), 0);
        caller.active = scenario.active;
        caller.role = scenario.role;
        if (scenario.session === "removed") storedSession = undefined;
        else if (scenario.session === "replaced") storedSession.id = "replacement-session";
        else if (scenario.session === "expired") storedSession.expiresAt = new Date(0);
        else if (scenario.session === "revoked") tokensValidAfterTime = new Date(createdAt.getTime() + 1_000).toISOString();
      } finally {
        acquired.resolve();
      }

      if (expiresDuringProvider) {
        try {
          assert.equal(await Promise.race([providerStarted.promise, pending]), undefined);
          t.mock.timers.setTime(storedSession!.expiresAt.getTime());
        } finally {
          providerReleased.resolve();
        }
      }

      const response = await pending;
      assert.ok(response);
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: scenario.error });
      assert.equal(lockedSelect.mock.callCount(), scenario.active && scenario.role === "Admin" ? 2 : 1);
      assert.equal(getUser.mock.callCount(), scenario.session === "revoked" || expiresDuringProvider ? 2 : 1);
      assert.equal(update.mock.callCount(), 0);
      assert.equal(insert.mock.callCount(), 0);
    });
  }

  await t.test("a second managed sign-in is rejected before a cold workspace checkout is released", { timeout: 3000 }, async (t) => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const checkout = t.mock.method(Pool.prototype, "connect", async function(this: Pool) {
      assert.equal(this.options.max, 2);
      started.resolve();
      await release.promise;
      throw new Error("Fixture completed its delayed checkout");
    });
    const db = getDb();
    const counter = { values: () => counter, onConflictDoUpdate: () => counter, returning: async () => [{ attempts: 1 }] };
    t.mock.method(db, "insert", (() => counter) as unknown as typeof db.insert);
    const auth = tenantAuth();
    t.mock.method(auth, "verifyIdToken", (async (subject: string) => ({
      uid: subject,
      email: subject + "@example.test",
      email_verified: true,
      auth_time: Math.floor(Date.now()/1000),
      firebase: { tenant: testEnv.NEANDER_AUTH_TENANT_ID },
    })) as typeof auth.verifyIdToken);
    const write = t.mock.method(NodePgTransaction.prototype, "insert", () => assert.fail("Busy sign-ins must not write account data"));
    const claim = (subject: string) => signIn(new Request(origin + "/api/auth/managed", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ idToken: subject, name: "Fixture user", workspaceName: "Fixture workspace", issueKeyPrefix: "FI" }),
    }));
    const first = claim("first");
    try {
      await started.promise;
      const second = await claim("second");
      assert.equal(second.status, 503);
      assert.equal(second.headers.get("set-cookie"), null);
      assert.equal(checkout.mock.callCount(), 1);
      assert.equal(write.mock.callCount(), 0);
    } finally {
      release.resolve();
      assert.equal((await first).status, 503);
    }
  });
});
