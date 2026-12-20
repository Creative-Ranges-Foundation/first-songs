import React, { useEffect, useRef, useState } from "react";
import { MessageSquareText, Download, ArrowRight } from "lucide-react";

export function useComments() {
  const [notes, setNotes] = useState({});
  const [status, setStatus] = useState({});
  const [applied, setApplied] = useState({});
  const [queued, setQueued] = useState({});
  const [mode, setMode] = useState("loading");
  const pending = useRef(new Map());
  const saving = useRef(new Set());

  useEffect(() => {
    fetch("/api/comments", { cache: "no-store" })
      .then(async (response) => {
        if (
          !import.meta.env.DEV &&
          (response.status === 404 ||
            response.headers.get("content-type")?.includes("text/html"))
        ) {
          setNotes(JSON.parse(localStorage.getItem("melody-comments") || "{}"));
          setMode("browser");
          return;
        }
        if (!response.ok) throw Error();
        const result = await response.json();
        setNotes(result.notes);
        setQueued(result.queued);
        setApplied(result.applied);
        setMode("workspace");
      })
      .catch(() => setMode("error"));
  }, []);

  // Refresh review status independently so a draft being typed is never replaced.
  useEffect(() => {
    if (mode !== "workspace") return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/comments", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const result = await response.json();
        setQueued(result.queued);
        setApplied(result.applied);
      } catch {
        /* Keep the last known status while the local server restarts. */
      }
    }
    window.addEventListener("focus", refresh);
    const timer = Object.values(queued).some(Boolean)
      ? setTimeout(refresh, 8000)
      : null;
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [mode, queued]);

  function mark(file, value) {
    setStatus((prev) => ({ ...prev, [file]: value }));
  }
  async function flush(file) {
    const entry = pending.current.get(file);
    if (!entry || saving.current.has(file)) return;
    clearTimeout(entry.timer);
    saving.current.add(file);
    try {
      const response = await fetch("/api/comments", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, text: entry.text }),
        keepalive: true,
      });
      if (!response.ok) throw Error();
      if (pending.current.get(file) === entry) {
        pending.current.delete(file);
        mark(file, "Saved to workspace");
      }
    } catch {
      mark(file, "Unsaved");
    } finally {
      saving.current.delete(file);
      if (pending.current.has(file) && pending.current.get(file) !== entry)
        flush(file);
    }
  }
  useEffect(() => {
    const saveAll = () => {
      for (const file of pending.current.keys()) flush(file);
    };
    window.addEventListener("pagehide", saveAll);
    return () => window.removeEventListener("pagehide", saveAll);
  }, []);
  function edit(file, text) {
    const updated = { ...notes, [file]: text };
    setNotes(updated);
    if (mode === "browser") {
      try {
        localStorage.setItem("melody-comments", JSON.stringify(updated));
        mark(file, "Saved in browser");
      } catch {
        mark(file, "Unsaved");
      }
      return;
    }
    mark(file, "Saving…");
    clearTimeout(pending.current.get(file)?.timer);
    pending.current.set(file, {
      text,
      timer: setTimeout(() => flush(file), 350),
    });
  }
  async function queue(file, text) {
    const response = await fetch("/api/comments", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file, text, queue: true }),
    });
    if (!response.ok) throw Error();
    setQueued((prev) => ({ ...prev, [file]: text }));
  }
  return { notes, mode, status, edit, flush, queue, queued, applied };
}

export function Feedback({ comments, song }) {
  const { notes, mode, status, edit, flush } = comments;
  const file = song.path;
  const text = notes[file] || "";
  const [action, setAction] = useState("");
  const queued = comments.queued[file];
  const ready = !!queued && queued === text;
  const completed = !!text && !queued && comments.applied[file] === text;
  const browser = mode === "browser";
  const request = `Please apply my comments to ${file} and update the MusicXML and ZIP.\n\n${text.trim()}`;
  async function submit(remove = false) {
    setAction("busy");
    try {
      if (browser) {
        await navigator.clipboard.writeText(request);
        setAction("copied");
      } else {
        await comments.queue(file, remove ? "" : text);
        setAction("");
      }
    } catch {
      setAction(browser ? "manual" : "failed");
    }
  }
  const message =
    status[file] ||
    (mode === "error"
      ? "Couldn’t load comments"
      : mode === "loading"
        ? "Loading…"
        : mode === "browser"
          ? "Browser only"
          : text
            ? "Saved to workspace"
            : "Autosaves to workspace");
  function download() {
    const content = Object.entries(notes)
      .filter(([, value]) => value.trim())
      .sort()
      .map(([path, value]) => path + "\n" + value)
      .join("\n\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([content], { type: "text/plain" }),
    );
    link.download = "melody-comments.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <section className="feedback">
      <div>
        <label htmlFor="comment">
          <MessageSquareText size={16} />
          Comments
        </label>
        <span role="status">{message}</span>
        {message === "Unsaved" && (
          <button onClick={() => edit(file, text)}>Retry</button>
        )}
        <button
          onClick={download}
          disabled={!Object.values(notes).some((v) => v.trim())}
          title="Download all comments"
          aria-label="Download all comments"
        >
          <Download size={15} /> <span>All comments</span>
        </button>
      </div>
      <textarea
        id="comment"
        rows={2}
        maxLength={6000}
        placeholder="What should change in this melody?"
        value={text}
        disabled={mode === "loading" || mode === "error"}
        onChange={(e) => {
          setAction("");
          edit(file, e.target.value);
        }}
        onBlur={() => flush(file)}
      />
      <div className="apply-row">
        <span role="status" id="apply-hint">
          {action === "failed"
            ? "Couldn’t queue this edit. Try again."
            : action === "copied"
              ? "Copied. Paste the request into chat."
              : action === "manual"
                ? "Copy the request below into chat."
                : browser
                  ? "Copy this edit request for chat."
                  : ready
                    ? "Queued locally. Send “Go” in chat to start implementation."
                    : queued
                      ? "Earlier version queued. Queue your revision to replace it."
                      : completed
                        ? "Applied to this score. Edit the comment to request another change."
                        : "Queue this edit, then send “Go” in chat."}
        </span>
        {queued && (
          <button disabled={action === "busy"} onClick={() => submit(true)}>
            Undo queue
          </button>
        )}
        {!ready && !completed && (
          <button
            className="apply-comments"
            disabled={!text.trim() || action === "busy"}
            aria-describedby="apply-hint"
            onClick={() => submit()}
          >
            {browser ? "Copy request" : "Queue edit"} <ArrowRight size={16} />
          </button>
        )}
      </div>
      {action === "manual" && (
        <textarea
          readOnly
          aria-label="Edit request"
          value={request}
          onFocus={(e) => e.target.select()}
        />
      )}
    </section>
  );
}
