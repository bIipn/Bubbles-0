// node scripts/serve.mjs <folder> <port>
// Hands out the files in a folder to this computer only. The checks use it to
// stand in for a release's page, so the install lines can be tried before one exists.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const [dir, port = "8765"] = process.argv.slice(2);
if (!dir || !fs.existsSync(dir)) {
  console.error("Use it like this: node scripts/serve.mjs <folder> <port>");
  process.exit(2);
}
http
  .createServer((req, res) => {
    // Only a file's own name is used, so nothing outside the folder can be asked for.
    const file = path.join(dir, path.basename(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end("Not here");
    res.writeHead(200, { "content-length": fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(port), "127.0.0.1", () => console.log(`Serving ${dir} at http://127.0.0.1:${port}`));
