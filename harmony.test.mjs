import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--no-sandbox"],
});
const base = process.argv[2] || "http://127.0.0.1:5173";
try {
  for (const width of [1200, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(15000);
    await page.goto(base + "/#040");
    const play = page.getByTitle("Play", { exact: true });
    const chords = page.locator(".chords");
    await page.waitForSelector(".harm");
    const count = await page.locator(".harm").count();
    await chords.click();
    await page.waitForSelector('button[title="Play"]:enabled');
    assert.equal(await page.locator(".harm").count(), 0);
    await chords.click();
    await page.waitForSelector(".harm");
    assert.equal(await page.locator(".harm").count(), count);

    // Bar 8 starts after a one-beat pickup and seven full bars at 96 BPM.
    await page.locator(".timeline input").evaluate((input) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "13.4");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await play.click();
    await page.waitForFunction(() => +document.querySelector(".timeline input").value > 13.78);
    const progress = await page.evaluate(async () => {
      const center = (el) => {
        const box = el.getBoundingClientRect();
        return box.left + box.width / 2;
      };
      const rest = document.querySelector(".reader-note.rest");
      const note = rest.closest(".measure").querySelector(".notehead");
      const result = [];
      const start = performance.now();
      while (performance.now() - start < 1800) {
        const t = +document.querySelector(".timeline input").value;
        if (t >= 15) break;
        const line = document.querySelector(".playback-line");
        if (line && t > 13.85 && t < 14.94) {
          result.push((center(line) - center(rest)) / (center(note) - center(rest)));
        }
        await new Promise((resolve) => setTimeout(resolve, 45));
      }
      return result;
    });
    assert(progress.length > 3);
    assert(progress[0] < 0.4 && progress.at(-1) > 0.75);
    assert(progress.every((x, i) => x >= 0 && x <= 1.04 && (!i || x >= progress[i-1] - 0.01)));
    console.log(width, "Chord toggle and rest cursor passed");
    await page.close();
  }
} finally {
  await browser.close();
}
