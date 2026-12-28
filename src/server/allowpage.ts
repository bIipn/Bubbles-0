import { FACE, PAGE_STYLE, hash } from "./pairpage.ts";

// The one page the bridge's web door shows a person: an app wants to ask their
// models, and the yes is given in Bubbles on the computer, not here. The page
// only shows the code to look for, and waits. It stands on its own, so nothing
// of the app itself is handed out.

const STYLE = `${PAGE_STYLE}
.code{color:var(--ink);font:600 34px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;padding:14px 16px;background:var(--paper);border:1px solid var(--line);border-radius:10px;text-align:center}
.where{font-size:15px}
#says{color:var(--ink);min-height:1.5em}`;

const SCRIPT = `
const main=document.querySelector("main"),says=document.querySelector("#says");
async function look(){
const r=await fetch("/authorize/wait?id="+encodeURIComponent(main.dataset.id)+"&k="+encodeURIComponent(main.dataset.k),{cache:"no-store"}).then(r=>r.json()).catch(()=>undefined);
if(r&&r.to){says.textContent=r.state==="allowed"?"Allowed. Taking you back.":"Not allowed. Taking you back.";location.replace(r.to);return}
if(r&&r.state==="gone"){says.textContent="This took too long. Go back to the app and start again.";return}
setTimeout(look,1500)}
if(main.dataset.id)look();`;

const plain = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, inside: string, data = ""): string =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${plain(title)}</title><style>${STYLE}</style><main${data}>${FACE}${inside}</main><script>${SCRIPT}</script></html>`;

export const PAGE_POLICY = `default-src 'none'; style-src ${hash(STYLE)}; script-src ${hash(SCRIPT)}; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`;

/** An app is waiting for a yes. */
export function allowPage(o: { label: string; host: string; known: boolean; code: string; id: string; key: string }): string {
  const who = o.known ? plain(o.label) : `An app at ${plain(o.label)}`;
  return page(
    "Allow in Bubbles",
    `<h1>${who} wants to ask your models</h1><p>Open Bubbles on your computer. Under Bridge, press Allow next to this code:</p><p class="code">${plain(o.code)}</p><p class="where">A yes sends you back to ${plain(o.host)}. Nothing happens until you press it.</p><p id="says" role="status">Waiting for your yes in Bubbles.</p>`,
    ` data-id="${plain(o.id)}" data-k="${plain(o.key)}"`,
  );
}

/** Something about the sign-in isn't right, or the bridge can't take it now. */
export const sorryPage = (title: string, words: string): string => page(title, `<h1>${plain(title)}</h1><p>${plain(words)}</p>`);
