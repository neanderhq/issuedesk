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
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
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
  process.env.NEANDER_AUTH_CREDENTIAL_MODE = "unknown";
  await assert.rejects(accountActionCode("verify", email), /could not be prepared/);
  assert.equal(calls.length, 2);
});
