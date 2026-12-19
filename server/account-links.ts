import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { AccountMailError } from "./account-mail-error";
import { authConfiguration } from "./auth-configuration";

const accountLinkPath = "/cloud/auth/account-link";
const invalid = () => new AccountMailError("The account email could not be prepared. Check your inbox before requesting another link.");

function endpoint(configured: string) {
  const url = new URL(configured);
  const fixture = url.protocol === "http:" && !!authConfiguration().emulatorUrl
    && ["127.0.0.1", "host.docker.internal"].includes(url.hostname);
  if ((!fixture && url.protocol !== "https:") || url.pathname !== accountLinkPath ||
      url.search || url.hash || url.username || url.password) throw invalid();
  return { url, fixture };
}

export async function accountActionCode(purpose: "verify" | "reset", email: string) {
  try {
    const mode = process.env.NEANDER_AUTH_CREDENTIAL_MODE;
    if (mode !== undefined && mode !== "app-pass") throw invalid();
    const configured = process.env.NEANDER_AUTH_ACCOUNT_LINK_URL;
    const previewHelper = process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
    if (!configured && previewHelper && mode === undefined) {
      const { requestPreviewAccountLink } = createRequire(previewHelper)(previewHelper) as {
        requestPreviewAccountLink(purpose: "verify" | "reset", email: string): Promise<string | null>;
      };
      return await requestPreviewAccountLink(purpose, email);
    }
    if (!configured) throw invalid();
    const { url, fixture } = endpoint(configured);
    const headers = new Headers({ "Content-Type": "application/json" });
    if (mode === "app-pass") {
      const keyFile = process.env.NEANDER_STARTING_KEY_FILE;
      if (fixture || url.origin !== process.env.NEANDER_PUBLISHED_RUNTIME_URL || !keyFile) throw invalid();
      const key = (await readFile(keyFile, "utf8")).trim();
      if (!/^[A-Za-z0-9_-]{43}$/.test(key)) throw invalid();
      headers.set("Authorization", `Bearer ${key}`);
    } else if (!fixture) {
      throw invalid();
    }
    const response = await fetch(url, {
      method: "POST", headers, body: JSON.stringify({purpose, email}),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw invalid();
    const value: {status?: string; code?: unknown} = await response.json();
    if (value.status === "no_action") return null;
    if (value.status === "issued" && typeof value.code === "string" && /^[!-~]{1,2048}$/.test(value.code)) {
      return value.code;
    }
  } catch {
    // Identity and provider error messages can contain credentials, recipient or code.
  }
  throw invalid();
}
