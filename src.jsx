import React, { useState, useRef, useEffect, useMemo } from "react";
import { PepperScore, preloadVerovio } from "pepperscore";
import scorePackage from "pepperscore/package.json";
import "pepperscore/style.css";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource/fraunces/latin-600.css";
import {
  Music2,
  MessageSquareText,
  Music,
  Play,
  Square,
  SkipBack,
  SkipForward,
  Download,
  Search,
  X,
  ListMusic,
  AudioLines,
  Timer,
  FileMusic,
  ChevronDown,
  Check,
} from "lucide-react";
import { ExportCatalog, Handle, References, SortList } from "./library.jsx";
import { readMelody } from "./performance.js";
import { createPlayer } from "./player.js";
import Papa from "papaparse";
import csv from "./catalog.csv?raw";
import archive from "./100-melodies.zip?url";
import "./style.css";

// Start the shared engraver in parallel with the catalog and first MusicXML request.
preloadVerovio();

const files = import.meta.glob("./musicxml/*.musicxml", {
  query: "?url",
  import: "default",
  eager: true,
});
export const editions = Papa.parse(csv, {
  header: true,
  skipEmptyLines: true,
}).data.map((row) => ({
  id: parseInt(row["No."], 10) - 1,
  alternate: row["No."].endsWith("b"),
  title: row.Title,
  credit: row.Credit,
  group: row.Group,
  key: row.Key,
  meter: row.Meter,
  bpm: +row["Quarter BPM"],
  bars: row["Bars incl. pickup"],
  url: files["./" + row.File],
  path: row.File,
}));
const songs = editions.filter((s) => !s.alternate);
const alternates = new Map(
  editions.filter((s) => s.alternate).map((s) => [s.id, s]),
);
const hash = (song) => number(song.id) + (song.alternate ? "b" : "");
const groups = [...new Set(songs.map((song) => song.group))];
const number = (id) => String(id + 1).padStart(3, "0");
// Keep melody-only playback available until the 0.7 reader is installed.
const [major, minor] = scorePackage.version.split(".").map(Number);
const supportsBacking = major > 0 || minor >= 7;

const clock = (t) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
const clean = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const skin = { theme: { accent: "#6248ce", focusRing: "#7354db" } };
const initial =
  editions.find((s) => hash(s) === location.hash.slice(1)) ??
  songs[Number(location.hash.slice(1)) - 1] ??
  songs[0];

// PepperScore 0.6.0 interpolates silence over the entire measure box, which
// can include the clef and a slur extending beyond the next note. Anchor its
// existing line to the engraved rest and the next event in the same system.
function positionRestCursor(area, melody, seconds, bpm) {
  const { rests, divisions, restCount } = melody;
  if (!rests.length) return null;
  const tick = (seconds * bpm * divisions) / 60;
  const i = rests.findIndex(({ start, end }) => start <= tick && tick < end);
  if (i < 0) return null;
  const line = area.querySelector(".playback-line");
  if (!line) return null;
  const glyphs = area.querySelectorAll(".reader-note.rest, .reader-note.mRest");
  if (glyphs.length !== restCount) return null;
  const rest = glyphs[rests[i].glyph];
  const system = line.parentElement;
  if (!system.contains(rest)) return null;
  const events = [...system.querySelectorAll(".reader-note")];
  const next = events[events.indexOf(rest) + 1];
  const center = (el) => {
    const box = (el.querySelector(".notehead") ?? el).getBoundingClientRect();
    return box.left + box.width / 2;
  };
  const x = center(rest);
  const target = next ? center(next) : x;
  const { start, end } = rests[i];
  const fraction = (tick - start) / (end - start);
  // The reader creates a new line at the fallback position on each tick.
  line.style.transition = "none";
  line.style.left = (x + fraction * (target - x) - system.getBoundingClientRect().left) + "px";
  return rest;
}

function Reader({
  Feedback,
  position,
  comments,
  song,
  previous,
  next,
  select,
  auto,
  setAuto,
  startPlaying,
  speed,
  setSpeed,
  names,
  setNames,
  chords,
  setChords,
}) {
  const onEnd = useRef(null);
  const viewport = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [drawn, setDrawn] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const [mix, setMix] = useState({ chords: true, bass: true });
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [run, setRun] = useState(startPlaying);
  // Keep the same PepperScore channel across songs. Closing the last channel
  // discards the engraving worker and its compiled Verovio runtime.
  const [redrawing, setRedrawing] = useState(false);
  const [source, setSource] = useState(song);
  if (source !== song) {
    setSource(song);
    setRedrawing(false);
    setData(null);
    setSchedule(null);
    setDrawn(false);
    setPlaying(false);
    setTime(0);
    setRun(startPlaying);
    setError("");
  }
  const settings = useMemo(
    () => ({ noteNames: names, chordSymbols: chords }),
    [names, chords],
  );

  useEffect(() => {
    viewport.current.scrollTop = 0;
    viewport.current.parentElement.scrollTop = 0;
    const controller = new AbortController();
    fetch(song.url, { signal: controller.signal, cache: "no-cache" })
      .then((res) => {
        if (!res.ok) throw Error("Could not load the score.");
        return res.text();
      })
      .then((xml) => {
        if (controller.signal.aborted) return;
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        // An open tab may still have the previous catalog after a score edit.
        const tempo = Number(doc.querySelector("sound[tempo]")?.getAttribute("tempo"));
        const bars = doc.querySelectorAll("part > measure").length;
        const title = doc.querySelector("movement-title")?.textContent;
        // Leave written piano arrangements intact.
        const backing = supportsBacking && doc.querySelectorAll("part").length === 1 &&
          doc.querySelector("part")?.id === "P1" &&
          Number(doc.querySelector("staves")?.textContent || 1) === 1 && !!doc.querySelector("harmony");
        setData({ xml, backing, tempo, bars, title, ...readMelody(doc) });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [song]);

  const baseTempo = data?.tempo || song.bpm;
  const bpm = Math.round(baseTempo * speed);
  const roles = useMemo(() => data?.backing ? {
    arrangement: "first-songs",
    edition: song.path,
    revision: String(bpm),
    bindings: { version: 1, parts: { P1: { role: "melody" } } },
    accompaniment: { staffId: "P1-1", generate: ["chords", "bass"] },
  } : undefined, [data, song.path, bpm]);
  const ready = drawn && (!roles || (schedule?.edition === roles.edition &&
    schedule.revision === roles.revision && schedule.bpm === bpm));
  onEnd.current = () => {
    if (auto && next && !document.activeElement?.closest(".feedback"))
      select(next, true);
  };
  const player = useMemo(
    () =>
      data &&
      createPlayer(
        data,
        bpm,
        (t, active) => {
          setTime(t);
          setPlaying(active);
        },
        () => onEnd.current(),
      ),
    [data, bpm],
  );
  useEffect(() => () => player?.stop(), [player]);
  const [container, setContainer] = useState(null);
  useEffect(() => {
    const area = viewport.current;
    // The short landscape layout moves scrolling to the parent.
    const sync = () => setContainer(
      getComputedStyle(area).overflowY === "visible" ? area.parentElement : area,
    );
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  const playbackFollow = useMemo(() => ({ container }), [container]);

  useEffect(() => {
    if (!player || !data.rests.length) return;
    const area = viewport.current;
    const observer = new MutationObserver(() => {
      if (player.clock.playing) positionRestCursor(area, data, player.clock.now(), bpm);
    });
    observer.observe(area.querySelector(".paper"), { subtree: true, childList: true });
    return () => observer.disconnect();
  }, [player, data, bpm]);

  const duration = player?.duration || 0;
  const xml = data?.xml
    .replace(/tempo="[0-9]+"/, 'tempo="' + bpm + '"')
    .replace(/<per-minute>\d+/, "<per-minute>" + bpm);
  function play() {
    setPlaying(true);
    player.play(roles ? schedule.events : []).catch((err) => {
      player.stop();
      setError(err.message);
    });
  }
  function toggle() {
    if (!ready) return;
    if (playing) player.stop();
    else play();
  }
  useEffect(() => {
    function keyboard(e) {
      if (
        e.target.closest("input,select,textarea") ||
        (e.code === "Space" && e.target.closest("button,a")) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) toggle();
      }
      if (e.key === "ArrowLeft" && previous) select(previous, playing);
      if (e.key === "ArrowRight" && next) select(next, playing);
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  function finishDraw() {
    setRedrawing(false);
    setDrawn(true);
  }
  useEffect(() => player?.setMix(mix), [player, mix]);
  useEffect(() => {
    if (ready && run) {
      setRun(false);
      play();
    }
  }, [ready, run]);
  function configure(change, layoutOnly = false) {
    // PepperScore fires onReady for a new XML source and onRender for
    // layout changes such as toggling chord symbols or note names.
    setRedrawing(layoutOnly);
    player?.stop();
    setRun(playing);
    setTime(0);
    setDrawn(false);
    change();
  }
  return (
    <main>
      <div className="score-scroll" ref={viewport}>
        <div className="details">
          <div className="kicker">
            No. {number(position)} <span /> {song.group}
          </div>
          <h1>{song.title}</h1>
          <div className="metadata">
            {song.credit}
            <i />
            {song.key}
            <i />
            {song.meter}
            <i />
            {data?.bars ?? song.bars} bars
          </div>
          <References id={song.id + 1} />
          {alternates.has(song.id) && (
            <div className="editions" role="group" aria-label="Score version">
              {[songs[song.id], alternates.get(song.id)].map((edition) => (
                <button
                  key={edition.path}
                  aria-pressed={song === edition}
                  onClick={() => select(edition, playing)}
                >
                  {edition.alternate ? "6/8 challenge" : "4/4 triplets"}
                </button>
              ))}
            </div>
          )}
        </div>
        <section className="sheet">
          <div className="tools">
            <span className="sheet-label">
              <FileMusic size={18} /> Sheet music
            </span>
            <button
              className="chords"
              aria-pressed={chords}
              disabled={!ready}
              onClick={() => configure(() => setChords(!chords), true)}
            >
              {chords ? <Check size={16} /> : <span>C7</span>} Chords
            </button>
            <button
              className="names"
              aria-pressed={names}
              disabled={!ready}
              onClick={() => configure(() => setNames(!names), true)}
            >
              {names ? <Check size={16} /> : <span>Aa</span>} Note names
            </button>
            <a
              className="save"
              href={song.url}
              download={song.path.split("/")[1]}
              title="Download MusicXML"
              aria-label="Download MusicXML"
            >
              <Download size={17} /> <span>MusicXML</span>
            </a>
          </div>
          <div className="paper">
            {error && (
              <p role="alert">
                {error} <button onClick={() => location.reload()}>Retry</button>
              </p>
            )}
            <div aria-busy={!ready && !error} style={{ visibility: ready ? "visible" : "hidden" }}>
              <PepperScore
                paintTransition="none"
                audio={false}
                partRoles={roles}
                onPlaybackEvents={roles ? setSchedule : undefined}
                playbackFollow={playbackFollow}
                clock={player?.clock}
                onSeek={player?.seek}
                chrome="minimal"
                settings={settings}
                skin={skin}
                musicXml={xml}
                assetBaseUrl={new URL(".", document.baseURI).href}
                ariaLabel={song.title}
                onReady={(info) => {
                  // Ignore a draw finishing after a rapid selection. The two
                  // Three Blind Mice editions share a title but differ in length.
                  if (!data || info.measures !== data.bars ||
                      (data.title && info.title !== data.title)) return;
                  finishDraw();
                }}
                onRender={redrawing ? finishDraw : undefined}
                onError={(err) => setError(err.message)}
              />
            </div>
          </div>
        </section>
      </div>
      <footer>
        <div className="timeline">
          <span>{clock(time)}</span>
          <input
            aria-label="Playback position"
            type="range"
            min="0"
            max={duration || 1}
            step=".01"
            value={Math.min(time, duration)}
            disabled={!ready}
            style={{ "--progress": (time / (duration || 1)) * 100 + "%" }}
            onChange={(e) => {
              const t = Number(e.target.value);
              player.seek(t);
            }}
          />
          <span>{clock(duration)}</span>
        </div>
        <div className="transport">
          <label className="speed">
            <Timer size={17} />
            {bpm} BPM <ChevronDown size={14} />
            <select
              value={speed}
              aria-label="Playback speed"
              onChange={(e) => configure(() => setSpeed(+e.target.value))}
              disabled={!ready}
            >
              {[0.5, 0.75, 1, 1.25, 1.5].map((s) => (
                <option key={s} value={s}>
                  {s}× · {Math.round(s * baseTempo)} BPM
                </option>
              ))}
            </select>
          </label>
          <div className="buttons">
            <button
              title="Previous melody"
              disabled={!previous}
              onClick={() => select(previous, playing)}
            >
              <SkipBack />
            </button>
            <button
              title={playing ? "Stop" : "Play"}
              className="play"
              disabled={!ready}
              onClick={toggle}
            >
              {playing ? <Square /> : <Play />}
            </button>
            <button
              title="Next melody"
              disabled={!next}
              onClick={() => select(next, playing)}
            >
              <SkipForward />
            </button>
          </div>
          <button
            role="switch"
            aria-checked={auto}
            onClick={() => setAuto(!auto)}
          >
            Autoplay <span className="switch" />
          </button>
        </div>
        {roles && (
          <div className="backing" role="group" aria-label="Accompaniment">
            {["chords", "bass"].map(track => (
              <button key={track} role="switch" aria-checked={mix[track]}
                onClick={() => setMix(m => ({ ...m, [track]: !m[track] }))}>
                {track === "chords" ? "Piano chords" : "Bass"} <span className="switch" />
              </button>
            ))}
          </div>
        )}
        <Feedback key={song.path} comments={comments} song={song} />
      </footer>
    </main>
  );
}

export function App({ comments, library, Feedback }) {
  const { order, move, status } = library;
  const positions = useMemo(() => new Map(order.map((id, i) => [id-1, i])), [order]);
  const [speed, setSpeed] = useState(1);
  const [names, setNames] = useState(false);
  const [chords, setChords] = useState(true);

  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(false);
  const [current, setCurrent] = useState({ song: initial, play: false });
  const active = useRef(null);
  const opening = useRef(!location.hash);
  useEffect(() => {
    if (!opening.current || status.startsWith("Loading")) return;
    opening.current = false;
    if (!location.hash) setCurrent({song:songs[order[0]-1],play:false});
  }, [order, status]);
  const list = useMemo(
    () =>
      order.map(id => songs[id-1]).filter(
        (s) =>
          (!group || s.group === group) &&
          clean(
            number(positions.get(s.id)) + " " + s.title + " " + s.credit + " " + s.key,
          ).includes(clean(query.trim())),
      ),
    [query, group, order, positions],
  );
  const pos = list.indexOf(songs[current.song.id]);
  function select(song, play = false) {
    setOpen(false);
    if (song === current.song) return;
    history.replaceState(null, "", "#" + hash(song));
    setCurrent({ song, play });
  }
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [current, open, status === "Loading order…"]);
  return (
    <>
      <header>
        <button
          className="browse"
          onClick={() => setOpen(!open)}
          aria-label="Browse melodies"
        >
          {open ? <X /> : <ListMusic />}
        </button>
        <div className="logo">
          <Music size={22} />
        </div>
        Melody Book
        <a href={archive} download="100-melodies.zip">
          <Download size={17} /> {library.review ? "Scores ZIP" : "Download all"}
        </a>
      </header>
      {open && (
        <button
          aria-label="Close library"
          className="backdrop"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className={open ? "open" : ""}>
        <div className="filter">
          <div className="library">
            Library <span>{list.length}</span>
            {library.review ? <span className="review-label">Team review</span> : <ExportCatalog order={order} />}
          </div>
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              placeholder="Search melodies…"
              aria-label="Search melodies"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="group">
            {group || "All collections"} <ChevronDown size={16} />
            <select
              value={group}
              aria-label="Collection"
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">All collections</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="order-status" role="status">
          {query || group ? "Clear filters to reorder" : status || "Drag handles to reorder"}
          {library.undo && <button className="undo-move" onClick={library.undo}>Undo move</button>}
        </div>
        <SortList move={move} disabled={Boolean(query || group || status.includes("Reload") || status.startsWith("Loading"))}>
          {list.map((s) => (
            <div className="song-row" key={s.id}>
            <button
              ref={s.id === current.song.id ? active : null}
              aria-current={s.id === current.song.id}
              onClick={() => select(s)}
            >
              <span>{number(positions.get(s.id))}</span>
              <div>
                {s.title}
                <small>
                  {(comments.notes[s.path]?.trim() ||
                    comments.notes[alternates.get(s.id)?.path]?.trim()) && (
                    <MessageSquareText
                      className="has-note"
                      aria-label="Has comments"
                      size={13}
                    />
                  )}
                  {s.key} · {s.meter}
                  {alternates.has(s.id) && " · 6/8"}
                </small>
              </div>
              {s.id === current.song.id && <AudioLines size={16} />}
            </button>
            {!query && !group && !status.includes("Reload") && !status.startsWith("Loading") &&
              <Handle song={s} index={positions.get(s.id)} move={move} />}
            </div>
          ))}
          {!list.length && (
            <p>
              No melodies found.{" "}
              <button
                onClick={() => {
                  setQuery("");
                  setGroup("");
                }}
              >
                Clear filters
              </button>
            </p>
          )}
        </SortList>
        <div className="brand">
          <Music2 size={15} /> Powered by PepperScore
        </div>
      </aside>
      <Reader
        Feedback={Feedback}
        position={positions.get(current.song.id)}
        comments={comments}
        speed={speed}
        setSpeed={setSpeed}
        names={names}
        setNames={setNames}
        chords={chords}
        setChords={setChords}
        song={current.song}
        previous={list[pos - 1]}
        next={list[pos + 1]}
        auto={auto}
        setAuto={setAuto}
        startPlaying={current.play}
        select={select}
      />
    </>
  );
}

