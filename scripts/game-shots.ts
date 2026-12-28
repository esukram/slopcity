import { mkdir, readFile } from "node:fs/promises";
import type { Page } from "puppeteer-core";
import { launch, serve } from "./browser.ts";

/**
 * Opens the built game, optionally loads a city file, runs small scripts in the page and takes
 * screenshots. Usage: node scripts/game-shots.ts city.slopcity|- name=js [name=js ...]
 */
const [file, ...shots] = process.argv.slice(2);
const { url, server } = await serve(process.env.DIST ?? "dist");
const browser = await launch();
await mkdir("shots", { recursive: true });
const page: Page = await browser.newPage();
/** Waits for drawn frames instead of a fixed time; rendering speed varies a lot between hosts. */
const frames = (n: number) =>
  page.evaluate(
    (left) =>
      new Promise<void>((done) => {
        const tick = () => (left-- > 0 ? requestAnimationFrame(tick) : done());
        tick();
      }),
    n,
  );
await page.setViewport({ width: Number(process.env.W ?? 1440), height: Number(process.env.H ?? 900) });
page.on(
  "console",
  (m) => (m.type() === "error" || m.type() === "warn") && console.log(m.type(), m.text().slice(0, 900)),
);
page.on("pageerror", (e) => console.log("pageerror", String(e)));
await page.goto(url);
await page.waitForFunction(() => "slopCity" in window);
await frames(3);
if (file !== "-") {
  const input = await page.evaluateHandle(() => {
    const city = [...document.querySelectorAll<HTMLButtonElement>(".menu-button")].find(
      (b) => b.textContent === "City",
    );
    city?.click();
    return document.querySelector<HTMLInputElement>("input[type=file]");
  });
  await (input.asElement() as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(file);
  await page.waitForFunction(() => window.slopCity.session.city.founded, { timeout: 20_000 });
  console.log("loaded", (await readFile(file)).length, "bytes");
}
for (const shot of shots) {
  const at = shot.indexOf("=");
  const result = await page.evaluate(`(async () => { ${shot.slice(at + 1)} })()`);
  if (result !== undefined) console.log(shot.slice(0, at), JSON.stringify(result));
  await frames(Number(process.env.FRAMES ?? 5));
  await page.screenshot({ path: `shots/${shot.slice(0, at)}.png` });
}
await browser.close();
server.close();
