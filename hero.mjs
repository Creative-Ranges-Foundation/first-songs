// node hero.mjs <output folder> [position ...]
// "cover" instead of positions draws the series cover.
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const [out = "heroes", ...only] = process.argv.slice(2);
const plan = JSON.parse(await readFile("docs/plans/first-songs.json", "utf8"));
const songs = plan.items.filter((s) => !only.length || only.includes(String(s.sort)));
if (only.includes("cover")) songs.push({ cover: true });
await mkdir(out, { recursive: true });

const server = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--no-sandbox"],
});
const failed = [];
try {
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
      for (let song; (song = songs.shift()); ) {
        const file = song.cover ? "heroes/cover.musicxml" : song.editions[song.defaultEdition].file;
        const name = song.cover ? "cover.png" : `${String(song.sort).padStart(3, "0")}-${file.match(/\d+-(.+)\.musicxml/)[1]}.png`;
        try {
          await page.goto(`${base}hero.html?score=/${file}${song.cover ? "&cover" : ""}`);
          await page.waitForSelector("body[data-ready], body[data-error]", { timeout: 20000 });
          const error = await page.evaluate(() => document.body.dataset.error);
          if (error) throw Error(error);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(200);
          await page.screenshot({ path: `${out}/${name}` });
        } catch (err) {
          failed.push(`${name}: ${err.message}`);
        }
      }
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
if (failed.length) {
  console.error(failed.join("\n"));
  process.exit(1);
}
