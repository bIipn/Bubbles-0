#!/usr/bin/env node
// Stands in for the "ollama" program itself, for the test that has the app start it.
// "serve" answers on OLLAMA_HOST the way Ollama does. With FAKE_OLLAMA_FAILS set, it
// gives up with the words a real one uses when its port is taken.
import http from "node:http";

if (process.argv[2] !== "serve") process.exit(2);
if (process.env.FAKE_OLLAMA_FAILS) {
  console.error("time=2026-12-27T10:00:00.000Z level=INFO source=routes.go:1 msg=\"server config\"");
  console.error("Error: listen tcp 127.0.0.1:11434: bind: address already in use");
  process.exit(1);
}
const [host, port] = (process.env.OLLAMA_HOST ?? "127.0.0.1:11434").split(":");
http
  .createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(req.url === "/api/version" ? JSON.stringify({ version: "9.9.9" }) : JSON.stringify({ models: [] }));
  })
  .listen(Number(port), host, () => console.error("time=2026-12-27T10:00:00.000Z level=INFO msg=\"Listening on " + host + ":" + port + "\""));
