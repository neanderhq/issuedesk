import { pictureId, safeLink } from "@/lib/markdown";

// Text from other programs brings the look of that program with it. What stays is its meaning.

const dropped = "script,style,svg,math,iframe,object,embed,video,audio,canvas,template,noscript,link,meta,title,head,select,textarea,button,base,input:not([type=checkbox])";

function rename(element: Element, tag: string) {
  const next = element.ownerDocument.createElement(tag);
  while (element.firstChild) next.append(element.firstChild);
  element.replaceWith(next);
  return next;
}
const unwrap = (element: Element) => element.replaceWith(...element.childNodes);

/** A picture that came inside the copied text itself, not as an address. */
function fileFrom(address: string) {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/=\s]+)$/i.exec(address);
  if (!match) return null;
  try {
    return new File([Uint8Array.from(atob(match[2]), (letter) => letter.charCodeAt(0))], "", { type: match[1].toLowerCase() });
  } catch { return null; }
}

/** Word writes a list as single lines that only look like one. */
function wordLists(body: Element) {
  const lines = [...body.querySelectorAll<HTMLElement>("p[style*='mso-list'], p[class*=MsoListParagraph]")];
  const open: Array<{ list: Element; level: number }> = [];
  let last: Element | null = null;
  for (const line of lines) {
    const style = line.getAttribute("style") ?? "";
    const level = Number(/level(\d)/.exec(style)?.[1] ?? 1);
    const mark = line.querySelector("[style*='mso-list:Ignore'], [style*='mso-list: Ignore']");
    const ordered = /^\s*(?:\d+|[a-z]{1,3})[.)]/i.test(mark?.textContent ?? "");
    mark?.remove();
    let before = line.previousSibling;
    while (before && !before.textContent?.trim()) before = before.previousSibling;
    if (!last || before !== open[0]?.list) open.length = 0;
    while (open.length > 1 && open.at(-1)!.level > level) open.pop();
    const item = line.ownerDocument.createElement("li");
    const text = line.ownerDocument.createElement("p");
    text.append(...line.childNodes);
    item.append(text);
    const top = open.at(-1);
    if (top && top.level >= level) { top.list.append(item); line.remove(); }
    else {
      const list = line.ownerDocument.createElement(ordered ? "ol" : "ul");
      list.append(item);
      if (top?.list.lastElementChild) { top.list.lastElementChild.append(list); line.remove(); } else line.replaceWith(list);
      open.push({ list, level });
    }
    last = item;
  }
}

/** Makes copied HTML safe and plain. `add` takes a picture in it and answers its new address, or nothing. */
export function cleanPasted(html: string, parse: (html: string) => Document, add: (file: File) => string | null, origin = "") {
  // Comments first: some programs hide whole instructions in them.
  const body = parse(html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, "").replace(/<o:p>[\s\S]*?<\/o:p>/gi, "")).body;
  body.querySelectorAll(dropped).forEach((element) => element.remove());
  body.querySelectorAll("form, label").forEach(unwrap);
  wordLists(body);
  // Google Docs wraps everything in a bold that is not bold.
  body.querySelectorAll<HTMLElement>("b, strong").forEach((element) => { if (/font-weight:\s*(?:normal|[1-4]00)/i.test(element.getAttribute("style") ?? "")) unwrap(element); });
  body.querySelectorAll("img").forEach((image) => {
    // A browser writes the whole address of what it copies from this very page.
    const full = image.getAttribute("src") ?? "";
    const address = origin && full.startsWith(`${origin}/`) ? full.slice(origin.length) : full;
    const file = pictureId(address) ? null : fileFrom(address);
    const added = pictureId(address) ? address : file && add(file);
    if (added) {
      const next = body.ownerDocument.createElement("img");
      next.setAttribute("src", added);
      next.setAttribute("alt", image.getAttribute("alt") ?? "");
      image.replaceWith(next);
      return;
    }
    // Showing it would tell the other website who reads this text.
    const href = safeLink(address);
    if (!href || image.closest("a")) { image.replaceWith(image.getAttribute("alt") ?? ""); return; }
    const link = body.ownerDocument.createElement("a");
    link.setAttribute("href", href);
    link.textContent = image.getAttribute("alt")?.trim() || href;
    image.replaceWith(link);
  });
  // A box can stand in a label or beside its item, as on websites with checklists.
  body.querySelectorAll("li").forEach((item) => {
    const box = item.querySelector<HTMLInputElement>("input[type=checkbox]");
    if (box && box.closest("li") === item) item.setAttribute("data-checked", String(box.hasAttribute("checked")));
  });
  body.querySelectorAll("input").forEach((box) => box.remove());
  // A cell that stood over several columns would leave holes in the table.
  body.querySelectorAll("td, th").forEach((cell) => {
    cell.removeAttribute("colspan"); cell.removeAttribute("rowspan"); cell.removeAttribute("data-colwidth");
    cell.querySelectorAll("h1,h2,h3,h4,h5,h6,li,blockquote,pre,div").forEach((element) => rename(element, "p"));
    cell.querySelectorAll("ul,ol,table,tbody,tr,td,th").forEach(unwrap);
  });
  body.querySelectorAll("table").forEach((table) => {
    const rows = [...table.querySelectorAll("tr")];
    const width = Math.max(0, ...rows.map((row) => row.children.length));
    rows.forEach((row, line) => {
      while (row.children.length < width) row.append(body.ownerDocument.createElement("td"));
      // The first line of a table here is always its head.
      [...row.children].forEach((cell) => { if (cell.tagName !== (line ? "TD" : "TH")) { const side = (cell as HTMLElement).style?.textAlign; const next = rename(cell, line ? "td" : "th"); if (side) next.setAttribute("align", side); } });
    });
  });
  // Colors, fonts, names and everything that could act go with their attributes.
  const kept = new Set(["href", "src", "alt", "data-checked", "align", "start", "data-pm-slice", "data-typed"]);
  body.querySelectorAll("*").forEach((element) => {
    for (const { name, value } of [...element.attributes]) {
      if (kept.has(name)) continue;
      if (name === "style") {
        const look = [/font-weight:\s*(?:bold|[6-9]00)/i, /font-style:\s*italic/i, /text-decoration[^;]*:\s*[^;]*line-through/i].flatMap((rule) => rule.exec(value)?.[0] ?? []);
        const heading = /^H[1-6]$/.test(element.tagName);
        if (look.length && !heading) { element.setAttribute("style", look.join(";")); continue; }
      }
      if (name === "class" && element.tagName === "CODE" && /^language-[\w+#.-]+$/.test(value)) continue;
      element.removeAttribute(name);
    }
    const href = element.getAttribute("href");
    if (href !== null && !safeLink(href)) element.removeAttribute("href");
  });
  return body.innerHTML;
}

/** Code editors describe each word with colors. Their plain text says more. */
export const isFromCodeEditor = (data: DataTransfer | null) => Boolean(data?.types.includes("vscode-editor-data"));
