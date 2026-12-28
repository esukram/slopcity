import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize } from "node:path";
import puppeteer, { type Browser } from "puppeteer-core";

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".map": "application/json",
};

/**
 * Address of this machine in the network. Browsers treat 127.0.0.1 as a secure page but not this one, and
 * that is how the game is used during development, so the tests run under the stricter rules.
 */
const address = (): string =>
  Object.values(networkInterfaces())
    .flat()
    .find((n) => n && n.family === "IPv4" && !n.internal)?.address ?? "127.0.0.1";

/** Serves a build folder on a free port. */
export async function serve(root: string): Promise<{ url: string; server: Server }> {
  const server = createServer(async (request, response) => {
    const path = normalize(new URL(request.url ?? "/", "http://x").pathname);
    try {
      const body = await readFile(join(root, path === "/" ? "index.html" : path));
      response.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/html" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  const host = address();
  await new Promise<void>((done) => server.listen(0, host, done));
  const bound = server.address();
  if (!bound || typeof bound === "string") throw new Error("no port");
  return { url: `http://${host}:${bound.port}`, server };
}

/** Headless Chrome with WebGL2 on the GPU. ANGLE=swiftshader renders on the CPU, for hosts without a GPU. */
export function launch(): Promise<Browser> {
  const angle = process.env.ANGLE ?? "gl-egl";
  const software = angle === "swiftshader" ? ["--enable-unsafe-swiftshader"] : [];
  return puppeteer.launch({
    executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
    args: ["--no-sandbox", `--use-angle=${angle}`, "--ignore-gpu-blocklist", ...software],
    protocolTimeout: 240_000,
  });
}
