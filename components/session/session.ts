// "ended": sign in again on top of the page. "closed": the page belongs to somebody else now.
export type SessionState = "active" | "ended" | "closed";
type OpenPage = { userId: string; change: (state: SessionState) => void };

let openPage: OpenPage | null = null;
let leaving = false;
let waiting: Array<() => void> = [];
let channel: BroadcastChannel | null = null;

/** The workspace page tells whom it was opened for, so its requests never run as another person. */
export function openSession(page: OpenPage) {
  openPage = page;
  leaving = false;
  waiting = [];
  channel = new BroadcastChannel("issuedesk-session");
  channel.onmessage = () => page.change("closed");
  return () => {
    channel?.close();
    if (openPage === page) openPage = null;
  };
}

export function resumeSession() {
  openPage?.change("active");
  for (const resume of waiting.splice(0)) resume();
}

/** Signing out on purpose leaves the page, here and in this browser's other tabs. */
export async function leaveSession<T>(end: () => Promise<T>, ended: (result: T) => boolean = () => true) {
  leaving = true;
  let left = false;
  try {
    const result = await end();
    left = ended(result);
    if (left) channel?.postMessage("left");
    return result;
  } finally { leaving = left; }
}

/** Saved here just now: what an issue can be given (people, projects, milestones, labels, cycles). Every form should know it at once. */
export const choicesChanged = "choices-changed";
const choices = /^\/api\/(projects|milestones|cycles|labels|settings\/members)\b/;

/** Loading waits until the same person signs in again. A change is never sent again by itself. */
export async function sessionFetch(url: string, init?: RequestInit): Promise<Response> {
  const page = openPage;
  const headers = new Headers(init?.headers);
  if (page) headers.set("X-Opened-For", page.userId);
  const response = await fetch(url, { ...init, headers });
  if (response.ok && init?.method && init.method !== "GET" && choices.test(url)) window.dispatchEvent(new Event(choicesChanged));
  if (response.status !== 401 || !page || leaving) return response;
  if (response.headers.get("X-Signed-In-As") === "another-person") {
    page.change("closed");
    return new Promise(() => {});
  }
  page.change("ended");
  if (init?.method && init.method !== "GET") return new Response(JSON.stringify({ error: "You were signed out, so this wasn’t saved. Try again." }), { status: 401 });
  await new Promise<void>((resume) => waiting.push(resume));
  return sessionFetch(url, init);
}
