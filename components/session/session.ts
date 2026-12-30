// "ended": sign in again on top of the page. "closed": the page belongs to somebody else now.
export type SessionState = "active" | "ended" | "closed";
type OpenPage = { userId: string; change: (state: SessionState) => void };

let openPage: OpenPage | null = null;
let leaving = false;
let ended = false;
let waiting: Array<() => void> = [];
let channel: BroadcastChannel | null = null;

/** The workspace page tells whom it was opened for, so its requests never run as another person. */
export function openSession(page: OpenPage) {
  openPage = page;
  leaving = false;
  ended = false;
  waiting = [];
  channel = new BroadcastChannel("issuedesk-session");
  channel.onmessage = () => page.change("closed");
  return () => {
    channel?.close();
    if (openPage === page) openPage = null;
  };
}

/** From the first answer that says so, a moment before the sign-in dialog is there to take keys and clicks. */
export const sessionEnded = () => ended;

export function resumeSession() {
  ended = false;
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
export async function sessionFetch(url: string, init?: RequestInit, send: (url: string, init: RequestInit) => Promise<Response> = fetch): Promise<Response> {
  const page = openPage;
  const headers = new Headers(init?.headers);
  if (page) headers.set("X-Opened-For", page.userId);
  const response = await send(url, { ...init, headers });
  if (response.ok && init?.method && init.method !== "GET" && choices.test(url)) window.dispatchEvent(new Event(choicesChanged));
  if (response.status !== 401 || !page || leaving) return response;
  if (response.headers.get("X-Signed-In-As") === "another-person") {
    page.change("closed");
    return new Promise(() => {});
  }
  ended = true;
  page.change("ended");
  if (init?.method && init.method !== "GET") return new Response(JSON.stringify({ error: "You were signed out, so this wasn’t saved. Try again." }), { status: 401 });
  await new Promise<void>((resume) => waiting.push(resume));
  return sessionFetch(url, init);
}

/** Sends files and says how far it is, from 0 to 1. A plain request cannot say that. */
export function sessionUpload(url: string, body: FormData, onProgress: (part: number) => void) {
  return sessionFetch(url, { method: "POST", body }, (address, init) => new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", address);
    new Headers(init.headers).forEach((value, name) => request.setRequestHeader(name, value));
    request.upload.onprogress = ({ loaded, total }) => { if (total) onProgress(loaded / total); };
    request.onerror = () => reject(new TypeError("The connection was interrupted."));
    request.onload = () => {
      const headers = new Headers();
      const person = request.getResponseHeader("X-Signed-In-As");
      if (person) headers.set("X-Signed-In-As", person);
      resolve(new Response(request.responseText, { status: request.status, headers }));
    };
    request.send(body);
  }));
}
