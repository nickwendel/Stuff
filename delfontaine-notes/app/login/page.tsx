"use client";

import { useState } from "react";

export default function Login() {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    if (res.ok) window.location.href = "/";
    else setError((await res.json().catch(() => ({}))).error ?? "That didn't work.");
  }

  return (
    <form onSubmit={submit} className="card" style={{ maxWidth: 380, margin: "40px auto", display: "grid", gap: 12 }}>
      <h1>Unlock</h1>
      <p className="muted small">Enter your passcode. This device will stay unlocked.</p>
      <input type="password" autoFocus value={passcode} onChange={(e) => setPasscode(e.target.value)} />
      <button className="btn btn-primary">Open notes</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
