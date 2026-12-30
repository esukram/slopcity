import type { ElementHandle, Page } from "puppeteer-core";
import { launch, serve } from "./browser.ts";

/**
 * Plays the built game in headless Chrome with real mouse and keyboard input: new city, road by
 * dragging, town, save, reload. Then the same map on a phone, with fingers. Fails if the reloaded city differs
 * in any byte.
 */
const { url, server } = await serve(process.env.DIST ?? "dist");
const browser = await launch();
const problems: string[] = [];

function check(ok: boolean, what: string): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) problems.push(what);
}

/** Clicks a visible button, waiting until it appears. */
async function press(page: Page, label: string): Promise<void> {
  const click = (text: string) => {
    const b = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (n) => n.textContent?.trim() === text && n.offsetParent,
    );
    b?.click();
    return b !== undefined;
  };
  await page.waitForFunction(click, {}, label);
}

async function cameraAtRest(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const { camera } = window.slopCity.view;
    const before = camera.zoom;
    return new Promise<boolean>((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => done(Math.abs(camera.zoom - before) < 0.01)));
    });
  });
}

/** A flat, dry map makes the mouse positions independent of the landscape. */
async function chooseLand(page: Page): Promise<void> {
  await page.evaluate(() => {
    const set = (label: string, value: string) => {
      const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      if (!input) throw new Error(`no input ${label}`);
      input.value = value;
      input.dispatchEvent(new Event("input"));
    };
    const setRate = (label: string, value: string) => {
      document.querySelector<HTMLButtonElement>(`.pick[aria-label^="${label},"]`)?.click();
      const cell = document.querySelector<HTMLButtonElement>(`.rate-card:popover-open button[value="${value}"]`);
      if (!cell) throw new Error(`no rate ${label} ${value}`);
      cell.click();
    };
    set("Map number", "7");
    setRate("Hills", "0");
    setRate("Water", "0");
    set("Name", "Smokestadt");
  });
}

try {
  const page = await browser.newPage();
  // One limit for every step. It only stops what hangs, so it is far above the normal time.
  page.setDefaultTimeout(60_000);
  // Small and without high pixel density, so it stays quick when the CPU renders.
  await page.setViewport({ width: 960, height: 640 });
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && problems.push(m.text().slice(0, 400)));
  await page.goto(url);
  await page.waitForFunction(() => "slopCity" in window && document.querySelector(".panel:not([hidden])"));

  await chooseLand(page);
  await press(page, "Shape the land");
  await press(page, "Found the city");
  check(
    await page.evaluate(
      () => window.slopCity.session.city.founded && window.slopCity.session.city.name === "Smokestadt",
    ),
    "a new city is founded from the start panel",
  );
  await page.keyboard.press("Space");
  check(await page.evaluate(() => window.slopCity.session.speed === 0), "space pauses the game");

  // The same keys while a button or a field has the focus.
  const budgetState = () =>
    page.evaluate(() => {
      const menu = [...document.querySelectorAll(".menu-button")].find((b) => b.textContent === "Budget");
      return {
        open: menu?.getAttribute("aria-expanded") === "true",
        focused: document.activeElement === menu,
        speed: window.slopCity.session.speed,
      };
    });
  await page.focus(".menu-button");
  await page.keyboard.press("Space");
  const pressed = await budgetState();
  check(pressed.open && pressed.speed === 0, "space presses the focused button and leaves the game alone");
  for (const [inside, key] of [
    [".panel-head button", "Space"],
    [".panel-body .switch", "Escape"],
  ] as const) {
    if (!(await budgetState()).open) await page.keyboard.press("Enter");
    await page.focus(`.panel:not([hidden]) ${inside}`);
    await page.keyboard.press(key);
    const closed = await budgetState();
    check(!closed.open && closed.focused, `${key} on ${inside} closes the panel and returns the focus`);
  }
  // Places that rebuild their buttons keep the focus.
  const focusedText = () => page.evaluate(() => document.activeElement?.textContent ?? "");
  await page.keyboard.press("Enter");
  await page.focus(".borrow button");
  await page.keyboard.press("Space");
  check((await focusedText()).startsWith("Borrow"), "the focus stays on Borrow");
  await page.keyboard.press("Escape");
  await page.focus('.rail-button[aria-label="Roads"]');
  await page.keyboard.press("Space");
  await page.focus(".flyout .tool");
  const tool = await focusedText();
  await page.keyboard.press("Space");
  check(tool !== "" && (await focusedText()) === tool, "the focus stays on the chosen tool");
  await page.keyboard.press("Escape");

  await page.click(".menu-button");
  await page.click(".panel:not([hidden]) .panel-head button");
  await page.keyboard.press("Space");
  const resumed = await budgetState();
  check(!resumed.open && resumed.speed > 0, "space still controls the time after mouse clicks");
  await page.keyboard.press("Space");

  await page.keyboard.press("r");
  await page.mouse.move(470, 330);
  await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 4 });
  const priced = await page.evaluate(() => document.querySelector(".hint")?.textContent ?? "");
  await page.mouse.up();
  const roads = await page.evaluate(() => window.slopCity.session.city.surface.reduce((n, s) => n + (s & 1), 0));
  check(/\$\d+/.test(priced), `dragging a road shows its price (${priced})`);
  check(roads > 3, `the drag builds a road (${roads} tiles)`);
  await page.keyboard.press("Escape");

  const refused = await page.evaluate(() => {
    const { session } = window.slopCity;
    const failed: string[] = [];
    const run = (cmd: Parameters<typeof session.run>[0]) => {
      const p = session.run(cmd);
      if (!p.ok) failed.push(`${JSON.stringify(cmd)}: ${p.reason}`);
    };
    run({ type: "place", key: "coal", x: 20, y: 20 });
    run({ type: "line", net: "road", ax: 20, ay: 30, bx: 50, by: 30 });
    run({ type: "line", net: "line", ax: 22, ay: 24, bx: 22, by: 29 });
    run({ type: "line", net: "line", ax: 22, ay: 30, bx: 22, by: 31 });
    run({ type: "zone", zone: 1, ax: 22, ay: 31, bx: 34, by: 33 });
    run({ type: "zone", zone: 3, ax: 35, ay: 31, bx: 44, by: 33 });
    return failed;
  });
  check(refused.length === 0, `the starter town is accepted ${refused.join("; ")}`);
  await page.keyboard.press("4");
  await page.waitForFunction(() => window.slopCity.session.city.stats.people > 60);
  await page.keyboard.press("Space");
  check(true, "people move in");

  // This window is too narrow for the widest panel beside the details card.
  await press(page, "Budget");
  await page.mouse.click(300, 610);
  const details = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>(".card");
    return { shown: card?.hidden === false, covered: document.querySelector(".panel:not([hidden])") !== null };
  });
  check(details.shown && !details.covered, "selecting a tile closes the panel that would cover its details");
  await page.keyboard.press("Escape");

  // The details card refreshes while the mouse button is down, and the click still has to count.
  await page.evaluate(() => window.slopCity.view.camera.centreOn(60.5, 60.5));
  await cameraAtRest(page);
  const place = await page.evaluate(() => window.slopCity.view.project(60.5, 60.5));
  await page.mouse.click(place.x, place.y);
  const close = await page.waitForSelector('.card:not([hidden]) button[aria-label="Close"]');
  const box = await close?.boundingBox();
  if (!box) throw new Error("the details card has no close button");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => {
    window.slopCity.session.run({ type: "line", net: "road", ax: 60, ay: 60, bx: 61, by: 60 });
  });
  await page.waitForFunction(() => document.querySelector(".card h2")?.textContent === "Road");
  await page.mouse.up();
  check(
    await page.evaluate(() => document.querySelector<HTMLElement>(".card")?.hidden === true),
    "the details card closes although it refreshed during the click",
  );

  // Fight a fire with the mouse.
  const fire = await page.evaluate(() => {
    const { session, view } = window.slopCity;
    session.run({ type: "disaster", kind: "fire" });
    session.speed = 0;
    const t = session.city.burning.findIndex((b) => b > 0);
    const at = { x: (t % 128) + 0.5, y: Math.floor(t / 128) + 0.5 };
    view.camera.centreOn(at.x, at.y);
    return at;
  });
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll<HTMLButtonElement>(".alarm button")].find(
      (n) => n.textContent?.startsWith("Send fire crew") && n.offsetParent,
    );
    b?.click();
    return b !== undefined;
  });
  await cameraAtRest(page);
  const spot = await page.evaluate((at) => window.slopCity.view.project(at.x, at.y), fire);
  await page.mouse.click(spot.x, spot.y);
  check(
    await page.evaluate(() => window.slopCity.session.city.emergency?.actors.length === 1),
    "clicking a fire sends a crew there",
  );
  await page.keyboard.press("Space");
  await page.waitForFunction(() => !window.slopCity.session.city.emergency);
  await page.keyboard.press("Space");

  await press(page, "City");
  await press(page, "Save");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".panel .note")].some((n) => n.textContent === "Saved."),
  );
  const before = await page.evaluate(() => window.slopCity.hash());
  await page.goto("about:blank");
  await page.goto(url);
  await page.waitForFunction(() => "slopCity" in window && window.slopCity.session.city.founded);
  const after = await page.evaluate(() => window.slopCity.hash());
  check(before === after, "the reloaded city is identical");

  // Panels that change their list keep the focus on the same button, or hand it to the Close button.
  const openPanel = ".panel:not([hidden])";
  /** Puts the focus on a button and returns it. */
  const focusOn = async (selector: string) => {
    const button = await page.waitForSelector(selector);
    if (!button) throw new Error(`no button ${selector}`);
    await button.focus();
    return button;
  };
  const hasFocus = (button: ElementHandle) => button.evaluate((b) => b === document.activeElement);
  const closeFocused = () =>
    page
      .waitForFunction(() => document.activeElement?.matches(".panel-head button"))
      .then(
        () => true,
        () => false,
      );
  /** Prints a story with a place and returns that place. */
  const strike = (kind: "fire" | "tornado") =>
    page.evaluate((kind) => {
      const { session, view } = window.slopCity;
      session.city.emergency = null;
      session.run({ type: "disaster", kind });
      session.city.emergency = null;
      session.speed = 0;
      return { x: view.camera.target.x, y: view.camera.target.z };
    }, kind);
  const storiesShown = (n: number) =>
    page.waitForFunction((n) => document.querySelectorAll(".story").length === n, {}, n);

  const scene = await strike("fire");
  await press(page, "Newspaper");
  await storiesShown(1);
  const goThere = await focusOn(".story button");
  await strike("tornado");
  await storiesShown(2);
  check(
    (await hasFocus(goThere)) && (await goThere.evaluate((b) => b.closest(".story:last-child") !== null)),
    "the focus stays on a story that moves down",
  );
  const link = await (await page.$(".story:last-child button"))?.boundingBox();
  if (!link) throw new Error("the story has no button");
  await page.mouse.move(link.x + link.width / 2, link.y + link.height / 2);
  await page.mouse.down();
  await strike("tornado");
  // Long enough for two refreshes.
  await new Promise((done) => setTimeout(done, 600));
  await page.mouse.up();
  const seen = await page.evaluate(() => {
    const { x, z } = window.slopCity.view.camera.target;
    return { x, y: z };
  });
  check(seen.x === scene.x && seen.y === scene.y, "a story that arrives during a click does not disturb it");
  await storiesShown(3);
  await focusOn(".story:last-child button");
  for (let i = 0; i < 14; i++) await strike("tornado");
  check(await closeFocused(), "the focus goes to Close when the story leaves the newspaper");

  await press(page, "Advisors");
  const safety = await focusOn("::-p-xpath(//article[contains(., 'Konrad Wacht')]//button)");
  await page.evaluate(() => {
    window.slopCity.session.city.stats.crime = 0.5;
  });
  await page.waitForFunction((b) => b.closest(".advice")?.classList.contains("level-2"), {}, safety);
  check(await hasFocus(safety), "the focus stays on an advisor who gets worried");
  await page.evaluate(() => {
    window.slopCity.session.run({ type: "disaster", kind: "tornado" });
    window.slopCity.session.speed = 0;
  });
  check(await closeFocused(), "the focus goes to Close when an advisor has nothing to show any more");
  await page.evaluate(() => {
    window.slopCity.session.city.emergency = null;
  });

  await press(page, "Power");
  const grid = await focusOn(`${openPanel} .power-grid button`);
  const refusedPlants = await page.evaluate(() => {
    const { session } = window.slopCity;
    session.city.funds = 1e6;
    // Zones carry the current from one plant to the other.
    const plans = [80, 90].map((x) => session.run({ type: "place", key: "coal", x, y: 80 }));
    plans.push(session.run({ type: "zone", zone: 1, ax: 80, ay: 84, bx: 93, by: 84 }));
    for (const b of session.city.buildings) if (b && b.y === 80) b.phase = 1;
    return plans.filter((p) => !p.ok).map((p) => p.reason);
  });
  check(refusedPlants.length === 0, `a second grid is built ${refusedPlants.join("; ")}`);
  await page.waitForFunction(() => document.querySelectorAll(".power-grid").length === 2);
  check(
    (await hasFocus(grid)) &&
      (await grid.evaluate((b) => b.closest("header")?.textContent?.includes("Grid 2") === true)),
    "the focus stays on a power grid that moves down",
  );
  await page.evaluate(() => {
    window.slopCity.session.run({ type: "bulldoze", ax: 20, ay: 20, bx: 20, by: 20 });
  });
  check(await closeFocused(), "the focus goes to Close when the power grid is gone");

  // A second city with the same settings must not touch the saves of the first.
  await press(page, "City");
  await press(page, "New city");
  await page.waitForFunction(() => document.querySelector('input[aria-label="Map number"]'));
  await chooseLand(page);
  await press(page, "Shape the land");
  await press(page, "Found the city");
  await press(page, "City");
  await press(page, "Save");
  await page.waitForFunction(() => document.querySelectorAll(".slots li button").length >= 6);
  const manual = await page.evaluate(() => document.querySelectorAll(".slots li:not(:has(.automatic))").length);
  const twins = await page.evaluate(
    () => new Set([...document.querySelectorAll(".slots li strong")].map((n) => n.textContent)).size,
  );
  check(twins === 1, "the second city really has the same name");
  check(manual === 2, `both cities keep their own save (${manual})`);

  // Two saves of the same name, and the list arrives some time after the key press.
  page.on("dialog", (d) => void d.accept());
  const saves = await page.evaluate(() => document.querySelectorAll(".slots li").length);
  const savesLeft = (n: number) =>
    page.waitForFunction((n) => document.querySelectorAll(".slots li").length === n, {}, n);
  await focusOn(".slots li:last-child button:last-child");
  await page.keyboard.press("Space");
  await savesLeft(saves - 1);
  check(await closeFocused(), "deleting a save gives the focus to Close and not to another save");
  await page.evaluate(() => {
    const remove = document.querySelector<HTMLButtonElement>(".slots li:last-child button:last-child");
    remove?.focus();
    remove?.click();
    document.querySelector<HTMLButtonElement>(".actions button")?.focus();
  });
  await savesLeft(saves - 2);
  check((await focusedText()) === "Save", "a late list of saves leaves the focus alone");

  const vortex = await page.evaluate(() => {
    const { session, view, hash } = window.slopCity;
    // The empty city has no buildings, so the storm starts in the centre.
    view.camera.centreOn(64, 64);
    view.camera.setZoom(80);
    view.render(1, 12, false);
    const clear = view.stats().triangles;
    session.run({ type: "disaster", kind: "tornado" });
    session.speed = 0;
    const actor = session.city.emergency?.actors[0];
    if (actor?.kind !== "tornado") return false;
    view.camera.centreOn(actor.x, actor.y);
    const before = hash();
    view.render(0.1, 12, false);
    const day = view.stats().triangles;
    view.setMode("power", false);
    view.render(1, 12, false);
    const overlay = view.stats().triangles;
    view.setMode("none", false);
    view.render(1, 23, false);
    return day > clear && overlay <= clear && view.stats().triangles > clear && hash() === before;
  });
  check(vortex, "the paused tornado renders by day and night, clears on overlays and leaves city state unchanged");

  // On a phone one finger draws, and two fingers move and zoom without building anything.
  await page.setViewport({ width: 390, height: 760, isMobile: true, hasTouch: true });
  // Turning touch on reloads the page.
  await page.waitForFunction(() => "slopCity" in window && window.slopCity.session.city.founded);
  const drawn = () =>
    page.evaluate(() => ({
      roads: window.slopCity.session.city.surface.reduce((n, s) => n + (s & 1), 0),
      zoom: window.slopCity.view.camera.zoom,
    }));
  await page.evaluate(() => {
    window.slopCity.view.camera.centreOn(64, 64);
    window.slopCity.view.camera.setZoom(30);
    document.querySelector<HTMLButtonElement>('.rail-button[aria-label="Roads"]')?.click();
    document.querySelector<HTMLButtonElement>(".flyout .tool")?.click();
  });
  const untouched = await drawn();
  const one = await page.touchscreen.touchStart(150, 330);
  await one.move(250, 400);
  const offer = await page.evaluate(() => document.querySelector(".hint")?.textContent ?? "");
  check(offer.startsWith("Road: $"), `one finger shows the price of a road (${offer})`);
  const two = await page.touchscreen.touchStart(150, 400);
  await one.move(290, 330);
  await two.move(90, 440);
  await two.end();
  await one.end();
  const pinched = await drawn();
  check(pinched.roads === untouched.roads, "a second finger takes the drag back");
  // The fingers were 100 pixels apart when the second one landed, and 228 at the end.
  check(
    Math.abs(pinched.zoom / untouched.zoom - 2.28) < 0.05,
    `two fingers zoom (${untouched.zoom} to ${pinched.zoom.toFixed(1)})`,
  );
  const finger = await page.touchscreen.touchStart(150, 330);
  await finger.move(230, 400);
  await finger.end();
  check((await drawn()).roads > pinched.roads, "one finger draws a road");

  // A building follows above a sliding finger, but a tap means the tile under it. Both ask before they build.
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('.rail-button[aria-label="Parks and leisure"]')?.click();
    document.querySelector<HTMLButtonElement>(".flyout .tool")?.click();
  });
  const ghost = () =>
    page.evaluate(() => {
      const { view } = window.slopCity;
      return view.ghost && view.project(view.ghost.x, view.ghost.y);
    });
  const parks = () => page.evaluate(() => window.slopCity.session.city.building.filter((b) => b > 0).length);
  const built = await parks();
  const cdp = await page.createCDPSession();
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number, timestamp = Date.now() / 1000) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y: 480 }], timestamp });
  await touch("touchStart", 150);
  const under = await ghost();
  await touch("touchMove", 200);
  const above = await ghost();
  // The finger lifts from a quick slide, and the next tap still has to click. Fixed times keep it quick on a busy computer.
  const now = Date.now() / 1000;
  await Promise.all([
    touch("touchMove", 150, now),
    touch("touchMove", 200, now + 0.016),
    touch("touchEnd", undefined, now + 0.02),
  ]);
  const waiting = await parks();
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".offer .primary")?.offsetParent);
  await page.tap(".offer .primary");
  // The browser sends the click a moment after the tap.
  await page.waitForFunction((n) => window.slopCity.session.city.building.filter((b) => b > 0).length > n, {}, built);
  check(waiting === built, "a building waits for the confirmation");
  const near = (y: number | undefined, wanted: number) => y !== undefined && Math.abs(y - wanted) < 25;
  check(near(under?.y, 480), `a building starts under the finger (${under?.y.toFixed(0)})`);
  check(near(above?.y, 416), `a sliding finger aims above itself (${above?.y.toFixed(0)})`);
  check(problems.length === 0, `no errors in the console ${problems.join("; ")}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(problems.length ? 1 : 0);
