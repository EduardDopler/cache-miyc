// Minimal static file server for the browser test (no dependencies).
// Usage: npm run test:browser, then open the printed URL.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const port = Number(process.env.PORT) || 8787;
const types = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

createServer(async (request, response) => {
  const path = decodeURIComponent(
    new URL(request.url ?? "/", "http://x").pathname,
  );
  if (path === "/") {
    response.writeHead(302, { location: "/test/browser/index.html" }).end();
    return;
  }
  const file = normalize(join(root, path));
  // Only serve the package sources and the browser test.
  const allowed = [
    join(root, "src") + sep,
    join(root, "test", "browser") + sep,
  ];
  if (!allowed.some((dir) => file.startsWith(dir))) {
    response.writeHead(404).end("Not found");
    return;
  }
  try {
    const body = await readFile(file);
    response
      .writeHead(200, {
        "content-type": types[extname(file)] ?? "application/octet-stream",
        "cache-control": "no-store",
      })
      .end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Browser test: http://localhost:${port}/test/browser/index.html`);
});
