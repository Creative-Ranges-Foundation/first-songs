import { chromium } from "playwright";
import { resolve, sep, extname } from "node:path";
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const builds = process.argv.slice(2);
if (!builds.length) builds.push("dist");
const samples = builds.map(() => ({ cold: [], switch: [] }));
const mime = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".wasm": "application/wasm",
};
const servers = builds.map((build) => {
  const dir = resolve(build);
  return createServer((req, res) => {
    const path = resolve(
      dir,
      decodeURIComponent(
        new URL(req.url, "http://localhost").pathname.slice(1),
      ) || "index.html",
    );
    if (!path.startsWith(dir + sep) || !existsSync(path))
      return res.writeHead(404).end();
    res.setHeader(
      "Content-Type",
      mime[extname(path)] || "application/octet-stream",
    );
    res.setHeader("Cache-Control", "max-age=3600");
    createReadStream(path).pipe(res);
  });
});
await Promise.all(
  servers.map((s) => new Promise((done) => s.listen(0, "127.0.0.1", done))),
);
try {
  // Alternate build order. Each page gets a new browser context and HTTP cache.
  for (let run = 0; run < Number(process.env.RUNS || 7); run++) {
    for (let j = 0; j < builds.length; j++) {
      const i = (run + j) % builds.length;
      const base = "http://127.0.0.1:" + servers[i].address().port + "/";
      const page = await browser.newPage({
        viewport: { width: Number(process.env.WIDTH || 1280), height: 820 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => {
        window.start = 0;
        window.elapsed = () => {
          const note = document.querySelector(".score-system .note");
          if (
            note === window.oldNote ||
            !document.querySelector(".play:enabled") ||
            !note?.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            }) ||
            !note.getBoundingClientRect().width
          )
            return false;
          return Math.round(performance.now() - window.start);
        };
      });
      await page.goto(base + "#001", { waitUntil: "commit" });
      for (let k = 0; k < Number(process.env.SONGS || 4); k++) {
        if (k)
          await page.evaluate(() => {
            window.start = performance.now();
            window.oldNote = document.querySelector(".score-system .note");
            window.oldTitle = document.querySelector("h1").textContent;
            document.querySelector('[title="Next melody"]').click();
          });
        const time = await page.waitForFunction(
          () =>
            window.elapsed &&
            document.querySelector("h1")?.textContent !== window.oldTitle &&
            window.elapsed(),
          null,
          { timeout: 10000 },
        );
        samples[i][k ? "switch" : "cold"].push(await time.jsonValue());
      }
      if (errors.length) throw Error(errors.join("\n"));
      await page.close();
    }
  }
  samples.forEach((s, i) => {
    for (const [label, times] of Object.entries(s)) {
      times.sort((a, b) => a - b);
      console.log(builds[i], label, {
        median:
          (times[Math.floor(times.length / 2)] +
            times[Math.floor((times.length - 1) / 2)]) /
          2,
        p95: times[Math.ceil(times.length * 0.95) - 1],
        times,
      });
    }
  });
} finally {
  servers.forEach((s) => s.close());
  await browser.close();
}
