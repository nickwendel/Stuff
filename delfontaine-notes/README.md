# Delfontaine Notes

Take a photo of handwritten notes and get them back typed, titled, filed by
topic, with every date and meeting pulled out. Works in any phone, tablet or
desktop browser, and can be added to a phone's home screen like an app.

## What works now (phase 1)

- **Add notes**: take a photo or pick photos/scans. Several pages make one note.
- **Transcription**: Claude (`claude-opus-5-5`) reads the handwriting and keeps
  your wording and structure. Unreadable words show as `[illegible]`.
- **Topic sorting**: each note is filed under a topic, reusing your existing
  topics where they fit. You can change the topic on any note.
- **Dates and meetings**: every date, deadline and meeting is listed on the note,
  with a one-tap "Add to Google Calendar" link that opens the event filled in.
- **To-dos, people and tags** pulled from each note, and search across them.
- **Edit** a transcript, **delete** a note, and see the original page photos.
- **Passcode lock** (optional) so only you can open the app once it's online.

Notes are stored in the browser on each device for now. Syncing between
devices arrives with the Google sign-in in phase 2.

## Coming next

1. **Google sign-in and sync**: keep notes in your Google Drive so every device
   sees the same library.
2. **Calendar sync**: dates are saved to Google Calendar automatically, and each
   event links back to the note it came from.
3. **Meeting prep**: a calendar view where each upcoming meeting shows the notes
   linked to it (same people, same topic, or the note that created it).
4. **Morning brief**: a daily message (email) with today's meetings, the notes
   to read before each, and open to-dos.

## Running it

Needs Node.js 20 or later and a Claude API key.

```bash
cd delfontaine-notes
cp .env.example .env.local   # then fill in ANTHROPIC_API_KEY (and APP_PASSCODE if you like)
npm install
npm run dev                  # open http://localhost:3000
```

## Putting it online (Vercel)

1. Import this repository at vercel.com/new.
2. Set **Root Directory** to `delfontaine-notes`.
3. Add the environment variables `ANTHROPIC_API_KEY` and `APP_PASSCODE`.
4. Deploy, then open the address on your phone and choose "Add to Home Screen".

## How it's built

| Part | Where |
|------|-------|
| Pages: library, add notes, note view, unlock | `app/` |
| Transcription call to Claude | `app/api/transcribe/route.ts` |
| What Claude returns (title, topic, transcript, dates…) | `lib/schema.ts` |
| On-device storage | `lib/store.ts` |
| Photo shrinking before upload | `lib/image.ts` |
| Passcode lock | `proxy.ts`, `app/api/login/route.ts` |
