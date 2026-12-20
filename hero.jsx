// Draws one hero image: the opening bars of a score, engraved by PepperScore.
// hero.mjs opens this page once per song and saves it as a PNG.
import { createRoot } from "react-dom/client";
import { CRF_PITCH_COLOURS, PepperScore } from "pepperscore";
import "pepperscore/style.css";
import "./hero.css";

const CIRCLE = ["C", "G", "D", "A", "E", "B", "F#", "C#", "G#", "D#", "A#", "F"];

function excerpt(source) {
  const doc = new DOMParser().parseFromString(source, "application/xml");
  const num = (tag) => +doc.querySelector(tag).textContent;
  const barLength = (num("beats") * 4) / num("beat-type");
  const first = doc.querySelector("measure");
  let filled = 0;
  for (const note of first.querySelectorAll("note"))
    if (!note.querySelector("chord") && (note.querySelector("voice")?.textContent ?? "1") === "1")
      filled += +(note.querySelector("duration")?.textContent ?? 0) / num("divisions");
  const pickup = filled < barLength - 0.01 ? 1 : 0;
  const piano = !!doc.querySelector("staves") || doc.querySelectorAll("part").length > 1;
  const lead = [...doc.querySelector("part").querySelectorAll("measure")];
  const busiest = (size) =>
    Math.max(
      ...[0, size].map(
        (from) =>
          lead
            .slice(from, from + size + pickup)
            .flatMap((bar) => [...bar.querySelectorAll("note")])
            .filter((note) => !note.querySelector("chord, rest")).length,
      ),
    );
  let perLine = barLength <= 2 ? 4 : 2;
  while (perLine > 1 && busiest(perLine) > (piano ? 28 : 14)) perLine /= 2;
  const keep = perLine * (piano ? 1 : 2) + pickup;
  for (const part of doc.querySelectorAll("part")) {
    const bars = [...part.querySelectorAll("measure")];
    bars.slice(keep).forEach((bar) => bar.remove());
    // Slurs, ties and tuplets that continue past the cut would dangle.
    bars[Math.min(keep, bars.length) - 1]
      .querySelectorAll('tie[type="start"], tied[type="start"]')
      .forEach((el) => el.remove());
  }
  doc
    .querySelectorAll("work, movement-title, identification, direction, harmony, slur, lyric, barline, fingering, credit, print")
    .forEach((el) => el.remove());
  const fifths = num("fifths");
  const step = { minor: 3, aeolian: 3, dorian: 2, mixolydian: 1, phrygian: 4 };
  const mode = step[doc.querySelector("mode")?.textContent] ?? 0;
  return {
    xml: new XMLSerializer().serializeToString(doc),
    perLine: perLine + pickup,
    tonic: CIRCLE[(((fifths + mode) % 12) + 12) % 12],
  };
}

const params = new URLSearchParams(location.search);
const path = params.get("score");
if (params.has("cover")) {
  // The series cover: one large notehead for each note of the scale.
  document.body.classList.add("cover");
  [..."CDEFGAB"].forEach((step, i) => {
    const note = document.createElement("i");
    note.style.cssText = `--i:${i};--note:${CRF_PITCH_COLOURS[step]}`;
    document.body.prepend(note);
  });
}
const { xml, perLine, tonic } = excerpt(await (await fetch(path)).text());
document.documentElement.style.setProperty("--tonic", CRF_PITCH_COLOURS[tonic]);

// Scale the engraving to fill the area that every crop keeps.
async function fit() {
  await document.fonts.ready;
  const score = document.querySelector(".hero-score");
  const boxes = [...score.querySelectorAll("svg .staff, svg .note, svg .grpSym")]
    .map((el) => el.getBoundingClientRect())
    .filter((box) => box.width);
  const left = Math.min(...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.right));
  const top = Math.min(...boxes.map((b) => b.top));
  const bottom = Math.max(...boxes.map((b) => b.bottom));
  const scale = Math.min(1340 / (right - left), 740 / (bottom - top));
  score.style.transform = `translate(${800 - ((left + right) / 2) * scale}px, ${600 - ((top + bottom) / 2) * scale}px) scale(${scale})`;
  document.body.dataset.ready = "yes";
}

createRoot(document.getElementById("root")).render(
  <div className="hero-score">
    <PepperScore
      audio={false}
      paintTransition="none"
      chrome="none"
      musicXml={xml}
      settings={{ pitchColours: true, barsPerLine: perLine }}
      skin={{ pitchColours: CRF_PITCH_COLOURS }}
      assetBaseUrl={new URL("/", location.href).href}
      ariaLabel="Opening bars"
      onReady={fit}
      onError={(err) => (document.body.dataset.error = err.message)}
    />
  </div>,
);
