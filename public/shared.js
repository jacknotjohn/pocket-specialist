// Helpers shared by the three windows.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Render Markdown to HTML and strip anything executable. */
export function md(text) {
  const tpl = document.createElement("template");
  tpl.innerHTML = window.marked.parse(String(text ?? ""), { gfm: true, breaks: false });
  for (const el of tpl.content.querySelectorAll("script,style,iframe,object,embed,link,meta,form")) el.remove();
  for (const el of tpl.content.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name) || (/^(href|src)$/i.test(attr.name) && /^\s*javascript:/i.test(attr.value))) el.removeAttribute(attr.name);
    }
    if (el.tagName === "A") { el.target = "_blank"; el.rel = "noopener noreferrer"; }
  }
  return tpl.innerHTML;
}

/** Subscribe to the server's live events. handlers: { ehr, agent, protocols } */
export function live(handlers) {
  // ?static=1 skips the live connection, for printing or taking a snapshot of a page.
  if (new URLSearchParams(location.search).has("static")) return null;
  const es = new EventSource("/api/events");
  for (const [channel, fn] of Object.entries(handlers)) {
    es.addEventListener(channel, (e) => fn(JSON.parse(e.data)));
  }
  return es;
}

export const fmtDate = (iso) => iso ? new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "";
export const fmtTime = (iso) => iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
export const fmtDateTime = (iso) => `${fmtDate(iso)}, ${fmtTime(iso)}`;

let toastTimer;
export function toast(message) {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

export function openWindow(path, name, width = 760) {
  const left = window.screenX + window.outerWidth;
  window.open(path, name, `width=${width},height=${window.outerHeight},left=${left},top=${window.screenY}`);
}
