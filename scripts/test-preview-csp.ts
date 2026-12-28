import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

// Exercise the actual response in every launch mode. A dev preview must hydrate,
// while built company launches must keep the stricter production script policy.
const original = process.env.NODE_ENV;
try {
  for (const mode of ["development", "production", "test", undefined]) {
    if (mode === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: mode });
    const policy = proxy(new NextRequest("http://127.0.0.1/inbox")).headers.get("Content-Security-Policy");
    assert.ok(policy);
    const scripts = policy.split(";").find(part => part.trim().startsWith("script-src "));
    assert.ok(scripts);
    assert.equal(scripts.includes("'unsafe-eval'"), mode === "development");
    assert.ok(policy.includes("object-src 'none'"));
    assert.ok(policy.includes("base-uri 'self'"));
    assert.ok(policy.includes("form-action 'self'"));
    assert.ok(policy.includes("frame-ancestors 'none'"));
    const connections = policy.split(";").find(part => part.trim().startsWith("connect-src "))?.trim().split(/\s+/).slice(1);
    assert.ok(connections);
    const connectionSources = new Set(connections);
    assert.ok(connectionSources.has("https://identitytoolkit.googleapis.com"));
    assert.ok(connectionSources.has("https://securetoken.googleapis.com"));
  }
} finally {
  if (original === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
  else Object.assign(process.env, { NODE_ENV: original });
}
console.log("Preview CSP passed: development debug scripts permitted; production/test/unset eval blocked, native connections and containment retained.");
