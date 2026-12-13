"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { shrinkImage } from "@/lib/image";
import { listTopics, saveNote } from "@/lib/store";
import { localToday } from "@/lib/format";
import type { Transcription } from "@/lib/types";

const MAX_PAGES = 8;

export default function AddNotes() {
  const router = useRouter();
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [pages, setPages] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "preparing" | "reading">("");
  const [error, setError] = useState("");

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    setBusy("preparing");
    try {
      const shrunk = await Promise.all([...files].filter((f) => f.type.startsWith("image/")).map(shrinkImage));
      setPages((prev) => [...prev, ...shrunk].slice(0, MAX_PAGES));
      if (pages.length + shrunk.length > MAX_PAGES) setError(`Up to ${MAX_PAGES} pages per note.`);
    } catch {
      setError("One of those photos couldn't be opened. Try a JPEG or PNG.");
    } finally {
      setBusy("");
      if (cameraRef.current) cameraRef.current.value = "";
      if (libraryRef.current) libraryRef.current.value = "";
    }
  }

  async function transcribe() {
    setError("");
    setBusy("reading");
    try {
      const res = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          images: pages,
          topics: await listTopics(),
          today: localToday(),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const body = await res.json().catch(() => ({ error: "Something went wrong. Try again." }));
      if (!res.ok) throw new Error(body.error ?? "Something went wrong. Try again.");
      const t = body as Transcription;
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      await saveNote({ ...t, id, images: pages, createdAt: now, updatedAt: now });
      router.push(`/note/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy("");
    }
  }

  return (
    <div style={{ maxWidth: 720, margin: "0 auto" }}>
      <h1>Add notes</h1>
      <p className="muted">Take a photo of each page. Several pages become one note.</p>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addFiles(e.target.files)} />
      <input ref={libraryRef} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />

      {pages.length === 0 ? (
        <div className="drop">
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn btn-primary" onClick={() => cameraRef.current?.click()} disabled={!!busy}>
              📷 Take photo
            </button>
            <button className="btn" onClick={() => libraryRef.current?.click()} disabled={!!busy}>
              Choose photos or scans
            </button>
          </div>
          {busy === "preparing" && <div className="spinner" />}
        </div>
      ) : (
        <>
          <div className="thumbs">
            {pages.map((src, i) => (
              <div key={i} className="thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`Page ${i + 1}`} />
                {!busy && (
                  <button aria-label={`Remove page ${i + 1}`} onClick={() => setPages(pages.filter((_, j) => j !== i))}>
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="row">
            <button className="btn" onClick={() => cameraRef.current?.click()} disabled={!!busy || pages.length >= MAX_PAGES}>
              📷 Add page
            </button>
            <button className="btn" onClick={() => libraryRef.current?.click()} disabled={!!busy || pages.length >= MAX_PAGES}>
              Add from library
            </button>
            <button className="btn btn-primary" onClick={transcribe} disabled={!!busy}>
              {busy === "reading" ? "Reading your handwriting…" : `Transcribe ${pages.length} page${pages.length > 1 ? "s" : ""}`}
            </button>
            {busy && <div className="spinner" />}
          </div>
          {busy === "reading" && <p className="muted small">This usually takes 15 to 40 seconds.</p>}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
