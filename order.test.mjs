import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import plugin from "./order.js";

// Exercise the real middleware in an isolated workspace to leave live order intact.
const root = mkdtempSync(join(tmpdir(), "melody-order-"));
let handle;
plugin.configureServer({
  config: { root },
  middlewares: {
    use: (_, fn) => {
      handle = fn;
    },
  },
});
const server = createServer(handle);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const api = "http://127.0.0.1:" + server.address().port;
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--no-sandbox"],
});
try {
  const initial = await (await fetch(api)).json();
  assert.equal(initial.length, 100);
  const put = (previous, order) =>
    fetch(api, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ previous, order }),
    });
  assert.equal((await put(initial, Array(100).fill(1))).status, 400);
  const p = await b.newPage({ viewport: { width: 1280, height: 850 } });
  p.setDefaultTimeout(12000);
  await p.route("**/api/order", async (route) => {
    const req = route.request();
    const r = await fetch(api, {
      method: req.method(),
      headers: { "content-type": "application/json" },
      body: req.postData(),
    });
    await route.fulfill({
      status: r.status,
      contentType: "application/json",
      body: await r.text(),
    });
  });
  await p.goto((process.argv[2] || "http://127.0.0.1:5173") + "/#001");
  await p.waitForSelector(".grip");
  const rows = p.locator(".song-row");
  const first = await p.locator(".grip").first().boundingBox();
  const dest = await rows.nth(2).boundingBox();
  await p.mouse.move(first.x + 12, first.y + 18);
  await p.mouse.down();
  await p.mouse.move(first.x + 12, dest.y + dest.height - 8, { steps: 17 });
  await p.waitForTimeout(320);
  await p.mouse.up();
  await p.getByText("Order saved", { exact: true }).waitFor();
  assert.match(await rows.nth(2).innerText(), /Hot Cross Buns/);
  assert.equal((await put(initial, initial)).status, 409);
  await p.reload();
  await p.waitForSelector(".grip");
  assert.match(await rows.nth(2).innerText(), /Hot Cross Buns/);
  assert.match(await p.locator(".kicker").innerText(), /003/);
  const download = p.waitForEvent("download");
  await p.locator(".json-download").click();
  const { songs } = JSON.parse(readFileSync(await (await download).path()));
  assert.deepEqual(
    songs.slice(0, 3).map((s) => s.id),
    [2, 3, 1],
  );
  assert.equal(songs[1].editions.length, 2);
  assert(songs.every((s, i) => s.position === i + 1));
  await p.getByTitle("Previous melody").click();
  assert(p.url().endsWith("#003"));
  await p.getByRole("searchbox").fill("Twinkle");
  assert.equal(await p.locator(".grip").count(), 0);
  await p.getByRole("searchbox").fill("");
  await p.locator(".grip").first().press("End");
  await p.waitForFunction(() =>
    document
      .querySelector(".song-row:last-child")
      .textContent.includes("Mary Had"),
  );
  await p.getByText("Order saved", { exact: true }).waitFor();
  assert.equal((await (await fetch(api)).json()).at(-1), 2);
  console.log(
    "Order, persistence, stale writes, navigation, export and keyboard passed",
  );
} finally {
  await b.close();
  server.close();
  rmSync(root, { recursive: true, force: true });
}
