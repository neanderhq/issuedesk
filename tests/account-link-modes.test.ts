import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { accountActionCode } from "../server/account-links";

test("shared account links use only the configured runtime and fail closed", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "issuedesk-account-link-"));
  const origin = "https://published-runtime.example.test";
  const keyFile = join(directory, "starting-key");
  const originalEnvironment = process.env;
  const key = "a".repeat(43);
  const calls: Request[] = [];
  let response = { status: "issued", code: "fictional-code" };
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    calls.push(new Request(url, init));
    return Response.json(response);
  });
  t.after(async () => {
    process.env = originalEnvironment;
    await rm(directory, { recursive: true, force: true });
  });
  process.env = {
    ...originalEnvironment,
    NEANDER_AUTH_CREDENTIAL_MODE: "app-pass",
    NEANDER_AUTH_ACCOUNT_LINK_URL: `${origin}/cloud/auth/account-link`,
    NEANDER_PUBLISHED_RUNTIME_URL: origin,
    NEANDER_STARTING_KEY_FILE: keyFile,
  };
  await writeFile(keyFile, `${key}\n`, { mode: 0o600 });

  const email = "fictional@example.test";
  assert.equal(await accountActionCode("verify", email), "fictional-code");
  assert.equal(calls[0].url, `${origin}/cloud/auth/account-link`);
  assert.equal(calls[0].redirect, "error");
  assert.equal(calls[0].headers.get("authorization"), `Bearer ${key}`);
  assert.deepEqual(await calls[0].json(), { purpose: "verify", email });

  response = { status: "no_action", code: "" };
  assert.equal(await accountActionCode("reset", email), null);
  assert.deepEqual(await calls[1].json(), { purpose: "reset", email });

  process.env.NEANDER_AUTH_ACCOUNT_LINK_URL = "https://another-runtime.example.test/cloud/auth/account-link";
  await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  process.env.NEANDER_AUTH_ACCOUNT_LINK_URL = `${origin}/cloud/auth/account-link`;
  await rm(keyFile);
  await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  await writeFile(keyFile, key, { mode: 0o600 });
  for (const mode of ["unknown", "google-id-token", undefined]) {
    if (mode === undefined) delete process.env.NEANDER_AUTH_CREDENTIAL_MODE;
    else process.env.NEANDER_AUTH_CREDENTIAL_MODE = mode;
    await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  }
  assert.equal(calls.length, 2);
});

test("shared Preview loads its mounted helper only when the published endpoint is absent", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "issuedesk-preview-account-link-"));
  const helper = join(directory, "account-link.cjs");
  const originalEnvironment = process.env;
  t.after(async () => {
    process.env = originalEnvironment;
    await rm(directory, { recursive: true, force: true });
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ status: "no_action" }));
  await writeFile(helper, `exports.requestPreviewAccountLink = async (purpose, email) => {
    if (email !== "fictional@example.test") throw new Error("Unexpected email");
    return purpose === "verify" ? "fictional-preview-code" : null;
  };`);
  process.env = { NODE_ENV: "test", NEANDER_PREVIEW_ACCOUNT_LINK_HELPER: helper };

  const email = "fictional@example.test";
  assert.equal(await accountActionCode("verify", email), "fictional-preview-code");
  assert.equal(await accountActionCode("reset", email), null);
  process.env.NEANDER_AUTH_ACCOUNT_LINK_URL = "https://published-runtime.example.test/cloud/auth/account-link";
  await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  delete process.env.NEANDER_AUTH_ACCOUNT_LINK_URL;
  process.env.NEANDER_AUTH_CREDENTIAL_MODE = "app-pass";
  await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  delete process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER = join(directory, "missing.cjs");
  await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("the isolated Auth emulator can call its loopback fixture without a credential", async (t) => {
  const originalEnvironment = process.env;
  t.after(() => { process.env = originalEnvironment; });
  const fetch = t.mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    assert.equal(new Headers(init.headers).has("authorization"), false);
    return Response.json({ status: "issued", code: "fictional-emulator-code" });
  });
  const disposable = "postgresql://127.0.0.1/issuedesk_test";
  process.env = {
    NODE_ENV: "test",
    NEANDER_AUTH_ACCOUNT_LINK_URL: "http://127.0.0.1:9000/cloud/auth/account-link",
    NEANDER_AUTH_PROJECT_ID: "demo-issuedesk-account-link-test",
    NEANDER_AUTH_TENANT_ID: "fictional-tenant",
    NEANDER_AUTH_API_KEY: "fictional-api-key",
    NEANDER_AUTH_DOMAIN: "example.test",
    ISSUEDESK_APP_URL: "http://127.0.0.1:8080",
    ISSUEDESK_TEST_AUTH_EMULATOR_URL: "http://127.0.0.1:9099",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    NEANDER_TEMPLATE_TEST_DATABASE_URL: disposable,
    DATABASE_URL: disposable,
  };

  const email = "fictional@example.test";
  assert.equal(await accountActionCode("reset", email), "fictional-emulator-code");
  process.env.NEANDER_AUTH_CREDENTIAL_MODE = "app-pass";
  await assert.rejects(accountActionCode("reset", email), /could not be prepared/);
  delete process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  delete process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL;
  await assert.rejects(accountActionCode("reset", email), /could not be prepared/);
  assert.equal(fetch.mock.callCount(), 1);
});
