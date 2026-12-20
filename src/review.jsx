import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Download, MessageSquareText } from "lucide-react";
import { App, editions } from "../src.jsx";

const root = document.getElementById("root");
const original = JSON.parse(root.dataset.order);
const songs = editions.filter((song) => !song.alternate);
const key = "melody-review-v1:" + location.pathname.replace(/index\.html$/, "");
const empty = { notes: {}, reviewer: "", moves: [] };

function reorder(ids, from, to) {
  const next = ids.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (!saved) return empty;
    // Moves are relative to the order the reviewer actually received.
    return { ...saved, moves: saved.original?.join() === original.join() ? saved.moves : [] };
  } catch {
    return empty;
  }
}

function Review() {
  const [draft, setDraft] = useState(restore);
  const [failed, setFailed] = useState(false);
  const { notes, moves, reviewer } = draft;
  const order = moves.reduce((ids, { from, to }) => reorder(ids, from - 1, to - 1), original);
  const changed = order.some((id, i) => id !== original[i]);
  function save(patch) {
    const next = { ...draft, ...patch, original };
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  function move(from, to) {
    if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return;
    const id = order[from];
    save({ moves: [...moves, { id, title: songs[id - 1].title, from: from + 1, to: to + 1 }] });
  }
  const changes = editions.filter(s => notes[s.path]?.trim()).map(s => ({
    id: s.id + 1,
    title: s.title,
    meter: s.meter,
    file: s.path,
    changes: notes[s.path].trim(),
  }));
  function download() {
    const review = {
      schemaVersion: 1,
      reviewer: reviewer.trim(),
      exportedAt: new Date().toISOString(),
      changes,
      reordering: changed ? { originalOrder: original, suggestedOrder: order, moves } : null,
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(review, null, 2)], {
      type: "application/json",
    }));
    const name = reviewer.trim().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 48);
    link.download = ["melody-feedback", name, review.exportedAt.slice(0, 10)].filter(Boolean).join("-") + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const library = {
    review: true, order, move,
    status: changed ? "Order suggested" : "Drag handles to suggest an order",
    undo: moves.length ? () => save({ moves: moves.slice(0, -1) }) : null,
  };
  const comments = { notes, save, reviewer, failed, count: changes.length, changed, download };
  return <App comments={comments} library={library} Feedback={Changes} />;
}

function Changes({ comments, song }) {
  const { notes, save, reviewer, failed, count, changed, download } = comments;
  return (
    <section className="feedback team-feedback">
      <div>
        <label htmlFor="comment"><MessageSquareText size={16} /> Changes</label>
        <input aria-label="Reviewer name" placeholder="Your name (optional)" maxLength={80}
          value={reviewer} onChange={e => save({ reviewer: e.target.value })} />
      </div>
      <textarea id="comment" rows={2} maxLength={6000}
        placeholder="Which bar or beat would you change?"
        value={notes[song.path] || ""}
        onChange={e => save({ notes: { ...notes, [song.path]: e.target.value } })} />
      <div className="apply-row">
        <span role="status">
          {failed ? "Storage unavailable. Download before leaving." :
            count || changed ? [count && (count + (count === 1 ? " score" : " scores")), changed && "new order"].filter(Boolean).join(" + ") + " saved here." :
            "Notes and order save in this browser."}
          {" "}Email the JSON as an attachment.
        </span>
        <button className="apply-comments" disabled={!count && !changed} onClick={download}>
          <Download size={16} /> Download JSON
        </button>
      </div>
    </section>
  );
}

createRoot(root).render(<Review />);
