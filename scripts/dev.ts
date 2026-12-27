import index from "../index.html";

/** Development server with hot reload, reachable from the local network. */
const server = Bun.serve({
  hostname: "0.0.0.0",
  port: Number(process.env.PORT ?? 5173),
  development: true,
  routes: { "/": index },
});
console.log(`Slop City runs on ${server.url}`);
