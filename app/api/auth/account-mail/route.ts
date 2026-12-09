import { z } from "zod";
import { authConfiguration, tenantAuth } from "../../../../server/auth";
import { requestAccountMail } from "../../../../server/account-mail";
import { AccountMailError } from "../../../../server/account-mail-error";
import { clientIp, consumeRateLimit, jsonError, parseJson, runRoute, validateMutation } from "../../../../server/http";

const input = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("verify"), requestId: z.uuid(), idToken: z.string().min(1).max(20000) }).strict(),
  z.object({ purpose: z.literal("reset"), requestId: z.uuid(), email: z.email().max(320) }).strict(),
]);

export async function POST(request: Request) {
  return runRoute("account-mail", async () => {
    const invalid = await validateMutation(request); if (invalid) return invalid;
    const parsed = await parseJson(request, input); if ("response" in parsed) return parsed.response;
    try { authConfiguration(); } catch { return jsonError("Neander account email is not configured yet. Try again shortly.", 503); }
    if (!await consumeRateLimit("account-mail-ip:" + clientIp(request), 60, 60_000)) return jsonError("Too many email requests. Try again in one minute.", 429);
    const data = parsed.data;
    let recipient: string;
    if (data.purpose === "verify") {
      try {
        const identity = await tenantAuth().verifyIdToken(data.idToken, true);
        if (identity.firebase?.tenant !== authConfiguration().tenantId || !identity.email) return jsonError("Sign in again to request verification.", 401);
        const current = await tenantAuth().getUser(identity.uid);
        if (current.disabled || current.email?.toLowerCase() !== identity.email.toLowerCase()) return jsonError("Sign in again to request verification.", 401);
        recipient = identity.email.toLowerCase();
      } catch { return jsonError("Sign in again to request verification.", 401); }
    } else recipient = data.email.toLowerCase();
    if (!await consumeRateLimit("account-mail-recipient:" + data.purpose + ":" + recipient, 5, 300_000)) return jsonError("Too many email requests for this address. Check your inbox, or try again in five minutes.", 429);
    try {
      const outcome = await requestAccountMail(data.requestId, data.purpose, recipient);
      if (outcome === "accepted") return Response.json({ status: "accepted" }, { headers: { "Cache-Control": "no-store" } });
      const message = outcome === "pending" ? "This email request is still being prepared. Check your inbox before retrying."
        : outcome === "retry" ? "Email is temporarily throttled. Wait a moment before retrying this request."
        : outcome === "uncertain" ? "Email delivery could not be confirmed. Check your inbox before explicitly requesting a new link."
        : "The email could not be sent. Request a new link, or try again later.";
      return Response.json({ error: message, retrySameRequest: outcome === "retry" || outcome === "pending" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof AccountMailError) return jsonError(error.message, error.status);
      throw error;
    }
  });
}
