# Stuff

## masters-carcosa

The SaberDawg Masters Carcosa share pool as a web page, built from the
`SD.Masters.Carcosa.xlsx` workbook.

Bettors buy shares on golfers at a fixed price. The pot is every share sold
times that price, and whoever holds shares on the winner splits the whole pot:

    cut    = my shares on a golfer / all shares on that golfer
    payout = cut * pot

It is a static page with no build step. Open `masters-carcosa/index.html`, or
serve the folder from any static host (GitHub Pages works as is).

| File | What it holds |
|------|---------------|
| `index.html` | The page shell |
| `style.css` | Layout and both colour themes |
| `app.js` | The pool sums, the four views, saving and loading |
| `data.js` | The starting state: field, odds, bettors and shares from the workbook |

The four views:

- **Picks**: choose a bettor and buy or drop shares golfer by golfer.
- **Board**: every bettor's shares and payouts in one grid, with stakes totalled.
- **Payouts**: pick the winner to see who collects and each bettor's net.
- **Setup**: pool and event name, share price, bettors, odds and the field,
  starting the next tournament, and copying the pool out as text or loading it
  back in.

Changes are saved in the browser's local storage, so each device keeps its own
copy. "Copy pool as text" in Setup moves a pool between devices.

### Odds and the next tournament

Setup can load a priced list of golfers two ways:

- **Pull live odds** from [The Odds API](https://the-odds-api.com/), which
  prices the Masters, PGA Championship, US Open and Open Championship outright.
  It needs a free API key (500 requests a month). The key is typed into Setup,
  kept in that browser's local storage and sent only to the-odds-api.com; it is
  never part of the pool or this repo. Prices are the median across US
  sportsbooks, or one book of your choice.
- **Paste a list**, one golfer per line with the price last. Fractions (`9/2`),
  American (`+450`) and decimal (`5.5`) prices all work, and so does a bare
  list of names.

A loaded list can then:

- **Update odds, keep the field**: reprices golfers already in the field and
  adds any newcomers. No shares change.
- **Replace the field**: the field becomes exactly the list. Golfers who stay
  keep their shares.
- **Start the next tournament**: sets the new event name, clears every share
  and the winner, keeps the bettors and share price, and swaps in the loaded
  list as the new field.

The pool as it stood before the last big change (a rollover, a field
replacement, a reset, a load from text) is kept and can be brought back from
the bottom of Setup.

The live pull is a call from the browser to another site, so it works when the
page is served normally (GitHub Pages, a local server, or the file opened
directly) but not inside a sandbox that blocks outside requests. Pasting works
everywhere.

## delfontaine-notes

A web app that turns photos of handwritten notes into typed notes, sorted by
topic, with dates and meetings pulled out for the calendar. It's a Next.js app;
see `delfontaine-notes/README.md` to run it or put it online.

## man-cave-palette

A board for collecting ideas for a future office and man cave: photos, links
and notes as cards, plus a palette of pinned colors.

`man-cave-palette/page.html` is the source of a Claude artifact, not a
standalone site. It is written for the artifact page wrapper (no `<html>` or
`<body>` of its own) and keeps its data in the artifact's own storage, so it
only saves when opened in Claude by someone signed in. There it is the same
board on every device.

- **Cards**: one or more photos, a name, zone, stage (Idea, Shortlist, Locked
  in, Bought), price, size, link and notes. Photos are shrunk to 1600 px and
  stored as JPEG.
- **Adding**: the Add idea button, pasting a picture or a web address onto the
  page, or dropping image files on it.
- **Fill in for me**: pasting a link opens a new card with the link in place
  and asks Claude, from inside the page, to fill in the blank fields. The page
  cannot open other sites, so Claude works from the words in the link's address
  (enough for a name and a zone) and from the attached pictures; a screenshot of
  the listing gives it the price and size to read. Only blank fields are filled,
  and nothing is saved until the card is saved.
- **Palette**: every photo gets up to five colors pulled from it, sized by how
  much of the picture they cover. Tapping one in the card's detail view pins
  it; colors can also be added by hand with a name and a brand or code.
- **Totals**: the title block counts ideas, the shortlist and what is locked
  in, and adds up the prices of locked-in and bought cards.

The look is a workshop wall: oak planks behind everything, a walnut sign for
the name and totals, and forged-iron buttons. The wood grain is an inline SVG
noise texture, so there are no image files. Headings, labels and buttons are
set in Wrought Lower, a font stored privately with the artifact and loaded from
it by id (`/_blob/...`); the font file is deliberately not in this repo. It
covers basic Latin letters, digits and common punctuation only, so text that
needs other characters (the dollar sign, for one) stays in the body face.

Data lives in two collections, `items` and `swatches`; photo files are artifact
assets referenced by id from each item. Rows flagged `example: true` are the
starter examples and are left out of the totals.
