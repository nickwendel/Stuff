import { z } from "zod";

export const TranscriptionSchema = z.object({
  title: z.string().describe("Short title for the note, 3-8 words"),
  topic: z
    .string()
    .describe(
      "One broad topic folder for this note. Reuse an existing topic when it fits; otherwise create a short new one (1-3 words, Title Case)."
    ),
  tags: z.array(z.string()).describe("2-6 lowercase keywords"),
  summary: z.string().describe("One or two sentences summarising the note"),
  transcript: z
    .string()
    .describe(
      "Faithful transcription of all handwriting, in Markdown. Keep the writer's wording, lists and headings. Mark unreadable words as [illegible]."
    ),
  action_items: z.array(z.string()).describe("To-dos or follow-ups written in the note"),
  dates: z
    .array(
      z.object({
        title: z.string().describe("What is happening, suitable as a calendar event title"),
        date: z.string().describe("YYYY-MM-DD, resolved against today's date"),
        start_time: z.string().nullable().describe("HH:MM 24h, or null if no time was written"),
        end_time: z.string().nullable().describe("HH:MM 24h, or null"),
        source_text: z.string().describe("The exact words in the note this came from"),
      })
    )
    .describe("Every meeting, deadline, appointment or dated event mentioned"),
  people: z.array(z.string()).describe("Names of people mentioned"),
});
