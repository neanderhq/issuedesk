export function appOrigin() {
  const value = process.env.ISSUEDESK_APP_URL;
  if (!value) throw new Error("ISSUEDESK_APP_URL is required");
  return new URL(value).origin;
}

export function authConfiguration() {
  const projectId = process.env.NEANDER_AUTH_PROJECT_ID;
  const tenantId = process.env.NEANDER_AUTH_TENANT_ID;
  const apiKey = process.env.NEANDER_AUTH_API_KEY;
  const authDomain = process.env.NEANDER_AUTH_DOMAIN;
  if (!projectId || !tenantId || !apiKey || !authDomain) throw new Error("Neander managed authentication is not configured");
  let emulatorUrl: string | undefined;
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.ISSUEDESK_TEST_AUTH_EMULATOR_URL) {
    const origin = new URL(appOrigin());
    const emulator = new URL(process.env.ISSUEDESK_TEST_AUTH_EMULATOR_URL || "");
    const host = process.env.FIREBASE_AUTH_EMULATOR_HOST || "";
    const disposable = process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL;
    if (origin.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(origin.hostname)
      || emulator.protocol !== "http:" || emulator.hostname !== "127.0.0.1"
      || !["127.0.0.1:" + emulator.port, "host.docker.internal:" + emulator.port].includes(host)
      || !disposable || disposable !== process.env.DATABASE_URL || !projectId.startsWith("demo-issuedesk-")) {
      throw new Error("Authentication emulator requires an isolated loopback test app and disposable database");
    }
    emulatorUrl = emulator.origin;
  }
  return { projectId, tenantId, apiKey, authDomain, ...(emulatorUrl ? { emulatorUrl } : {}) };
}

