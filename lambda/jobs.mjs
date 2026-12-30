// Called by the schedule. It only knocks on the app, which does the work.
export async function handler(event) {
  const origin = new URL(process.env.ISSUEDESK_ORIGIN);
  if (origin.protocol !== "https:" || !/^[a-f0-9]{64}$/.test(event?.credential ?? "")) throw new Error("The background work is not set up correctly");
  const response = await fetch(new URL("/api/jobs", origin), {
    method: "POST",
    headers: { authorization: `Bearer ${event.credential}` },
    redirect: "error",
    signal: AbortSignal.timeout(24_000),
  });
  if (!response.ok) throw new Error(`The background work answered ${response.status}`);
  return response.json();
}
