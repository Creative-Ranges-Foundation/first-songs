import scorePackage from "pepperscore/package.json" with { type: "json" };
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--no-sandbox"],
});
try {
  const page = await b.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.error(e.message));
  await page.addInitScript(() => {
    window.samples = [];
    window.levels = [];
    const target = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (value, ...rest) {
      window.levels.push(value);
      return target.call(this, value, ...rest);
    };
    const proto = AudioBufferSourceNode.prototype;
    const { start, stop, connect } = proto;
    proto.connect = function (node, ...args) {
      this.outputGain = node;
      return connect.call(this, node, ...args);
    };
    proto.start = function (t, ...args) {
      this.record = { t, gain: this.outputGain?.gain.value };
      window.samples.push(this.record);
      return start.call(this, t, ...args);
    };
    proto.stop = function (t) {
      if (t && this.record) this.record.end = t;
      return stop.call(this, t);
    };
  });
  const base = process.argv[2] || "http://127.0.0.1:5173";
  await page.goto(base + "/#001");
  await page.getByTitle("Play", { exact: true }).click();
  await page.waitForSelector("[title=Stop]");
  await page.waitForFunction(() => window.samples.length >= 17);
  const [major, minor] = scorePackage.version.split(".").map(Number);
  const backing = major > 0 || minor >= 7;
  assert.equal(await page.evaluate(() => samples.length > 17), backing);
  const notes = await page.evaluate(() =>
    samples.slice(-17).map(({ t, gain, end }, i, melody) => [
      i,
      Math.round((gain * 127) / 0.7),
      Math.round(1000 * (end - (melody[i + 1]?.t ?? end))),
    ]),
  );
  console.log("index / MIDI velocity / overlap ms", notes);
  assert.deepEqual(
    notes.slice(6).map((n) => n[1]),
    [77, 79, 81, 83, 86, 88, 90, 92, 94, 86, 77],
  );
  assert(notes[0][2] > 0 && notes[2][2] < 0);
  await page.waitForSelector(".reader-note.is-playing", { state: "attached" });
  if (backing) {
    for (const name of ["Piano chords", "Bass"]) {
      const toggle = page.getByRole("switch", { name, exact: true });
      assert.equal(await toggle.getAttribute("aria-checked"), "true");
      await page.evaluate(() => { window.levels = []; });
      await toggle.click();
      await page.waitForFunction(() => levels.includes(0));
      const gains = await page.evaluate(() => levels.slice(-2));
      assert.equal(gains[name === "Bass" ? 1 : 0], 0);
      assert(gains[name === "Bass" ? 0 : 1] > 0);
      await toggle.click();
    }
    await page.locator(".timeline input").evaluate(input => {
      window.samples = [];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForFunction(() => samples.length >= 4);
    const resumed = await page.evaluate(() =>
      samples.filter(s => s.t === samples[0].t && s.end - s.t > 1).length);
    assert(resumed >= 4, "seek should resume a held triad and bass");
  }
  await page.getByTitle("Stop", { exact: true }).click();
  await page.goto("about:blank");
  await page.goto(base + "/#100");
  await page.waitForSelector(".play:enabled");
  assert.equal(await page.locator(".backing").count(), 0);
  await page.goto("about:blank");
  await page.goto((process.argv[2] || "http://127.0.0.1:5173") + "/#004");
  await page.waitForSelector(".score-system .hairpin", { state: "attached" });
  await page.getByTitle("Play", { exact: true }).click();
  await page.waitForFunction(() => window.samples.length >= 40);
  const ending = await page.evaluate(() =>
    samples.slice(-5).map(({ gain }) => Math.round((gain * 127) / 0.7)),
  );
  assert.deepEqual(ending, [63, 67, 70, 74, 77]);
  await page.getByTitle("Stop", { exact: true }).click();
  // Validate the full catalog at source tempo, including the 6/8 alternate.
  const paths = await import("node:fs").then((fs) =>
    fs.readdirSync("musicxml").filter((p) => p.endsWith(".musicxml")),
  );
  const counts = await page.evaluate(async (paths) => {
    const { readMelody, performanceNotes } = await import("/performance.js");
    let ramps = 0,
      slurs = 0,
      ties = 0;
    for (const path of paths) {
      const xml = await fetch("/musicxml/" + path).then((r) => r.text());
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const bpm = Number(doc.querySelector("per-minute").textContent);
      const melody = readMelody(doc);
      const mix = performanceNotes(melody, bpm);
      const notes = performanceNotes({ ...melody, accompaniment: [] }, bpm);
      const check = (ok, label) => {
        if (!ok) throw Error(path + " " + label);
      };
      if (path.startsWith("082-")) {
        check(melody.beats === 16 && mix.length === notes.length + 32, "two hands");
        const bass = [60,67,64,67,60,67,64,67,62,67,65,67,60,67,64,67,
                      60,69,65,69,60,67,64,67,59,67,62,67,60,67,64,67];
        bass.forEach((midi, i) => check(mix.some(n => n.midi === midi &&
          Math.abs(n.start - i * 30 / bpm) < 0.00001), "Alberti bass"));
      }
      if (path.startsWith("084-")) {
        check(mix.length === 64 && melody.beats === 16, "Bach rhythm");
        [...doc.querySelectorAll("note > staff")].forEach((staff, i) =>
          check(+staff.textContent === (i % 8 < 4 ? 2 : 1), "hand assignment"));
      }
      if (path.startsWith("100-")) {
        const tonic = [45, 52, 57], dominant = [40, 47, 52];
        const bass = [...tonic, ...dominant, ...tonic, ...tonic, ...dominant, 45];
        check(melody.beats === 24 && mix.length === notes.length + bass.length,
          "Für Elise two hands");
        bass.forEach((midi, i) => {
          const beat = i + (i < 9 ? 4 : 7);
          check(mix.some(n => n.midi === midi && Math.abs(n.start - beat * 60 / bpm) < 0.00001),
            "left-hand timing");
        });
      }
      const bars = [...doc.querySelectorAll("part > measure")];
      const order = {
        "078": [...bars.slice(0, 9), ...bars],
        "080": [...bars.slice(0, 4), ...bars.slice(0, 8), ...bars.slice(4)],
        "086": [...bars.slice(0, 4), ...bars],
      }[path.slice(0, 3)] ?? bars;
      let index = 0,
        ramp,
        level,
        slur = false,
        time = 0;
      for (const tag of order.flatMap(bar =>
        [...bar.querySelectorAll(":scope > :is(direction,sound,note)")])) {
        if (tag.querySelector("voice")?.textContent === "2") continue;
        const sound = tag.matches("sound[dynamics]")
          ? tag
          : tag.querySelector("sound[dynamics]");
        if (sound) level = Math.round(+sound.getAttribute("dynamics") * 0.9);
        const wedge = tag.querySelector("wedge")?.getAttribute("type");
        if (tag.querySelector("words")?.textContent === "cresc.")
          ramp = { index, sign: 1, words: true };
        if (wedge === "stop" || (sound && ramp?.words)) {
          const velocities = notes
            .slice(ramp.index, index + 1)
            .map((n) => n.velocity);
          check(
            (velocities.at(-1) - velocities[0]) * ramp.sign > 0 &&
              velocities.every(
                (v, i) => !i || (v - velocities[i - 1]) * ramp.sign >= 0,
              ),
            "hairpin",
          );
          ramps++;
          ramp = null;
        } else if (wedge)
          ramp = { index, sign: wedge === "crescendo" ? 1 : -1 };
        if (tag.localName !== "note") continue;
        const start = time;
        time += Number(tag.querySelector("duration").textContent);
        if (tag.querySelector("rest")) continue;
        if (tag.querySelector("slur[type=start]")) {
          slur = true;
          slurs++;
        }
        if (tag.querySelector("slur[type=stop]")) slur = false;
        if (tag.querySelector("tie[type=stop]")) {
          const segmentEnd = (time * 60) / bpm / melody.divisions;
          const heldUntil = notes[index - 1].end;
          // A middle note in a chain both stops and starts a tie.
          check(
            tag.querySelector("tie[type=start]")
              ? heldUntil > segmentEnd
              : Math.abs(heldUntil - segmentEnd) < 0.00001,
            "tied duration",
          );
          ties++;
          continue;
        }
        const n = notes[index++];
        check(
          Math.abs(n.start - (start * 60) / bpm / melody.divisions) < 0.00001,
          "onset",
        );
        check(
          n.release > n.start && n.velocity > 0 && n.velocity <= 127,
          "sound",
        );
        if (!ramp) check(n.velocity === level, "dynamic");
        if (slur && notes[index] && !tag.querySelector("tie[type=start]"))
          check(
            notes[index].midi === n.midi
              ? n.release < n.end
              : n.release > n.end,
            "slur",
          );
      }
      if (path.startsWith("087-")) {
        const holds = [...doc.querySelectorAll("fermata")].map((mark) =>
          mark.closest("measure").getAttribute("number"),
        );
        check(holds.join() === "2,5", "fermata at the end of each hold");
      }
      if (path.startsWith("096-")) {
        // Habanera alternates triplet eighths and triplet sixteenths.
        const groups = [...doc.querySelectorAll('tuplet[type="start"]')];
        check(groups.length === 4, "triplet count");
        groups.forEach((group, i) => {
          const bar = group.closest("measure");
          const members = [...bar.querySelectorAll("note:has(time-modification)")];
          const expected = melody.divisions / (i % 2 ? 6 : 3);
          check(
            members.length === 3 &&
              members.every((n) => +n.querySelector("duration").textContent === expected) &&
              members[2].querySelector('tuplet[type="stop"]'),
            "triplet timing",
          );
        });
      }
      if (path.startsWith("012-")) {
        check(
          notes.length === index * 2 && melody.beats === 16,
          "repeat count",
        );
        for (let i = 0; i < index; i++) {
          check(
            notes[i].midi === notes[index + i].midi &&
              notes[i].velocity === notes[index + i].velocity &&
              Math.abs(notes[index + i].start - notes[i].start - 480 / bpm) <
                0.00001,
            "repeat pass",
          );
        }
      } else check(index === notes.length, "attack count");
      check(!slur && !ramp, "unclosed expression");
    }
    return { files: paths.length, ramps, slurs, ties };
  }, paths);
  console.log("Bar 15 through final note", ending, "Catalog verified", counts);
  assert.equal(counts.files, 101);
} finally {
  await b.close();
}
