export type ExtractedDate = {
  /** What happens, e.g. "Budget review with Sam" */
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM (24h) or null when no time was written */
  start_time: string | null;
  end_time: string | null;
  /** The words on the page this came from */
  source_text: string;
};

export type Transcription = {
  title: string;
  topic: string;
  tags: string[];
  summary: string;
  transcript: string;
  action_items: string[];
  dates: ExtractedDate[];
  people: string[];
};

export type Note = Transcription & {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Downscaled JPEG data URLs of the original pages */
  images: string[];
};
