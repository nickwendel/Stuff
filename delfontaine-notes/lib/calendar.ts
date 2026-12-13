import type { ExtractedDate, Note } from "./types";

const compact = (date: string, time?: string | null) =>
  date.replaceAll("-", "") + (time ? `T${time.replace(":", "")}00` : "");

function nextDay(date: string) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function addHour(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(h + 1, 23)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * A link that opens Google Calendar with the event filled in, ready to save.
 * Saving events automatically comes with the Google sign-in phase.
 */
export function googleCalendarLink(item: ExtractedDate, note: Pick<Note, "title" | "summary">) {
  const dates = item.start_time
    ? `${compact(item.date, item.start_time)}/${compact(item.date, item.end_time ?? addHour(item.start_time))}`
    : `${compact(item.date)}/${compact(nextDay(item.date))}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: item.title,
    dates,
    details: `From your note "${note.title}": ${item.source_text}\n\n${note.summary}`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
