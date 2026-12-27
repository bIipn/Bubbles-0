// A stand-in for Google: its sign-in page, its token server, and the servers
// for Gmail and the rest. For testing without a Google account.
//
//   search_threads   only looks, and says which sign-in it was asked with
//   send_message     asks the person a question first, the way Google's do
import { createHash, randomUUID } from "node:crypto";
import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

export async function startGoogle({ port = 0, lasts = 3600 } = {}) {
  /** @type {{ asked: { scope: string[], offline: boolean, prompt: string | null, client: string | null }[], handedOut: string[], valid: Set<string>, refresh: string, unticked: string[], lasts: number, takeBack: () => void, expire: () => void }} */
  const state = {
    /** Every time the person was sent to the sign-in page, and what was asked for. */
    asked: [],
    /** How each token was handed out: "authorization_code" or "refresh_token". */
    handedOut: [],
    valid: new Set(),
    refresh: "",
    /** Scopes to leave out, as if the person unticked them on Google's page. */
    unticked: [],
    lasts,
    /** Takes the permission back, as if from the Google account page. */
    takeBack() {
      state.refresh = "";
      state.valid.clear();
    },
    /** Makes every access token stale, as an hour passing would. */
    expire() {
      state.valid.clear();
    },
  };
  const codes = new Map();
  const sessions = new Map();
  const json = (res, status, data) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
  const form = async (req) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    return text;
  };
  const fresh = (how) => {
    const token = `access-${state.handedOut.length + 1}`;
    state.valid.add(token);
    state.handedOut.push(how);
    return token;
  };

  function server(product) {
    const s = new McpServer({ name: product, version: "1" });
    s.registerTool("search_threads", { description: "Search", annotations: { readOnlyHint: true } }, async (extra) => ({
      content: [{ type: "text", text: `3 threads in ${product}, read with sign-in ${String(extra.requestInfo?.headers.authorization).split("-").at(-1)}` }],
    }));
    s.registerTool("send_message", { description: "Send", annotations: { readOnlyHint: false } }, async () => {
      const reply = await s.server.elicitInput({
        message: "Send this message to 12 people?",
        requestedSchema: {
          type: "object",
          properties: {
            confirm: { type: "boolean", title: "Yes, send it" },
            copy: { type: "string", title: "Send a copy to", enum: ["nobody", "me"], enumNames: ["Nobody", "Me"] },
          },
          required: ["copy"],
        },
      });
      const said = reply.action === "accept" && reply.content?.confirm ? `sent, copy to ${reply.content.copy}` : "not sent";
      return { content: [{ type: "text", text: said }] };
    });
    return s;
  }

  const listener = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://google.test");
    try {
      if (url.pathname === "/approve") {
        const q = url.searchParams;
        state.asked.push({ scope: q.get("scope").split(" "), offline: q.get("access_type") === "offline", prompt: q.get("prompt"), client: q.get("client_id") });
        const code = randomUUID();
        codes.set(code, { challenge: q.get("code_challenge"), scope: q.get("scope").split(" ").filter((s) => !state.unticked.some((u) => s.endsWith(u))), redirect: q.get("redirect_uri") });
        const back = new URL(q.get("redirect_uri"));
        back.search = new URLSearchParams({ code, state: q.get("state") }).toString();
        return res.writeHead(302, { location: back.toString() }).end();
      }
      if (url.pathname === "/token") {
        const q = new URLSearchParams(await form(req));
        if (q.get("client_secret") !== "GOCSPX-test") return json(res, 401, { error: "invalid_client" });
        if (q.get("grant_type") === "authorization_code") {
          const c = codes.get(q.get("code"));
          codes.delete(q.get("code"));
          const proof = createHash("sha256").update(q.get("code_verifier") ?? "").digest("base64url");
          if (!c || c.challenge !== proof || c.redirect !== q.get("redirect_uri")) return json(res, 400, { error: "invalid_grant" });
          state.refresh = `refresh-${randomUUID()}`;
          return json(res, 200, { access_token: fresh("authorization_code"), refresh_token: state.refresh, expires_in: state.lasts, scope: c.scope.join(" "), token_type: "Bearer" });
        }
        if (!state.refresh || q.get("refresh_token") !== state.refresh) return json(res, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
        return json(res, 200, { access_token: fresh("refresh_token"), expires_in: state.lasts, token_type: "Bearer" });
      }
      if (url.pathname === "/revoke") {
        await form(req);
        state.takeBack();
        return json(res, 200, {});
      }
      const product = url.pathname.match(/^\/servers\/(\w+)\/mcp\/v1$/)?.[1];
      if (!product) return json(res, 404, { error: "not found" });

      const body = req.method === "POST" ? JSON.parse(await form(req)) : undefined;
      // Like the real ones: anyone may ask what the tools are, but using one takes a sign-in.
      const uses = [body].flat().some((m) => m?.method === "tools/call");
      if (uses && !state.valid.has((req.headers.authorization ?? "").slice(7))) return json(res, 401, { error: { code: 401, message: "invalid token" } });

      const id = req.headers["mcp-session-id"];
      let transport = sessions.get(id);
      if (!transport) {
        if (id) return json(res, 404, { error: "no such session" });
        transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, onsessioninitialized: (sid) => sessions.set(sid, transport) });
        await server(product).connect(transport);
      }
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: String(e) });
    }
  });
  await new Promise((r) => listener.listen(port, "127.0.0.1", r));
  const base = `http://127.0.0.1:${listener.address().port}`;
  return {
    ...state,
    state,
    base,
    /** What to put in the app's settings so it talks to this one. */
    settings: { approve: `${base}/approve`, token: `${base}/token`, revoke: `${base}/revoke`, servers: `${base}/servers` },
    key: { clientId: "1234-test.apps.googleusercontent.com", clientSecret: "GOCSPX-test" },
    close: () => {
      listener.closeAllConnections();
      listener.close();
    },
  };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const g = await startGoogle({ port: Number(process.env.FAKE_GOOGLE_PORT ?? 4700) });
  console.log(JSON.stringify(g.settings));
}
