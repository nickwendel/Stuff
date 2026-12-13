"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { listNotes } from "@/lib/store";
import type { Note } from "@/lib/types";
import { formatDay } from "@/lib/format";

const ALL = "__all__";

export default function Library() {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [topic, setTopic] = useState(ALL);
  const [query, setQuery] = useState("");

  useEffect(() => {
    listNotes().then(setNotes);
  }, []);

  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of notes ?? []) counts.set(n.topic, (counts.get(n.topic) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [notes]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (notes ?? []).filter(
      (n) =>
        (topic === ALL || n.topic === topic) &&
        (!q ||
          [n.title, n.summary, n.transcript, n.topic, ...n.tags, ...n.people].join(" ").toLowerCase().includes(q))
    );
  }, [notes, topic, query]);

  if (notes === null) return <div className="spinner" aria-label="Loading" />;

  if (notes.length === 0) {
    return (
      <div className="drop">
        <h1>No notes yet</h1>
        <p className="muted">Snap a photo of a page of handwritten notes and it will be transcribed and filed by topic.</p>
        <Link href="/add" className="btn btn-primary">
          Add your first notes
        </Link>
      </div>
    );
  }

  return (
    <div className="library">
      <nav className="topics" aria-label="Topics">
        <button className="topic" aria-pressed={topic === ALL} onClick={() => setTopic(ALL)}>
          <span>All notes</span>
          <span className="muted">{notes.length}</span>
        </button>
        {topics.map(([name, count]) => (
          <button key={name} className="topic" aria-pressed={topic === name} onClick={() => setTopic(name)}>
            <span>{name}</span>
            <span className="muted">{count}</span>
          </button>
        ))}
      </nav>

      <section>
        <input
          type="search"
          placeholder="Search notes, people, tags…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ marginBottom: 14 }}
        />
        {shown.length === 0 && <p className="muted">Nothing matches.</p>}
        <div className="notes-grid">
          {shown.map((n) => (
            <Link key={n.id} href={`/note/${n.id}`} className="card note-card">
              <span className="muted small">
                {formatDay(n.createdAt)} · {n.topic}
              </span>
              <h3>{n.title}</h3>
              <p className="muted small">{n.summary}</p>
              {n.dates.length > 0 && (
                <span className="small">
                  📅 {n.dates.length} date{n.dates.length > 1 ? "s" : ""} found
                </span>
              )}
              <div className="chips">
                {n.tags.slice(0, 4).map((t) => (
                  <span key={t} className="chip">
                    {t}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
