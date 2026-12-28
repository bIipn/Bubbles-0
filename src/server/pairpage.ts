import { createHash } from "node:crypto";

// The one page a device gets to see before it's paired: a place for the code. It
// stands on its own, so nothing of the app itself is handed out yet.

/** The look every page that stands on its own shares. */
export const PAGE_STYLE = `
:root{color-scheme:light dark;--panel:light-dark(#d3ddd6,#17221d);--paper:light-dark(#f4f7f4,#1e2b25);--line:light-dark(#bccac1,#3a4d43);--ink:light-dark(#14211b,#e5ede8);--soft:light-dark(#4c5e55,#a2b4aa);--alarm:light-dark(#9c2b1b,#ff9e8c)}
*{box-sizing:border-box;margin:0}
body{min-height:100dvh;display:grid;place-items:center;padding:24px;background:var(--panel);color:var(--ink);font:17px/1.5 system-ui,sans-serif}
main{width:min(360px,100%);display:grid;gap:16px}
svg{width:112px;height:72px}
h1{font-size:25px;line-height:1.2;font-weight:600}
p{color:var(--soft)}
form{display:grid;gap:10px}
input,button{font:inherit;border-radius:9px;padding:13px 14px;border:1px solid var(--line);width:100%}
input{background:var(--paper);color:var(--ink);font-size:22px;letter-spacing:.14em;text-transform:uppercase}
button{background:var(--ink);border-color:var(--ink);color:var(--paper);font-weight:600}
button:disabled{opacity:.5}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
#problem{color:var(--alarm)}
.lid{animation:wink 4.6s infinite}
@keyframes wink{0%,86%,100%{transform:translateY(-27px)}89%,96%{transform:none}}
@media(prefers-reduced-motion:reduce){.lid{animation:none;transform:translateY(-27px)}}`;

const SCRIPT = `
const form=document.querySelector("form"),field=document.querySelector("input"),button=document.querySelector("button"),problem=document.querySelector("#problem");
async function pair(code){button.disabled=true;problem.textContent="";
const r=await fetch("/pair",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code})}).catch(()=>undefined);
if(r&&r.ok)return location.replace("/");
button.disabled=false;problem.textContent=r?(await r.json().catch(()=>({}))).error||"That didn't work.":"The computer isn't answering."}
form.addEventListener("submit",e=>{e.preventDefault();pair(field.value)});
const scanned=location.hash.match(/^#pair=([\\w-]+)$/);
if(scanned){history.replaceState(null,"","/");pair(scanned[1])}`;

const eye = (id: string, x: number, y: number, k: number, iris: string, lid: string, closes: boolean) =>
  `<g transform="translate(${x} ${y}) scale(${k})"><clipPath id="${id}"><circle r="11.3"/></clipPath><circle r="11.3" fill="#fff"/><g clip-path="url(#${id})"><circle cx=".7" r="7.1" fill="${iris}"/><circle cx=".7" r="4.7" fill="#101a15"/><circle cx="2.7" cy="-2.3" r="1.8" fill="#fff"/>${closes ? `<g class="lid"><rect x="-18" y="-30" width="36" height="45" fill="${lid}"/><path d="M-6.4 1.6Q0-7 6.4 1.6" fill="none" stroke="#14211b" stroke-width="2.5" stroke-linecap="round"/></g>` : ""}</g><circle r="11.3" fill="none" stroke="#14211b" stroke-width="${1.9 / k}"/></g>`;

/** The two eyes, one of them winking. */
export const FACE = `<svg viewBox="0 0 50 32" aria-hidden="true">${eye("a", 13.6, 18, 1.08, "#b84a1f", "", false)}${eye("b", 35.4, 15.6, 0.86, "#1d5bbe", "#cdbbf3", true)}</svg>`;

const HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pair with Bubbles</title><style>${PAGE_STYLE}</style><main>${FACE}<h1>Pair this with Bubbles</h1><p>On your computer, open Devices in Bubbles and press Pair a phone. Then write the code here.</p><form><input aria-label="Code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" required><button>Pair</button></form><p id="problem" role="alert"></p></main><script>${SCRIPT}</script></html>`;

export const hash = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export const pairPage = (): { html: string; policy: string } => ({
  html: HTML,
  policy: `default-src 'none'; style-src ${hash(PAGE_STYLE)}; script-src ${hash(SCRIPT)}; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
});
