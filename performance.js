// Catalog scores have one tempo and one divisions value. Work in
// written ticks until scheduling, so pickups and tuplets stay exact.
export function readMelody(doc) {
  const divisions = Number(doc.querySelector("divisions").textContent);
  const notes = [];
  const rests = [];
  const accompaniment = [];
  let repeatStart = 0, restCount = 0;
  let tick = 0,
    level = 77,
    ramp,
    slurred = false;
  for (const item of doc.querySelectorAll(
    "part > measure > :is(direction,sound,note,backup,barline)",
  )) {
    // The catalog uses non-nested repeats without alternate endings.
    // Copy the resolved attacks so every pass starts with the same expression.
    if (item.localName === "barline") {
      const repeat = item.querySelector("repeat");
      if (repeat?.getAttribute("direction") === "forward") repeatStart = tick;
      if (repeat?.getAttribute("direction") === "backward") {
        const length = tick - repeatStart;
        const extra = Number(repeat.getAttribute("times") || 2) - 1;
        for (const track of [notes, rests, accompaniment]) {
          const section = track.filter((event) => event.start >= repeatStart);
          for (let pass = 1; pass <= extra; pass++) {
            for (const event of section) track.push({
              ...event,
              start: event.start + pass * length,
              end: event.end + pass * length,
            });
          }
        }
        tick += extra * length;
        repeatStart = tick;
      }
      continue;
    }
    if (item.localName === "backup") {
      tick -= Number(item.querySelector("duration").textContent);
      continue;
    }
    if (item.localName !== "note") {
      const sound = item.matches("sound[dynamics]")
        ? item
        : item.querySelector("sound[dynamics]");
      if (sound) {
        // MusicXML sound dynamics are percentages of MIDI velocity 90.
        level = Math.round(Number(sound.getAttribute("dynamics")) * 0.9);
        if (ramp?.end === tick || ramp?.words) {
          for (const note of notes.slice(ramp.index)) {
            const fraction = (note.start - ramp.start) / (tick - ramp.start);
            note.velocity = Math.round(
              ramp.level + fraction * (level - ramp.level),
            );
          }
          ramp = null;
        }
      }
      const words = item.querySelector("words")?.textContent.trim();
      if (words === "cresc." || words === "dim.")
        ramp = { start: tick, index: notes.length, level, words };
      const wedge = item.querySelector("wedge")?.getAttribute("type");
      if (wedge === "stop") ramp.end = tick;
      else if (wedge) ramp = { start: tick, index: notes.length, level };
      continue;
    }
    const start = tick;
    tick += Number(item.querySelector("duration").textContent);
    const pitch = item.querySelector("pitch");
    if (!pitch) {
      rests.push({ start, end: tick, glyph: restCount++ });
      continue;
    }
    const midi =
      12 * (1 + Number(pitch.querySelector("octave").textContent)) +
      "C D EF G A B".indexOf(pitch.querySelector("step").textContent) +
      Number(pitch.querySelector("alter")?.textContent || 0);
    if (item.querySelector("voice")?.textContent === "2") {
      accompaniment.push({ start, end: tick, midi, slurred: false });
      continue;
    }
    if (item.querySelector('slur[type="start"]')) slurred = true;
    if (item.querySelector('slur[type="stop"]')) slurred = false;
    if (item.querySelector('tie[type="stop"]')) {
      Object.assign(notes.at(-1), { end: tick, slurred });
    } else {
      notes.push({ start, end: tick, midi, velocity: level, slurred });
    }
  }
  // The second piano voice follows the shaped melody at a softer level.
  let lead = 0;
  for (const note of accompaniment) {
    while (notes[lead + 1]?.start <= note.start) lead++;
    note.velocity = Math.round(notes[lead].velocity * 0.75);
  }
  return { notes, accompaniment, rests, restCount, divisions, beats: tick / divisions };
}

export function performanceNotes(melody, bpm) {
  const seconds = 60 / (melody.divisions * bpm);
  const render = (track) => track.map(({ start, end, midi, velocity, slurred }, i) => {
    const next = track[i + 1];
    const length = (end - start) * seconds;
    let adjustment = 0;
    if (next?.start === end) {
      if (!slurred) adjustment = -Math.min(0.085, length * 0.13);
      else if (next.midi === midi) adjustment = -Math.min(0.012, length * 0.04);
      else
        adjustment = Math.min(
          0.045,
          length * 0.15,
          (next.end - next.start) * seconds * 0.2,
        );
    }
    return {
      start: start * seconds,
      end: end * seconds,
      release: end * seconds + adjustment,
      midi,
      velocity,
    };
  });
  const lead = render(melody.notes);
  if (!melody.accompaniment?.length) return lead;
  return lead.concat(render(melody.accompaniment)).sort((a, b) => a.start - b.start);
}
