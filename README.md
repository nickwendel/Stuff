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
