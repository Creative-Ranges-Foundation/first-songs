import React, { useEffect, useRef, useState } from "react";
import Sortable from "sortablejs";
import { GripVertical, FileJson } from "lucide-react";
import catalog from "./catalog.json";

const original = catalog.songs.map((song) => song.id);
const key = "melody-book-order";
const valid = (ids) =>
  Array.isArray(ids) &&
  ids.length === original.length &&
  new Set(ids).size === ids.length &&
  ids.every((id) => original.includes(id));

export function useOrder() {
  const [order, setOrder] = useState(original);
  const [status, setStatus] = useState("Loading order…");
  const local = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    async function load() {
      if (pending.current) return;
      try {
        const response = await fetch("/api/order", { cache: "no-store" });
        local.current =
          response.status === 404 ||
          response.headers.get("content-type")?.includes("text/html");
        const ids = local.current
          ? (JSON.parse(localStorage.getItem(key) || "null") ?? original)
          : await response.json();
        if (!valid(ids)) throw Error();
        if (pending.current) return;
        setOrder((old) => (old.every((id, i) => id === ids[i]) ? old : ids));
        setStatus(local.current ? "Order on this device" : "");
      } catch {
        setStatus("Order unavailable · Reload");
      }
    }
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  async function move(from, to) {
    if (
      pending.current ||
      from === to ||
      from < 0 ||
      to < 0 ||
      to >= order.length
    )
      return;
    const ids = order.slice();
    ids.splice(to, 0, ...ids.splice(from, 1));
    pending.current = true;
    setOrder(ids);
    setStatus("Saving order…");
    try {
      if (local.current) localStorage.setItem(key, JSON.stringify(ids));
      else {
        const response = await fetch("/api/order", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order: ids, previous: order }),
        });
        if (!response.ok)
          throw Error(response.status === 409 ? "Order changed · Reload" : "");
      }
      setStatus(local.current ? "Saved on this device" : "Order saved");
    } catch (error) {
      setOrder(order);
      setStatus(
        error.message?.includes("Reload")
          ? error.message
          : "Not saved · Reload",
      );
    } finally {
      pending.current = false;
    }
  }
  return { order, move, status };
}

export function SortList({ children, move, disabled }) {
  const ref = useRef(null);
  const handler = useRef(move);
  handler.current = move;
  useEffect(() => {
    if (disabled) return;
    const sorter = Sortable.create(ref.current, {
      handle: ".grip",
      draggable: ".song-row",
      animation: 160,
      ghostClass: "moving",
      forceFallback: true,
      fallbackOnBody: true,
      scrollSensitivity: 55,
      scrollSpeed: 16,
      fallbackTolerance: 4,
      onEnd({ item, oldIndex, newIndex, from }) {
        if (oldIndex === newIndex) return;
        // Restore React's DOM before applying the new state.
        item.remove();
        from.insertBefore(item, from.children[oldIndex] ?? null);
        handler.current(oldIndex, newIndex);
      },
    });
    return () => sorter.destroy();
  }, [disabled]);
  return <nav ref={ref}>{children}</nav>;
}

export function Handle({ song, index, move }) {
  return (
    <button
      className="grip"
      aria-label={"Move " + song.title}
      title="Drag to move, or use ↑ ↓ Home End"
      onKeyDown={(e) => {
        const to = {
          ArrowUp: index - 1,
          ArrowDown: index + 1,
          Home: 0,
          End: original.length - 1,
        }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        const handle = e.currentTarget;
        move(index, to);
        requestAnimationFrame(() =>
          handle.scrollIntoView({ block: "nearest" }),
        );
      }}
    >
      <GripVertical size={17} />
    </button>
  );
}

export function ExportCatalog({ order }) {
  function download() {
    const songs = order.map((id, i) => ({
      ...catalog.songs[id - 1],
      position: i + 1,
    }));
    const blob = new Blob([JSON.stringify({ ...catalog, songs }, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "melody-book.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <button
      className="json-download"
      onClick={download}
      title="Download all 100 songs in library order"
    >
      <FileJson size={16} /> JSON
    </button>
  );
}

export function References({ id }) {
  const { work, composers, examples, searches } = catalog.songs[id - 1];
  const link = (title, url) =>
    url && (
      <a key={title} target="_blank" rel="noopener noreferrer" href={url}>
        {title}
      </a>
    );
  return (
    <details className="references" key={id}>
      <summary>About &amp; listen</summary>
      <div>
        {link("MusicBrainz", work.musicbrainz)}
        {link("MusicBrainz recording", work.recording?.url)}
        {link("Wikidata", work.wikidata)}
        {link("Wikipedia", work.wikipedia)}
      </div>
      {composers.map((c) => (
        <div key={c.name}>
          <strong>{c.name}</strong> {c.description}{" "}
          {link("Biography", c.wikipedia)}
          {link("Wikidata", c.wikidata)}
          {link("MusicBrainz", c.musicbrainz)}
        </div>
      ))}
      {examples.length > 0 && (
        <strong className="example-title">
          Recordings linked by MusicBrainz
        </strong>
      )}
      {examples.map((x) => (
        <div key={x.service}>
          {link(x.service, x.url)} {x.artist} — {x.title}{" "}
          {link("Recording", x.musicbrainz)}
        </div>
      ))}
      {Object.keys(searches).length > 0 && (
        <div>
          Search{" "}
          {Object.entries(searches).map(([name, url]) => link(name, url))}
        </div>
      )}
    </details>
  );
}
