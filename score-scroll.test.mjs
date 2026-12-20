import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--no-sandbox"],
});
try {
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 820 },
      hasTouch: mobile,
      isMobile: mobile,
    });
    p.setDefaultTimeout(11000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto((process.argv[2] || "http://127.0.0.1:5173") + "/#003");
    await p.waitForSelector(".score-system .tuplet", { state: "attached" });
    await p.waitForTimeout(400);
    assert.equal(await p.locator(".timeline input").getAttribute("max"), "24");

    assert.equal(await p.locator(".tuplet").count(), 15);
    if (mobile) {
      const cdp = await p.context().newCDPSession(p);
      const y = 490;
      const touch = (type, y) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: y ? [{ x: 160, y }] : [],
        });
      await touch("touchStart", y);
      for (let i = 1; i <= 12; i++) await touch("touchMove", y - i * 22);
      await touch("touchEnd");
    } else {
      await p.mouse.move(580, 420);
      await p.mouse.wheel(0, 1000);
    }
    await p.waitForTimeout(500);
    console.log(
      "scroll",
      await p
        .locator(".score-scroll")
        .evaluate((e) => [e.scrollTop, e.scrollHeight, e.clientHeight]),
    );
    assert(await p.locator(".score-scroll").evaluate((e) => e.scrollTop > 0));
    await p
      .locator(".score-scroll")
      .evaluate((e) => (e.scrollTop = e.scrollHeight));
    await p.waitForTimeout(250);
    assert(
      await p.evaluate(
        () =>
          document
            .querySelector(".score-system:last-child")
            .getBoundingClientRect().bottom <
          document.querySelector("footer").getBoundingClientRect().top,
      ),
    );
    // Starting playback after browsing the ending should return to the
    // opening and show the next system without jumping between notes.
    await p.emulateMedia({ reducedMotion: mobile ? "no-preference" : "reduce" });
    await p.locator(".score-scroll").evaluate((e) => {
      window.positions = [e.scrollTop];
      e.addEventListener("scroll", () => window.positions.push(e.scrollTop));
    });
    await p.getByTitle("Play", { exact: true }).click();
    await p.waitForFunction(
      () => Number(document.querySelector(".timeline input").value) > 0.9,
    );
    await p.waitForSelector(".playback-line");
    const result = await p.evaluate(() => {
      const frame = document.querySelector(".score-scroll").getBoundingClientRect();
      const current = document.querySelector(".playback-line").closest(".score-system");
      const next = current.nextElementSibling;
      return {
        positions: new Set(window.positions).size,
        visible: current.getBoundingClientRect().top >= frame.top - 1 &&
          next.getBoundingClientRect().bottom <= frame.bottom + 1,
      };
    });
    assert(result.visible, "Current and next lines should both be visible");
    if (mobile) assert(result.positions > 3, "Expected intermediate scroll positions");
    else assert(result.positions <= 2, "Reduced motion should skip animation");
    await p.getByTitle("Stop", { exact: true }).click();
    // Rotating the phone moves scrolling to the outer reader. Keep the same
    // mounted score and check that Play follows in its new scroll container.
    if (mobile) {
      await p.setViewportSize({ width: 844, height: 320 });
      await p.waitForFunction(() => getComputedStyle(document.querySelector(".score-scroll")).overflowY === "visible");
      await p.locator("#root > main").evaluate(el => { el.scrollTop = el.scrollHeight; });
      await p.getByTitle("Play", { exact: true }).click();
      await p.waitForFunction(() => Number(document.querySelector(".timeline input").value) > 1);
      await p.waitForSelector(".playback-line");
      assert(await p.evaluate(() => {
        const box = document.querySelector(".playback-line").closest(".score-system").getBoundingClientRect();
        const frame = document.querySelector("#root > main").getBoundingClientRect();
        return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
      }), "Landscape should follow playback in main");
      await p.getByTitle("Stop", { exact: true }).click();
      await p.setViewportSize({ width: 390, height: 844 });
    }
    await p.getByRole("button", { name: "6/8 challenge" }).click();
    await p.waitForSelector(".play:enabled");
    await p.waitForSelector(".score-system .note");
    assert.equal(await p.locator(".timeline input").getAttribute("max"), "24");
    assert.equal(await p.locator(".tuplet").count(), 0);
    const nextTitle = await p.locator('.song-row:has([aria-current="true"]) + .song-row button > div')
      .evaluate(el => el.firstChild.textContent);
    await p.getByTitle("Next melody").click();
    await p.waitForSelector(".play:enabled");
    assert.equal(
      await p.locator(".details h1").textContent(),
      nextTitle,
    );
    await p.close();
  }
} finally {
  await browser.close();
}
