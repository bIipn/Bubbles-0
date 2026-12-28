// The rules for connecting any AI app to the bridge that need no running app:
// the line or list each app on a computer takes, what a tunnel program's address
// looks like, where an app may be sent back to, and what it is called.
// Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { LOCAL_WAYS, LIST_GOES, WEB_APPS, lineFor, quoted } = await import("../src/shared/bridge.ts");
const { TUNNELS, TUNNEL_IDS, askerOf, goodRedirect, ownAddress, tunnelAddress, tunnelArgs } = await import("../src/shared/webdoor.ts");

const run = { command: "/usr/local/bin/node", args: ["/Users/sam/Bubbles/.app/bridge/main.mjs"] };

test("every app on a computer has its own way in, and none of them is the bridge's favourite", () => {
  const names: string[] = LOCAL_WAYS.map((w) => w.name);
  for (const wanted of ["Claude", "Claude Code", "ChatGPT's Codex", "Gemini CLI", "Grok Build", "Copilot CLI", "VS Code", "Cursor", "Another app"]) assert.ok(names.includes(wanted), wanted);
  assert.equal(new Set(LOCAL_WAYS.map((w) => w.id)).size, LOCAL_WAYS.length);
  // Every list says where it goes.
  for (const w of LOCAL_WAYS.filter((x) => x.kind === "list")) assert.ok(LIST_GOES[w.id]!.length > 20, w.id);
});

test("each command-line tool gets the line its own help asks for", () => {
  assert.equal(lineFor("claude-code", run, false), "claude mcp add bubbles --scope user -- /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
  assert.equal(lineFor("codex", run, false), "codex mcp add bubbles -- /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
  assert.equal(lineFor("grok-build", run, false), "grok mcp add bubbles -- /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
  assert.equal(lineFor("copilot-cli", run, false), "copilot mcp add bubbles -- /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
  // Gemini's has no "--": what it is told comes before the name, and the program after it.
  assert.equal(lineFor("gemini-cli", run, false), "gemini mcp add -s user bubbles /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
});

test("a folder with a space in its name, and what the program has to be told, survive the line", () => {
  const spaced = { command: "C:\\Program Files\\Bubbles\\Bubbles.exe", args: ["C:\\Users\\Sam Lee\\Bubbles\\.app\\bridge\\main.mjs"], env: { ELECTRON_RUN_AS_NODE: "1", BUBBLES_HOME: "C:\\Users\\Sam Lee\\Bubbles" } };
  assert.equal(
    lineFor("claude-code", spaced, true),
    'claude mcp add bubbles --scope user -e ELECTRON_RUN_AS_NODE=1 -e "BUBBLES_HOME=C:\\Users\\Sam Lee\\Bubbles" -- "C:\\Program Files\\Bubbles\\Bubbles.exe" "C:\\Users\\Sam Lee\\Bubbles\\.app\\bridge\\main.mjs"',
  );
  assert.equal(lineFor("codex", { ...run, env: { BUBBLES_HOME: "/Users/sam/My Bubbles" } }, false), "codex mcp add bubbles --env 'BUBBLES_HOME=/Users/sam/My Bubbles' -- /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
  assert.equal(lineFor("gemini-cli", { ...run, env: { A: "1" } }, false), "gemini mcp add -s user -e A=1 bubbles /usr/local/bin/node /Users/sam/Bubbles/.app/bridge/main.mjs");
  assert.equal(quoted("it's", false), `'it'\\''s'`);
});

test("an editor gets a list in its own shape", () => {
  const code = JSON.parse(lineFor("vscode", { ...run, env: { A: "1" } }, false));
  assert.deepEqual(code, { servers: { bubbles: { type: "stdio", command: run.command, args: run.args, env: { A: "1" } } } });
  for (const way of ["cursor", "other"] as const) assert.deepEqual(JSON.parse(lineFor(way, run, false)), { mcpServers: { bubbles: { command: run.command, args: run.args } } });
});

test("the chat apps on the web are all there, each with its own steps", () => {
  assert.deepEqual(WEB_APPS.map((a) => a.name), ["ChatGPT", "Claude", "Gemini", "Grok", "Le Chat", "Another app"]);
  for (const a of WEB_APPS) assert.ok(a.steps.length >= 3 && a.steps.every((s) => s.length > 20), a.id);
});

test("the address is read out of what each tunnel program prints", () => {
  const cloudflare = `2026-12-28T20:01:11Z INF +--------------------------------------------------------------------------------------------+
2026-12-28T20:01:11Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
2026-12-28T20:01:11Z INF |  https://lamp-quiet-otter-harbor.trycloudflare.com                                        |
2026-12-28T20:01:11Z INF +--------------------------------------------------------------------------------------------+`;
  assert.equal(tunnelAddress("cloudflared", cloudflare), "https://lamp-quiet-otter-harbor.trycloudflare.com");
  // Before it has said one, there is none. Its own site is not the address.
  assert.equal(tunnelAddress("cloudflared", "INF Thank you for trying Cloudflare Tunnel. See https://www.cloudflare.com/website-terms/ and https://developers.cloudflare.com/cloudflare-one/"), undefined);
  assert.equal(tunnelAddress("ngrok", 't=2026-12-28T12:01:11-0800 lvl=info msg="started tunnel" obj=tunnels name=command_line addr=http://localhost:4145 url=https://sam-bubbles.ngrok-free.app'), "https://sam-bubbles.ngrok-free.app");
  assert.equal(tunnelAddress("ngrok", 't=2026-12-28T12:01:10-0800 lvl=info msg="open config file" path=/Users/sam/ngrok.yml'), undefined);
  assert.equal(tunnelAddress("tailscale", "Available on the internet:\n\nhttps://sams-mac.tail1a2b3.ts.net/\n|-- proxy http://127.0.0.1:4145\n\nPress Ctrl+C to exit."), "https://sams-mac.tail1a2b3.ts.net");
  assert.equal(tunnelAddress("tailscale", "Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=abc"), undefined);
});

test("each tunnel program is sent to the door's port and nowhere else", () => {
  assert.deepEqual(tunnelArgs("cloudflared", 4145), ["tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:4145"]);
  assert.deepEqual(tunnelArgs("tailscale", 4145), ["funnel", "4145"]);
  assert.deepEqual(tunnelArgs("ngrok", 4146).slice(0, 2), ["http", "4146"]);
  assert.deepEqual(TUNNEL_IDS, ["tailscale", "ngrok", "cloudflared"]);
  for (const id of TUNNEL_IDS) for (const system of ["darwin", "win32", "linux"] as const) assert.ok(TUNNELS[id].install[system].length > 5);
});

test("an address the person types is cut down to the address, and has to be encrypted", () => {
  assert.equal(ownAddress(" https://bubbles.example.com/mcp?x=1 "), "https://bubbles.example.com");
  assert.equal(ownAddress("https://bubbles.example.com:8443/"), "https://bubbles.example.com:8443");
  assert.equal(ownAddress("http://bubbles.example.com"), undefined);
  assert.equal(ownAddress("http://127.0.0.1:4145/mcp"), "http://127.0.0.1:4145");
  assert.equal(ownAddress("https://sam:secret@bubbles.example.com"), undefined);
  for (const no of ["", "bubbles", "ftp://x.example", "javascript:alert(1)", undefined, 7]) assert.equal(ownAddress(no), undefined, String(no));
});

test("an app is only ever sent back to an encrypted address, or to a port of the person's own computer", () => {
  for (const yes of ["https://chatgpt.com/connector_platform_oauth_redirect", "https://claude.ai/api/mcp/auth_callback", "http://localhost:53124/callback", "http://127.0.0.1:8976/oauth/callback"]) assert.ok(goodRedirect(yes), yes);
  for (const no of ["http://example.com/cb", "javascript:alert(1)", "https://x.example/cb#frag", "https://user:pw@x.example/cb", "data:text/html,hi", "", 4, null, `https://x.example/${"a".repeat(2000)}`]) assert.equal(goodRedirect(no), false, String(no).slice(0, 40));
});

test("an app is called by the site it goes back to, never by what it says it is", () => {
  assert.deepEqual(askerOf("https://chatgpt.com/connector_platform_oauth_redirect", "anything"), { label: "ChatGPT", host: "chatgpt.com", known: true });
  assert.deepEqual(askerOf("https://claude.ai/api/mcp/auth_callback"), { label: "Claude", host: "claude.ai", known: true });
  assert.equal(askerOf("https://gemini.google.com/oauth/callback").label, "Gemini");
  assert.equal(askerOf("https://grok.com/connectors/callback").label, "Grok");
  assert.equal(askerOf("https://chat.mistral.ai/oauth").label, "Le Chat");
  // Calling itself ChatGPT gets an unknown site nothing: the screen shows the site.
  assert.deepEqual(askerOf("https://chatgpt.com.evil.example/cb", "ChatGPT"), { label: "chatgpt.com.evil.example", host: "chatgpt.com.evil.example", known: false });
  assert.deepEqual(askerOf("https://notchatgpt.com/cb", "ChatGPT"), { label: "notchatgpt.com", host: "notchatgpt.com", known: false });
  // A program on the person's own computer is called what it says, cut to plain letters.
  assert.equal(askerOf("http://localhost:53124/callback", "claude-code").label, "Claude Code");
  assert.equal(askerOf("http://127.0.0.1:1/cb", "<b>Fancy</b>").label, "bFancyb");
  assert.equal(askerOf("http://127.0.0.1:1/cb").label, "another app");
});
