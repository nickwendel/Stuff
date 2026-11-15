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
- **Setup**: event name, share price, bettors, the field, and copying the pool
  out as text or loading it back in.

Changes are saved in the browser's local storage, so each device keeps its own
copy. "Copy pool as text" in Setup moves a pool between devices.
