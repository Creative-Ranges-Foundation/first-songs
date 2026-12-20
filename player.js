import {
  claimPlayback,
  releasePlayback,
  getSharedAudio,
  resumeAudio,
  loadInstrument,
} from "pepperscore/audio";
import { performanceNotes } from "./performance.js";

// Drive the engraving and the local PepperScore piano from one audio clock.
export function createPlayer(melody, bpm, update, ended) {
  const duration = (melody.beats * 60) / bpm;
  const notes = performanceNotes(melody, bpm);
  let tracks = [];
  let mix;
  function setMix(next) {
    mix = next;
    for (const { name, instrument } of tracks) {
      const volume = mix[name] ? (name === "bass" ? 0.65 : 0.4) : 0;
      instrument.output.gain.setTargetAtTime(volume, instrument.context.currentTime, 0.008);
    }
  }
  let piano,
    origin,
    timer,
    position = 0,
    generation = 0;
  const listeners = new Set();
  const clock = {
    now: () =>
      origin == null
        ? position
        : Math.min(
            duration,
            Math.max(position, piano.context.currentTime - origin),
          ),
    get playing() {
      return origin != null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  function notify(type) {
    const time = clock.now();
    for (const listener of listeners) listener({ type, time });
    update(time, clock.playing);
  }
  function schedule() {
    piano.stop();
    origin = piano.context.currentTime + 0.05 - position;
    // Re-enter a held chord at a seek, using only its remaining duration.
    for (const { instrument, events } of tracks) {
      instrument.stop();
      for (const event of events) {
        const start = Math.max(position, event.startSeconds);
        const length = Math.min(duration, event.soundEndSeconds) - start;
        if (length < 0.01) continue;
        const time = origin + start;
        const envelope = instrument.context.createGain();
        envelope.connect(instrument.output);
        envelope.gain.setValueAtTime(1, time + Math.max(0, length - 0.04));
        envelope.gain.linearRampToValueAtTime(0, time + length);
        instrument.start({ note: event.midi, time, duration: length,
          velocity: event.velocity, destination: envelope });
      }
    }
    for (const note of notes) {
      if (note.end <= position) continue;
      const time = origin + Math.max(position, note.start);
      const length = origin + note.release - time;
      if (length < 0.01) continue;
      // FluidR3 uses linear gain. A gentle velocity curve and tapered release
      // keep the dynamic contrast audible without clicks at note boundaries.
      const envelope = piano.context.createGain();
      envelope.connect(piano.output);
      envelope.gain.value = (note.velocity / 110) ** 0.75;
      envelope.gain.setValueAtTime(
        envelope.gain.value,
        time + length - Math.min(0.035, length / 3),
      );
      envelope.gain.linearRampToValueAtTime(0, time + length);
      piano.start({
        note: note.midi,
        time,
        duration: length,
        velocity: note.velocity,
        destination: envelope,
      });
    }
  }
  function stop() {
    generation++;
    clearInterval(timer);
    for (const track of tracks) track.instrument.dispose();
    tracks = [];
    piano?.dispose();
    piano = undefined;
    origin = undefined;
    position = 0;
    releasePlayback(owner);
    notify("pause");
  }
  const owner = { stop };
  async function play(events = []) {
    const id = ++generation;
    const audio = getSharedAudio();
    if (!audio || !(await resumeAudio(audio.context)))
      throw Error("Audio could not start.");
    if (id !== generation) return;
    // Only request generated parts. The expressive melody stays on our clock.
    const parts = [
      { name: "melody", program: 1, events: notes },
      { name: "chords", program: 1, events: events.filter(e => e.id === "backing:chords") },
      { name: "bass", program: 33, events: events.filter(e => e.id === "backing:bass") },
    ].filter(part => part.events.length);
    const loaded = await Promise.allSettled(parts.map(part => loadInstrument(part.program, {
      assetBaseUrl: new URL(".", document.baseURI).href,
      notes: part.events.map(n => n.midi),
    })));
    const failure = loaded.find(result => result.status === "rejected");
    if (id !== generation || failure) {
      for (const result of loaded) result.value?.dispose();
      if (id === generation) throw failure.reason;
      return;
    }
    claimPlayback(owner);
    piano = loaded[0].value;
    tracks = parts.slice(1).map((part, i) => ({ ...part, instrument: loaded[i + 1].value }));
    setMix(mix);
    if (position >= duration) position = 0;
    schedule();
    notify("play");
    timer = setInterval(() => {
      if (clock.now() >= duration) {
        stop();
        ended();
      } else update(clock.now(), true);
    }, 50);
  }
  function seek(t) {
    position = Math.min(duration, Math.max(0, t));
    if (clock.playing) schedule();
    notify("seek");
  }
  return { play, stop, seek, clock, duration, setMix };
}
