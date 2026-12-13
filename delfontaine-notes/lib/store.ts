"use client";

import { createStore, del, get, set, values } from "idb-keyval";
import type { Note } from "./types";

// Notes live in this device's browser storage (IndexedDB). Syncing across
// devices comes with the Google sign-in phase.
const store = typeof window !== "undefined" ? createStore("delfontaine-notes", "notes") : undefined;

export async function listNotes(): Promise<Note[]> {
  const all = (await values<Note>(store)) ?? [];
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const getNote = (id: string) => get<Note>(id, store);

export async function saveNote(note: Note) {
  await set(note.id, { ...note, updatedAt: new Date().toISOString() }, store);
}

export const deleteNote = (id: string) => del(id, store);

export async function listTopics(): Promise<string[]> {
  const notes = await listNotes();
  return [...new Set(notes.map((n) => n.topic))].sort();
}
