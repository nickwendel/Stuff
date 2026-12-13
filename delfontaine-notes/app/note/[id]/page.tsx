"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { deleteNote, getNote, listTopics, saveNote } from "@/lib/store";
import { formatDay, formatTime } from "@/lib/format";
import { googleCalendarLink } from "@/lib/calendar";
import type { Note } from "@/lib/types";

const NEW_TOPIC = "__new__";

export default function NotePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [note, setNote] = useState<Note | null | undefined>(undefined);
  const [topics, setTopics] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    getNote(id).then((n) => setNote(n ?? null));
    listTopics().then(setTopics);
  }, [id]);

  if (note === undefined) return <div className="spinner" aria-label="Loading" />;
  if (note === null)
    return (
      <p>
        That note isn&apos;t on this device. <Link href="/">Back to all notes</Link>
      </p>
    );

  async function update(changes: Partial<Note>) {
    const next = { ...note!, ...changes };
    setNote(next);
    await saveNote(next);
  }

  function changeTopic(value: string) {
    if (value === NEW_TOPIC) {
      const name = window.prompt("New topic name")?.trim();
      if (!name) return;
      setTopics((t) => [...new Set([...t, name])].sort());
      update({ topic: name });
    } else {
      update({ topic: value });
    }
  }

  async function remove() {
    await deleteNote(note!.id);
    router.push("/");
  }

  return (
    <article>
      <p className="muted small">
        <Link href="/">All notes</Link> · {formatDay(note.createdAt)}
      </p>
      <h1>{note.title}</h1>
      <div className="row" style={{ marginBottom: 12 }}>
        <label className="small muted" htmlFor="topic">
          Topic
        </label>
        <select id="topic" value={note.topic} onChange={(e) => changeTopic(e.target.value)} style={{ width: "auto" }}>
          {[...new Set([...topics, note.topic])].sort().map((t) => (
            <option key={t}>{t}</option>
          ))}
          <option value={NEW_TOPIC}>+ New topic…</option>
        </select>
        <div className="chips">
          {note.tags.map((t) => (
            <span key={t} className="chip">
              {t}
            </span>
          ))}
        </div>
      </div>
      <p className="muted">{note.summary}</p>

      <div className="detail">
        <div>
          {note.dates.length > 0 && (
            <section className="card" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0 }}>Dates and meetings</h2>
              {note.dates.map((d, i) => (
                <div key={i} className="date-item">
                  <div className="date-when">
                    {formatDay(d.date)}
                    <div className="muted small">
                      {d.start_time ? `${formatTime(d.start_time)}${d.end_time ? `–${formatTime(d.end_time)}` : ""}` : "All day"}
                    </div>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div>{d.title}</div>
                    <div className="muted small">“{d.source_text}”</div>
                    <a className="small" href={googleCalendarLink(d, note)} target="_blank" rel="noreferrer">
                      Add to Google Calendar
                    </a>
                  </div>
                </div>
              ))}
            </section>
          )}

          {note.action_items.length > 0 && (
            <section className="card" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0 }}>To-dos</h2>
              <ul className="list">
                {note.action_items.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>Transcript</h2>
              {editing ? (
                <div className="row">
                  <button className="btn" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      await update({ transcript: draft });
                      setEditing(false);
                    }}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <button
                  className="btn"
                  onClick={() => {
                    setDraft(note.transcript);
                    setEditing(true);
                  }}
                >
                  Edit
                </button>
              )}
            </div>
            {editing ? (
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} style={{ marginTop: 12 }} />
            ) : (
              <div className="transcript">
                <ReactMarkdown>{note.transcript}</ReactMarkdown>
              </div>
            )}
          </section>

          {note.people.length > 0 && (
            <p className="small muted">People mentioned: {note.people.join(", ")}</p>
          )}

          <div className="row" style={{ marginTop: 24 }}>
            {confirmDelete ? (
              <>
                <span>Delete this note for good?</span>
                <button className="btn btn-danger" onClick={remove}>
                  Yes, delete
                </button>
                <button className="btn" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
                Delete note
              </button>
            )}
          </div>
        </div>

        <details open className="pages">
          <summary>Original pages ({note.images.length})</summary>
          <div className="pages">
            {note.images.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={src} alt={`Page ${i + 1} of the original note`} />
            ))}
          </div>
        </details>
      </div>
    </article>
  );
}
