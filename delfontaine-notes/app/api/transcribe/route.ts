import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { TranscriptionSchema } from "@/lib/schema";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_PAGES = 8;

const RequestSchema = z.object({
  images: z
    .array(z.string().regex(/^data:image\/(jpeg|png|webp|gif);base64,/))
    .min(1)
    .max(MAX_PAGES),
  topics: z.array(z.string()).max(200).default([]),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeZone: z.string().max(64).default("UTC"),
});

const SYSTEM = `You transcribe photos of handwritten notes for one person and file them.

Transcribe every page in order, faithfully, without correcting the writer's wording. Use Markdown to mirror the structure on the page (headings, bullet lists, numbered lists, underlines as bold). Mark words you cannot read as [illegible] rather than guessing wildly. Ignore printed ruling, page numbers and doodles.

File the note under one broad topic. Prefer one of the writer's existing topics when it fits; only create a new topic when none do. Topics are short (1-3 words) and broad enough to collect many notes, e.g. "Work Meetings", "Clients", "Home", "Ideas".

Find every date, deadline, meeting or appointment. Resolve relative dates ("next Tuesday", "tomorrow", "3/4") against today's date and assume US month/day order. Leave times null when none were written.`;

type ImageMedia = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json(
      { error: "The app has no Claude API key yet. Add ANTHROPIC_API_KEY to its settings." },
      { status: 500 }
    );
  }

  const parsedBody = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsedBody.success) {
    return Response.json({ error: "That upload didn't look right. Try the photos again." }, { status: 400 });
  }
  const { images, topics, today, timeZone } = parsedBody.data;

  const imageBlocks = images.map((dataUrl) => {
    const [header, data] = dataUrl.split(",", 2);
    const media_type = header.slice(5, header.indexOf(";")) as ImageMedia;
    return { type: "image" as const, source: { type: "base64" as const, media_type, data } };
  });

  const client = new Anthropic();

  try {
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      // If the main model declines a request, the API retries it on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(TranscriptionSchema) },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            ...imageBlocks,
            {
              type: "text",
              text: [
                `Today is ${today} (time zone ${timeZone}).`,
                `Existing topics: ${topics.length ? topics.join(", ") : "none yet"}.`,
                `There ${images.length === 1 ? "is 1 page" : `are ${images.length} pages`} above. Transcribe and file them as one note.`,
              ].join("\n"),
            },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return Response.json(
        { error: "Claude couldn't read these pages. Try a clearer, closer photo." },
        { status: 422 }
      );
    }
    return Response.json(response.parsed_output);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: "The Claude API key was rejected. Check ANTHROPIC_API_KEY." }, { status: 500 });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "Too many requests right now. Wait a minute and try again." }, { status: 429 });
    }
    if (err instanceof Anthropic.APIError) {
      console.error("Claude API error", err.status, err.message);
      return Response.json({ error: "Transcription failed. Please try again." }, { status: 502 });
    }
    throw err;
  }
}
