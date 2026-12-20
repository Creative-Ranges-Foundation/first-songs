import { chromium } from "playwright";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const order = existsSync(".comments/order.json") ? read(".comments/order.json")
  : read("catalog.json").songs.map(s => s.id);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ["--no-sandbox"] });
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const base = "https://team.test/book/";
    // Serve only the built files. Reject API requests, absolute paths and CDNs.
    await page.route("**/*", route => {
      const url = route.request().url();
      const file = "dist/" + (decodeURIComponent(url.split("?")[0].slice(base.length)) || "index.html");
      if (!url.startsWith(base) || !existsSync(file)) {
        errors.push(url.slice(0, 120));
        return route.abort();
      }
      return route.fulfill({ path: file });
    });
    await page.goto(base + "#003");
    const download = page.getByRole("button", { name: "Download JSON" });
    async function exportReview() {
      const event = page.waitForEvent("download");
      await download.click();
      const file = await event;
      assert.match(file.suggestedFilename(), /\.json$/);
      return read(await file.path());
    }
    await page.getByTitle("Play", { exact: true }).click();
    await page.waitForSelector(".playback-line");
    await page.getByTitle("Stop", { exact: true }).click();
    assert(await download.isDisabled());
    assert.equal(await page.locator(".song-row").count(), 100);
    if (width < 850) await page.getByLabel("Browse melodies").click();
    await page.locator(".grip").first().press("ArrowDown");
    if (width < 850) await page.getByLabel("Browse melodies").click();
    const onlyOrder = await exportReview();
    assert.deepEqual(onlyOrder.changes, []);
    assert.deepEqual(onlyOrder.reordering.originalOrder, order);
    assert.deepEqual(onlyOrder.reordering.suggestedOrder, [order[1], order[0], ...order.slice(2)]);
    assert.equal(onlyOrder.reordering.moves[0].id, order[0]);
    await page.getByLabel("Reviewer name").fill("Sam");
    await page.getByLabel("Changes", {exact:true}).fill("Bar 1\nHold G♯");
    const reader = await page.locator(".pepperscore").elementHandle();
    const ready = () => page.waitForSelector(".play:enabled");
    await page.getByRole("button", { name: "6/8 challenge" }).click();
    await ready();
    assert.equal(await page.locator(".tuplet").count(), 0);
    await page.locator(".names").click();
    await ready();
    await page.locator(".speed select").selectOption("1.5");
    await ready();
    assert.equal(await page.locator(".timeline input").getAttribute("max"), "16");
    assert(await reader.evaluate(el => el === document.querySelector(".pepperscore")));
    await page.getByLabel("Changes", {exact:true}).fill("Check the ending");
    await page.reload();
    await page.waitForSelector(".score-system .note");
    const all = await exportReview();
    assert.equal(all.reviewer, "Sam");
    assert.deepEqual(all.changes.map(c => [c.id, c.meter, c.changes]), [
      [3, "4/4", "Bar 1\nHold G♯"], [3, "6/8", "Check the ending"],
    ]);
    assert.deepEqual(all.reordering, onlyOrder.reordering);
    if (width < 850) await page.getByLabel("Browse melodies").click();
    await page.getByText("Undo move").click();
    if (width < 850) await page.getByLabel("Browse melodies").click();
    assert.equal((await exportReview()).reordering, null);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // Supersede an edition while it loads. Only the final score can enable Play.
    await page.getByRole("button", { name: "4/4 triplets" }).click();
    await page.getByRole("button", { name: "6/8 challenge" }).click();
    await page.getByRole("button", { name: "4/4 triplets" }).click();
    await ready();
    assert.equal(await page.locator(".tuplet").count(), 15);
    await page.locator(".play").click();
    await page.waitForSelector(".playback-line");
    await page.getByTitle("Next melody").click();
    await page.waitForSelector('[title="Stop"]');
    await page.waitForSelector(".playback-line");
    assert.notEqual(await page.locator(".details h1").textContent(), "Three Blind Mice");
    await page.getByTitle("Stop", { exact: true }).click();
    assert.deepEqual(errors, []);
    console.log(width, "playback, team order, edits, reload, JSON and undo passed");
    await page.close();
  }
} finally {
  await browser.close();
}
