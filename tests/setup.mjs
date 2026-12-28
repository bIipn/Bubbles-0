// Sets up a throwaway copy of everything: a home folder for the app, one for
// each command-line tool, and stand-in model servers for them to talk to.
import fs from "node:fs";
import path from "node:path";

export function setUp({ home, clis, standins, google, browserArgs = [] }) {
  const base = `http://127.0.0.1:${standins}`;
  const dir = (n) => {
    const d = path.join(home, n);
    fs.mkdirSync(d, { recursive: true });
    return d;
  };
  const claudeHome = dir("tool-homes/claude");
  const codexHome = dir("tool-homes/codex");
  const grokHome = dir("tool-homes/grok");
  fs.writeFileSync(
    path.join(grokHome, "config.toml"),
    `[models]\ndefault = "grok-standin"\n\n[model.grok-standin]\nmodel = "grok-standin"\nname = "Grok Stand-in"\nbase_url = "${base}/v1"\napi_key = "test"\napi_backend = "chat_completions"\ncontext_window = 200000\n`,
  );
  dir("app/.app");
  fs.writeFileSync(
    path.join(home, "app/.app/settings.json"),
    JSON.stringify(
      {
        geminiKey: "test-key",
        browserArgs,
        // A desktop of its own, so no test ever touches a real screen.
        computer: { place: "own" },
        ...(google ? { google } : {}),
        tools: {
          claude: {
            ownServer: true,
            path: path.join(clis, "claude"),
            env: { ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: "test", CLAUDE_CONFIG_DIR: claudeHome, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", IS_SANDBOX: "1" },
          },
          chatgpt: {
            ownServer: true,
            path: path.join(clis, "codex"),
            env: { CODEX_HOME: codexHome },
            config: { model_provider: "standin", "model_providers.standin": { name: "Stand-in", base_url: `${base}/v1`, wire_api: "responses", request_max_retries: 0, stream_max_retries: 0 } },
          },
          grok: { ownServer: true, path: path.join(clis, "grok"), env: { GROK_HOME: grokHome } },
          gemini: { env: { GEMINI_BASE_URL: base } },
          // A stand-in for Ollama, on a computer that claims 16 GB.
          local: { env: { OLLAMA_HOST: `127.0.0.1:${standins}` }, config: { memory: 16 } },
        },
      },
      null,
      2,
    ),
  );
  return path.join(home, "app");
}
