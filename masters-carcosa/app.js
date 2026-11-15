/* SaberDawg Masters Carcosa: a share pool for one golf tournament.
 *
 * Everyone buys shares on golfers at a fixed price. The pot is every share
 * sold times that price. Whoever holds shares on the winner splits the whole
 * pot in proportion to their shares on him. Same sums as the spreadsheet:
 *   cut    = my shares on a golfer / all shares on that golfer
 *   payout = cut * pot
 */
(function () {
  'use strict';

  const SEED = window.CARCOSA_SEED;
  const STORE_KEY = 'carcosa-pool-v1';
  const UI_KEY = 'carcosa-ui-v1';
  const MAX_SHARES = 9999;
  const VIEWS = { picks: 'Picks', board: 'Board', payouts: 'Payouts', setup: 'Setup' };
  const SORTS = { sheet: 'Field order', odds: 'Shortest odds', name: 'Name', shares: 'Most shares' };
  const PREVIOUS_KEY = 'carcosa-previous-v1';
  const ODDS_KEY = 'carcosa-odds-key-v1';
  // Live prices: The Odds API prices these four tournaments outright, under these keys.
  const ODDS_API = 'https://api.the-odds-api.com/v4/sports/';
  const TOURNAMENTS = {
    golf_masters_tournament_winner: 'Masters',
    golf_pga_championship_winner: 'PGA Championship',
    golf_us_open_winner: 'US Open',
    golf_the_open_championship_winner: 'Open Championship',
  };

  /* ---------- pool sums ---------- */

  const Pool = {
    shares(s, gid, bid) { const row = s.shares[gid]; return (row && row[bid]) || 0; },
    onGolfer(s, gid) { const row = s.shares[gid]; let n = 0; if (row) for (const b in row) n += row[b]; return n; },
    heldBy(s, bid) { let n = 0; for (const g in s.shares) n += s.shares[g][bid] || 0; return n; },
    total(s) { let n = 0; for (const g in s.shares) for (const b in s.shares[g]) n += s.shares[g][b]; return n; },
    pot(s) { return Pool.total(s) * s.sharePrice; },
    cut(s, gid, bid) { const all = Pool.onGolfer(s, gid); return all ? Pool.shares(s, gid, bid) / all : 0; },
    payout(s, gid, bid) { return Pool.cut(s, gid, bid) * Pool.pot(s); },
  };

  /* ---------- loading and checking a pool ---------- */

  const ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/;

  function cleanText(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  }

  // Turns stored or pasted data into a pool the app can trust, or throws with a
  // message fit to show. Unknown ids and zero counts are dropped from shares.
  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('That text is not a saved pool.');
    if (!Array.isArray(raw.bettors) || !Array.isArray(raw.golfers)) {
      throw new Error('A saved pool needs a list of bettors and a list of golfers.');
    }
    const seen = new Set();
    const takeId = (value, what) => {
      const id = String(value);
      if (!ID_RE.test(id) || seen.has(id)) throw new Error('The ' + what + ' list has a missing or repeated id.');
      seen.add(id);
      return id;
    };
    const bettors = raw.bettors.map((b) => {
      b = b || {};
      return { id: takeId(b.id, 'bettor'), name: cleanText(b.name, 40) || 'Unnamed' };
    });
    const golfers = raw.golfers.map((g) => {
      g = g || {};
      const out = { id: takeId(g.id, 'golfer'), name: cleanText(g.name, 60) || 'Unnamed' };
      const rank = Number(g.rank);
      if (Number.isInteger(rank) && rank > 0) out.rank = rank;
      const odds = cleanText(g.odds, 12);
      if (odds) out.odds = odds;
      if (g.wd) out.wd = true;
      return out;
    });
    const price = Number(raw.sharePrice);
    if (!(price > 0) || price > 100000) throw new Error('The price of a share must be a number above zero.');

    const bettorIds = new Set(bettors.map((b) => b.id));
    const golferIds = new Set(golfers.map((g) => g.id));
    const shares = Object.create(null);
    const source = raw.shares && typeof raw.shares === 'object' ? raw.shares : {};
    for (const gid of Object.keys(source)) {
      const row = source[gid];
      if (!golferIds.has(gid) || !row || typeof row !== 'object') continue;
      for (const bid of Object.keys(row)) {
        const n = Math.floor(Number(row[bid]));
        if (!bettorIds.has(bid) || !(n > 0)) continue;
        if (!shares[gid]) shares[gid] = Object.create(null);
        shares[gid][bid] = Math.min(n, MAX_SHARES);
      }
    }
    return {
      version: 1,
      title: cleanText(raw.title, 80) || SEED.title,
      event: cleanText(raw.event, 80),
      sharePrice: Math.round(price * 100) / 100,
      bettors: bettors,
      golfers: golfers,
      shares: shares,
      winner: golferIds.has(raw.winner) ? raw.winner : null,
      oddsAsOf: cleanText(raw.oddsAsOf, 80),   // where the odds came from and when
    };
  }

  function seedPool() { return normalize(JSON.parse(JSON.stringify(SEED))); }

  function loadPool() {
    try {
      const text = localStorage.getItem(STORE_KEY);
      if (text) return normalize(JSON.parse(text));
    } catch (e) { /* unreadable or blocked storage: start from the sheet */ }
    return seedPool();
  }

  function loadUi() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { saved = {}; }
    return {
      bettor: saved.bettor || null,
      sort: SORTS[saved.sort] ? saved.sort : 'sheet',
      backedOnly: !!saved.backedOnly,
      boardAll: !!saved.boardAll,
      query: '',
      fieldOpen: false,
      confirm: null,      // key of the destructive action waiting for a second click
      notice: null,       // { area, text, bad }
      focus: null,        // id to focus after the next render
      exportText: '',
      sport: TOURNAMENTS[saved.sport] ? saved.sport : 'golf_masters_tournament_winner',
      // loaded: a priced list waiting to be applied, live ({ books }) or pasted ({ rows })
      odds: { loaded: null, book: 'median', busy: false, ticket: 0 },
      draft: { importText: '', newBettor: '', newGolfer: '', newOdds: '', oddsText: '', nextEvent: '' },
    };
  }

  function loadPrevious() {
    try {
      const saved = JSON.parse(localStorage.getItem(PREVIOUS_KEY));
      if (saved && saved.pool) return normalize(saved.pool);
    } catch (e) { /* nothing kept, or unreadable */ }
    return null;
  }

  let state = loadPool();
  let previous = loadPrevious();   // the pool as it stood before the last big change
  let oddsKey = '';                // the viewer's Odds API key; never part of the pool
  try { oddsKey = localStorage.getItem(ODDS_KEY) || ''; } catch (e) { oddsKey = ''; }
  const ui = loadUi();

  // Called before anything that throws work away, so it can be brought back.
  function keepPrevious() {
    previous = normalize(JSON.parse(JSON.stringify(state)));
    try { localStorage.setItem(PREVIOUS_KEY, JSON.stringify({ pool: previous })); } catch (e) { /* kept until the page closes */ }
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* keep working unsaved */ }
  }
  function saveUi() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({
        bettor: ui.bettor, sort: ui.sort, backedOnly: ui.backedOnly, boardAll: ui.boardAll, sport: ui.sport,
      }));
    } catch (e) { /* preferences are optional */ }
  }

  /* ---------- small helpers ---------- */

  const golferById = (id) => state.golfers.find((g) => g.id === id);
  const bettorById = (id) => state.bettors.find((b) => b.id === id);
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  function money(value) {
    const cents = Math.round(value * 100);
    const whole = cents % 100 === 0;
    const text = (Math.abs(cents) / 100).toLocaleString('en-US', {
      minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2,
    });
    return (cents < 0 ? '−$' : '$') + text;
  }
  function signedMoney(value) {
    return Math.round(value * 100) > 0 ? '+' + money(value) : money(value);
  }
  function percent(fraction) {
    const p = fraction * 100;
    return (Math.abs(p - Math.round(p)) < 0.05 ? String(Math.round(p)) : p.toFixed(1)) + '%';
  }
  /* ---------- odds: reading prices, matching names ---------- */

  // Profit per unit staked, from any usual way of writing a price: "9/2", "9-2",
  // "+450", "-120", "5.5" (decimal), "evens". Null when the text is not a price.
  function oddsProfit(text) {
    const t = String(text == null ? '' : text).toLowerCase().replace(/[\s\u00a0]+/g, '').replace(/\u2212/g, '-');
    if (/^(evens?|evs)$/.test(t)) return 1;
    let m = /^(\d+(?:\.\d+)?)[/:-](\d+(?:\.\d+)?)$/.exec(t);
    if (m) return Number(m[1]) > 0 && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null;
    m = /^([+-]?)(\d{3,6})$/.exec(t);
    if (m) return m[1] === '-' ? 100 / Number(m[2]) : Number(m[2]) / 100;
    if (/^\d+\.\d+$/.test(t)) return Number(t) > 1 ? Number(t) - 1 : null;
    return null;
  }
  // Shorter odds sort first; golfers without a price go last.
  function oddsValue(odds) {
    const profit = oddsProfit(odds);
    return profit == null ? Infinity : profit;
  }
  // The pool shows prices the way the sheet did, as fractions: 4.5 -> "9/2",
  // 14 -> "14/1", 0.8333 -> "5/6". Takes the smallest denominator that fits.
  function toFraction(profit) {
    if (!(profit > 0) || !isFinite(profit)) return '';
    let best = null;
    for (let den = 1; den <= 20; den++) {
      const num = Math.round(profit * den);
      if (num < 1) continue;
      const miss = Math.abs(num / den - profit) / profit;
      if (miss < 0.004) return num + '/' + den;
      if (!best || miss < best.miss) best = { num: num, den: den, miss: miss };
    }
    return best ? best.num + '/' + best.den : '';
  }
  // Names are matched without accents, case or punctuation: "Ludvig Åberg" is "ludvig aberg".
  function nameKey(name) {
    return String(name).toLowerCase()
      .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // A pasted list, one golfer per line with the price last ("Rory McIlroy 13/2",
  // "Rory McIlroy, +650"), or name and price on alternate lines as sportsbook
  // pages paste. A line with no price still counts, so a bare list of names
  // works as a field.
  function parseOddsText(text) {
    const rows = [];
    const seen = new Set();
    let open = null;   // the last golfer read without a price, in case it is on the next line
    String(text == null ? '' : text).split(/\r?\n/).forEach((raw) => {
      const line = raw.replace(/[\s\u00a0]+/g, ' ').trim();
      if (!line || /^(players?|golfers?|names?|selections?)( name)?( odds| price)?$/i.test(line)) return;
      const whole = oddsProfit(line);
      if (whole != null) {
        if (open) { open.odds = toFraction(whole); open.profit = whole; open = null; }
        return;
      }
      const tokens = line.split(/[ ,;|]+/).filter(Boolean);
      const price = tokens.length > 1 ? oddsProfit(tokens[tokens.length - 1]) : null;
      const name = cleanText((price != null ? tokens.slice(0, -1) : tokens).join(' ')
        .replace(/^\(?[tT]?\d+[.)]?\s+(?=\D)/, '')     // list numbering: "1. ", "12 ", "T3 "
        .replace(/[\s:\u2013\u2014-]+$/, ''), 60);       // "Name -", "Name:"
      const key = nameKey(name);
      if (!key || !/[a-z]/.test(key) || seen.has(key)) { open = null; return; }
      seen.add(key);
      const row = { name: name, odds: price != null ? toFraction(price) : '', profit: price != null ? price : Infinity };
      rows.push(row);
      open = price == null ? row : null;
    });
    return rows;
  }

  // The Odds API's answer -> one price list per sportsbook, and the event's year.
  function readOddsApi(json) {
    const event = (Array.isArray(json) ? json : []).find((ev) => ev && Array.isArray(ev.bookmakers) && ev.bookmakers.length);
    const books = [];
    if (event) {
      event.bookmakers.forEach((bk) => {
        const market = bk && Array.isArray(bk.markets) ? bk.markets.find((m) => m && m.key === 'outrights') : null;
        if (!market || !Array.isArray(market.outcomes)) return;
        const prices = [];
        market.outcomes.forEach((o) => {
          const name = cleanText(o && o.name, 60);
          const decimal = Number(o && o.price);
          if (name && decimal > 1) prices.push({ name: name, profit: decimal - 1 });
        });
        if (prices.length) books.push({ key: cleanText(bk.key, 40) || 'book' + books.length, title: cleanText(bk.title, 40) || cleanText(bk.key, 40), prices: prices });
      });
    }
    const year = event ? /^(\d{4})-/.exec(String(event.commence_time || '')) : null;
    return { books: books, year: year ? year[1] : '' };
  }

  // One row per golfer from the chosen sportsbook, or the median price across all
  // of them. With an even number of books it takes the shorter of the two middle
  // prices, so the price shown is always one a book is really quoting.
  function priceList(books, bookKey) {
    const one = books.filter((b) => b.key === bookKey);
    const byName = new Map();
    (one.length ? one : books).forEach((b) => b.prices.forEach((p) => {
      const key = nameKey(p.name);
      if (!key) return;
      if (!byName.has(key)) byName.set(key, { name: p.name, profits: [] });
      byName.get(key).profits.push(p.profit);
    }));
    const rows = Array.from(byName.values()).map((entry) => {
      const sorted = entry.profits.slice().sort((a, b) => a - b);
      const profit = sorted[(sorted.length - 1) >> 1];
      return { name: entry.name, odds: toFraction(profit), profit: profit };
    });
    return rows.sort((a, b) => a.profit - b.profit || a.name.localeCompare(b.name));
  }

  function oddsApiError(status, body, tournament) {
    const code = body && body.error_code;
    if (code === 'INVALID_KEY' || code === 'MISSING_KEY' || code === 'DEACTIVATED_KEY') {
      return 'The odds service did not accept that key. Check it against the email from The Odds API.';
    }
    if (code === 'OUT_OF_USAGE_CREDITS') return 'That key has used all its pulls for the month. Paste a list below instead.';
    if (code === 'EXCEEDED_FREQ_LIMIT' || status === 429) return 'The odds service is busy. Try again in a few seconds.';
    if (code === 'UNKNOWN_SPORT') {
      return 'The odds service is not listing the ' + tournament + ' right now. Books price a major a few months ahead; until then, paste a list below.';
    }
    return 'The odds service answered with an error (' + status + (body && body.message ? ': ' + cleanText(body.message, 120) : '') + ').';
  }

  // The list waiting to be applied, and how it compares with the field.
  function loadedRows() {
    const loaded = ui.odds.loaded;
    if (!loaded) return null;
    return loaded.source === 'live' ? priceList(loaded.books, ui.odds.book) : loaded.rows;
  }
  function loadedLabel() {
    const loaded = ui.odds.loaded;
    const when = loaded.at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    if (loaded.source !== 'live') return 'pasted list, ' + when;
    const one = loaded.books.find((b) => b.key === ui.odds.book) || (loaded.books.length === 1 ? loaded.books[0] : null);
    return (one ? one.title : 'median of ' + loaded.books.length + ' sportsbooks') + ', ' + when;
  }
  function compareWithField(rows) {
    const byKey = new Map(state.golfers.map((g) => [nameKey(g.name), g]));
    const listed = new Set();
    let known = 0;
    rows.forEach((r) => { const g = byKey.get(nameKey(r.name)); if (g) { known++; listed.add(g.id); } });
    const missing = state.golfers.filter((g) => !listed.has(g.id));
    return {
      known: known,
      fresh: rows.length - known,
      missing: missing.length,
      missingShares: missing.reduce((n, g) => n + Pool.onGolfer(state, g.id), 0),
    };
  }
  // Updating keeps every golfer and only changes prices (adding newcomers).
  // Replacing makes the field exactly the list: anyone not on it goes, with
  // their shares; golfers who stay keep theirs.
  function applyOdds(rows, replace) {
    const byKey = new Map(state.golfers.map((g) => [nameKey(g.name), g]));
    const field = [];
    rows.forEach((r) => {
      let g = byKey.get(nameKey(r.name));
      if (!g) {
        g = { id: nextId('g', state.golfers.concat(field)), name: r.name };
        if (!replace) state.golfers.push(g);
      }
      if (r.odds) g.odds = r.odds; else if (replace) delete g.odds;
      if (replace) { delete g.rank; delete g.wd; field.push(g); }
    });
    if (!replace) return;
    const kept = new Set(field.map((g) => g.id));
    state.golfers.forEach((g) => { if (!kept.has(g.id)) delete state.shares[g.id]; });
    if (!kept.has(state.winner)) state.winner = null;
    state.golfers = field;
  }
  function nextId(prefix, list) {
    let max = 0;
    list.forEach((item) => {
      const m = new RegExp('^' + prefix + '(\\d+)$').exec(item.id);
      if (m) max = Math.max(max, Number(m[1]));
    });
    return prefix + (max + 1);
  }
  function busiestBettor() {
    let best = state.bettors[0] || null;
    state.bettors.forEach((b) => { if (Pool.heldBy(state, b.id) > Pool.heldBy(state, best.id)) best = b; });
    return best ? best.id : null;
  }
  function currentView() {
    const name = location.hash.replace(/^#/, '');
    return VIEWS[name] ? name : 'picks';
  }

  /* ---------- changing the pool ---------- */

  function setShares(gid, bid, count) {
    const n = Math.max(0, Math.min(MAX_SHARES, Math.floor(count)));
    if (n > 0) {
      if (!state.shares[gid]) state.shares[gid] = Object.create(null);
      state.shares[gid][bid] = n;
    } else if (state.shares[gid]) {
      delete state.shares[gid][bid];
      if (!Object.keys(state.shares[gid]).length) delete state.shares[gid];
    }
  }

  function note(area, text, bad) { ui.notice = { area: area, text: text, bad: !!bad }; }

  // Every action changes the pool or the view state; the caller re-renders.
  // Those that return true changed the pool, which is then saved.
  const actions = {
    pickBettor(d) { ui.bettor = d.id; },
    setQuery(d, el) { ui.query = el.value; },
    setSort(d, el) { ui.sort = SORTS[el.value] ? el.value : 'sheet'; },
    setBackedOnly(d, el) { ui.backedOnly = el.checked; },
    setBoardAll(d, el) { ui.boardAll = el.checked; },
    goPicks(d) { ui.bettor = d.id; location.hash = 'picks'; },
    toggleField() { ui.fieldOpen = !ui.fieldOpen; },
    draft(d, el) { ui.draft[d.k] = el.value; },
    askConfirm(d) { ui.confirm = d.key; ui.focus = 'no-' + d.key; },
    cancelConfirm(d) { ui.confirm = null; ui.focus = 'ask-' + d.key; },

    step(d) {
      setShares(d.g, ui.bettor, Pool.shares(state, d.g, ui.bettor) + Number(d.d));
      return true;
    },
    typeShares(d, el) {
      const text = el.value.trim();
      if (!/^\d{1,4}$/.test(text)) return false;   // re-render puts the old count back
      setShares(d.g, ui.bettor, Number(text));
      return true;
    },

    setWinner(d, el) { state.winner = golferById(el.value) ? el.value : null; return true; },
    clearWinner() { state.winner = null; return true; },

    setTitle(d, el) {
      const title = cleanText(el.value, 80);
      if (!title) return false;
      state.title = title;
      return true;
    },
    setEvent(d, el) { state.event = cleanText(el.value, 80); return true; },
    setPrice(d, el) {
      const price = Number(el.value);
      if (!(price > 0) || price > 100000) {
        note('pool', 'The price of a share must be a number above zero.', true);
        return false;
      }
      state.sharePrice = Math.round(price * 100) / 100;
      return true;
    },

    addBettor() {
      const name = cleanText(ui.draft.newBettor, 40);
      if (!name) { note('bettors', 'Type a name first.', true); return false; }
      const id = nextId('b', state.bettors);
      state.bettors.push({ id: id, name: name });
      ui.draft.newBettor = '';
      ui.bettor = id;
      note('bettors', name + ' is in. Their shares go in under Picks.');
      return true;
    },
    renameBettor(d, el) {
      const b = bettorById(d.id);
      const name = cleanText(el.value, 40);
      if (!b || !name) return false;
      b.name = name;
      return true;
    },
    removeBettor(d) {
      const b = bettorById(d.id);
      if (!b) return false;
      state.bettors = state.bettors.filter((x) => x.id !== b.id);
      Object.keys(state.shares).forEach((gid) => setShares(gid, b.id, 0));
      if (ui.bettor === b.id) ui.bettor = null;
      note('bettors', b.name + ' and their shares are out of the pool.');
      return true;
    },

    addGolfer() {
      const name = cleanText(ui.draft.newGolfer, 60);
      if (!name) { note('field', 'Type the golfer’s name first.', true); return false; }
      const golfer = { id: nextId('g', state.golfers), name: name };
      const odds = cleanText(ui.draft.newOdds, 12);
      if (odds) golfer.odds = odds;
      state.golfers.push(golfer);
      ui.draft.newGolfer = '';
      ui.draft.newOdds = '';
      note('field', name + ' is in the field, at the bottom of the list.');
      return true;
    },
    editGolfer(d, el) {
      const g = golferById(d.id);
      if (!g) return false;
      if (d.field === 'name') {
        const name = cleanText(el.value, 60);
        if (!name) return false;
        g.name = name;
      } else if (d.field === 'odds') {
        const odds = cleanText(el.value, 12);
        if (odds) g.odds = odds; else delete g.odds;
      } else if (d.field === 'wd') {
        if (el.checked) g.wd = true; else delete g.wd;
      }
      return true;
    },
    removeGolfer(d) {
      const g = golferById(d.id);
      if (!g) return false;
      state.golfers = state.golfers.filter((x) => x.id !== g.id);
      delete state.shares[g.id];
      if (state.winner === g.id) state.winner = null;
      note('field', g.name + ' is out of the field.');
      return true;
    },

    /* odds and the field */
    setSport(d, el) { if (TOURNAMENTS[el.value]) ui.sport = el.value; },
    setOddsKey(d, el) {
      oddsKey = el.value.trim();
      try {
        if (oddsKey) localStorage.setItem(ODDS_KEY, oddsKey); else localStorage.removeItem(ODDS_KEY);
      } catch (e) { /* the key still works until the page closes */ }
    },
    setOddsBook(d, el) { ui.odds.book = el.value; },
    discardOdds() { ui.odds.loaded = null; },
    pullOdds() {
      const box = document.getElementById('odds-key');
      if (box) actions.setOddsKey(null, box);
      if (ui.odds.busy) return;
      if (!oddsKey) {
        note('odds', 'Enter your Odds API key first. A free one comes by email from the-odds-api.com.', true);
        return;
      }
      const sport = ui.sport;
      const tournament = TOURNAMENTS[sport];
      const ticket = ++ui.odds.ticket;
      ui.odds.busy = true;
      const settle = (text, bad, loaded) => {
        if (ticket !== ui.odds.ticket) return;   // a newer pull has taken over
        ui.odds.busy = false;
        if (loaded) { ui.odds.loaded = loaded; ui.odds.book = 'median'; }
        note('odds', text, bad);
        render();
      };
      const url = ODDS_API + sport + '/odds/?regions=us&markets=outrights&oddsFormat=decimal&apiKey=' + encodeURIComponent(oddsKey);
      fetch(url).then((res) => res.json().catch(() => null).then((body) => {
        if (!res.ok) { settle(oddsApiError(res.status, body, tournament), true); return; }
        const read = readOddsApi(body);
        if (!read.books.length) {
          settle('No sportsbook is pricing the ' + tournament + ' right now. Books price a major a few months ahead; until then, paste a list below.', true);
          return;
        }
        const left = res.headers.get('x-requests-remaining');
        if (!ui.draft.nextEvent && read.year) ui.draft.nextEvent = read.year + ' ' + tournament;
        settle('Pulled prices from ' + plural(read.books.length, 'sportsbook') + '.' + (left ? ' This key has ' + left + ' pulls left this month.' : ''), false,
          { source: 'live', title: tournament, books: read.books, rows: null, at: new Date() });
      })).catch(() => {
        settle('This page could not reach the odds service. Some hosts block calls to other sites; paste a list below instead.', true);
      });
    },
    readOddsText() {
      const rows = parseOddsText(ui.draft.oddsText);
      if (!rows.length) {
        note('odds', 'Paste a list first: one golfer per line with the price last, like “Rory McIlroy 13/2”.', true);
        return;
      }
      ui.odds.ticket++;   // a pull still in flight no longer applies
      ui.odds.busy = false;
      ui.odds.loaded = { source: 'paste', title: '', books: [], rows: rows, at: new Date() };
      const priced = rows.filter((r) => r.odds).length;
      note('odds', 'Read ' + plural(rows.length, 'golfer') + (priced < rows.length ? ', ' + priced + ' with a price' : '') + '.');
    },
    updateOdds() {
      const rows = loadedRows();
      if (!rows) return false;
      const c = compareWithField(rows);
      applyOdds(rows, false);
      state.oddsAsOf = loadedLabel();
      ui.odds.loaded = null;
      ui.draft.oddsText = '';
      note('odds', 'Odds updated for ' + plural(c.known, 'golfer') + (c.fresh ? ', and ' + plural(c.fresh, 'new golfer') + ' added to the field' : '') + '. No shares changed.');
      return true;
    },
    replaceField() {
      const rows = loadedRows();
      if (!rows) return false;
      const c = compareWithField(rows);
      keepPrevious();
      applyOdds(rows, true);
      state.oddsAsOf = loadedLabel();
      ui.odds.loaded = null;
      ui.draft.oddsText = '';
      note('odds', 'The field is now these ' + plural(rows.length, 'golfer') + '.' +
        (c.missing ? ' ' + plural(c.missing, 'golfer') + ' dropped' + (c.missingShares ? ', with ' + plural(c.missingShares, 'share') : '') + '.' : '') +
        ' The pool as it was can be brought back at the bottom of this page.');
      return true;
    },
    startNext() {
      const name = cleanText(ui.draft.nextEvent, 80);
      if (!name) { note('next', 'Type a name for the next event first.', true); return false; }
      const rows = loadedRows();
      const cleared = Pool.total(state);
      keepPrevious();
      state.event = name;
      state.shares = Object.create(null);
      state.winner = null;
      if (rows) {
        applyOdds(rows, true);
        state.oddsAsOf = loadedLabel();
        ui.odds.loaded = null;
        ui.draft.oddsText = '';
      }
      ui.draft.nextEvent = '';
      note('next', name + ' is set up: ' + plural(cleared, 'share') + ' cleared, ' + plural(state.bettors.length, 'bettor') + ' kept, ' +
        (rows ? 'and a new field of ' + plural(state.golfers.length, 'golfer') : 'and the field left as it was') +
        '. The old pool can be brought back at the bottom of this page.');
      return true;
    },
    restorePrevious() {
      if (!previous) return false;
      const back = previous;
      keepPrevious();   // so bringing it back can itself be undone
      state = back;
      ui.bettor = null;
      note('data', 'Brought back ' + (state.event || 'the earlier pool') + ', with ' + plural(Pool.total(state), 'share') + '.');
      return true;
    },

    exportPool() {
      const text = JSON.stringify(state);
      ui.exportText = text;
      note('data', 'The pool is in the box below. Select it and copy it.');
      const copied = navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
      copied.then(function () {
        note('data', 'Copied. Paste it somewhere safe, or into this page on another device.');
        render();
      }, function () {
        const box = document.getElementById('export-text');
        if (box) { box.focus(); box.select(); }
      });
    },
    importPool() {
      const text = ui.draft.importText.trim();
      if (!text) { note('data', 'Paste a saved pool into the box first.', true); return false; }
      let next;
      try { next = normalize(JSON.parse(text)); } catch (e) {
        note('data', e instanceof SyntaxError ? 'That text is not a saved pool. Copy it again from “Copy pool as text”.' : e.message, true);
        return false;
      }
      keepPrevious();
      state = next;
      ui.draft.importText = '';
      ui.exportText = '';
      ui.bettor = null;
      note('data', 'Loaded: ' + plural(state.bettors.length, 'bettor') + ', ' + plural(state.golfers.length, 'golfer') + ', ' + plural(Pool.total(state), 'share') + '.');
      return true;
    },
    clearShares() {
      keepPrevious();
      state.shares = Object.create(null);
      state.winner = null;
      note('data', 'Every share is cleared. Bettors and the field are unchanged.');
      return true;
    },
    resetPool() {
      keepPrevious();
      state = seedPool();
      ui.bettor = null;
      ui.exportText = '';
      note('data', 'Back to the pool as it stood in the 2021 sheet.');
      return true;
    },
  };

  /* ---------- building DOM ---------- */

  function h(tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((key) => {
        const v = attrs[key];
        if (v == null || v === false) return;
        if (key === 'class') el.className = v;
        else if (key === 'value') { el.setAttribute('value', v); el.value = v; }
        else if (key === 'checked' || key === 'disabled' || key === 'selected') { el[key] = true; el.setAttribute(key, ''); }
        else el.setAttribute(key, v === true ? '' : String(v));
      });
    }
    for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, child) {
    if (child == null || child === false || child === '') return;
    if (Array.isArray(child)) child.forEach((c) => append(el, c));
    else el.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
  }

  // Makes the live tree match a freshly built one while keeping the live
  // elements, so focus, caret and scroll survive a re-render. Children with an
  // id are matched by id; the rest by position and tag.
  let committing = '';   // id of the field whose change is being handled right now

  function morph(live, next) {
    const shownBefore = live.getAttribute('value');   // what the last render put in this field
    Array.from(live.attributes).forEach((a) => { if (!next.hasAttribute(a.name)) live.removeAttribute(a.name); });
    Array.from(next.attributes).forEach((a) => { if (live.getAttribute(a.name) !== a.value) live.setAttribute(a.name, a.value); });
    const tag = live.tagName;
    const nextValue = next.value;   // read before its children move into the live tree
    if (tag === 'INPUT' && (live.type === 'checkbox' || live.type === 'radio')) {
      if (live.checked !== next.checked) live.checked = next.checked;
    } else if (tag === 'INPUT' || tag === 'TEXTAREA') {
      // In a field that commits on change, text someone is still typing is theirs
      // until they commit it: only that field's own change, or a new value
      // underneath it, may replace it. (Draft fields track every keystroke.)
      const typing = live === document.activeElement && live.id !== committing &&
        live.hasAttribute('data-change') && shownBefore === nextValue;
      if (!typing && live.value !== nextValue) live.value = nextValue;
    }
    morphChildren(live, next);
    if (tag === 'SELECT' && live.value !== nextValue) live.value = nextValue;
  }
  function morphChildren(live, next) {
    const byId = new Map();
    Array.from(live.children).forEach((c) => { if (c.id) byId.set(c.id, c); });
    let cursor = live.firstChild;
    Array.from(next.childNodes).forEach((n) => {
      let match = null;
      const nId = n.nodeType === 1 ? n.id : '';
      if (nId) {
        const found = byId.get(nId);
        if (found && found.nodeName === n.nodeName) match = found;
      } else if (cursor && cursor.nodeType === n.nodeType && cursor.nodeName === n.nodeName && !(cursor.nodeType === 1 && cursor.id)) {
        match = cursor;
      }
      if (!match) { live.insertBefore(n, cursor); return; }
      if (match === cursor) cursor = cursor.nextSibling;
      else live.insertBefore(match, cursor);
      if (n.nodeType === 1) morph(match, n);
      else if (match.nodeValue !== n.nodeValue) match.nodeValue = n.nodeValue;
    });
    while (cursor) { const dead = cursor; cursor = cursor.nextSibling; live.removeChild(dead); }
  }

  /* ---------- views ---------- */

  function notice(area) {
    const n = ui.notice && ui.notice.area === area ? ui.notice : null;
    return h('p', { class: 'notice' + (n && n.bad ? ' notice-bad' : ''), role: 'status', id: 'notice-' + area }, n ? n.text : '');
  }

  // A destructive button asks once more before it acts.
  function confirmable(key, label, confirmLabel, action, data) {
    if (ui.confirm !== key) {
      return h('button', { type: 'button', class: 'btn btn-danger', id: 'ask-' + key, 'data-action': 'askConfirm', 'data-key': key }, label);
    }
    const attrs = { type: 'button', class: 'btn btn-danger-solid', id: 'yes-' + key, 'data-action': action };
    Object.keys(data || {}).forEach((k) => { attrs['data-' + k] = data[k]; });
    return [
      h('button', attrs, confirmLabel),
      h('button', { type: 'button', class: 'btn', id: 'no-' + key, 'data-action': 'cancelConfirm', 'data-key': key }, 'Keep'),
    ];
  }

  function figure(label, value, extra) {
    return h('div', { class: 'figure' + (extra ? ' ' + extra : '') }, h('dt', null, label), h('dd', null, value));
  }

  function viewHeader() {
    const field = state.golfers.filter((g) => !g.wd).length;
    const backed = state.golfers.filter((g) => Pool.onGolfer(state, g.id) > 0).length;
    return h('header', { class: 'band', id: 'band' },
      h('div', { class: 'wrap band-in' },
        h('div', { class: 'band-name' },
          h('p', { class: 'eyebrow', id: 'event' }, state.event || 'Share pool'),
          h('h1', null, state.title),
          h('p', { class: 'tagline' }, 'A Tradition As Old As Time Since 2020')),
        h('dl', { class: 'figures' },
          figure('Pot', money(Pool.pot(state)), 'figure-pot'),
          figure('Shares sold', String(Pool.total(state))),
          figure('Share price', money(state.sharePrice)),
          figure('Golfers backed', backed + ' of ' + field))));
  }

  function viewTabs(view) {
    return h('nav', { class: 'tabs', id: 'tabs', 'aria-label': 'Sections' },
      h('div', { class: 'wrap tabs-in' }, Object.keys(VIEWS).map((name) =>
        h('a', { class: 'tab', id: 'tab-' + name, href: '#' + name, 'aria-current': name === view ? 'page' : null }, VIEWS[name]))));
  }

  function viewPicks() {
    const me = bettorById(ui.bettor);
    if (!me) {
      return h('section', { class: 'view', id: 'view-picks' },
        h('p', { class: 'empty' }, 'There are no bettors yet. Add one under Setup to start buying shares.'));
    }
    const held = Pool.heldBy(state, me.id);
    let best = null;
    state.golfers.forEach((g) => {
      const pays = Pool.payout(state, g.id, me.id);
      if (pays > 0 && (!best || pays > best.pays)) best = { pays: pays, name: g.name };
    });

    const query = ui.query.trim().toLowerCase();
    const ranked = state.golfers.some((g) => g.rank);   // a pulled field has no world ranks
    const order = new Map(state.golfers.map((g, i) => [g.id, i]));
    const rows = state.golfers.filter((g) =>
      (!query || g.name.toLowerCase().includes(query)) &&
      (!ui.backedOnly || Pool.onGolfer(state, g.id) > 0));
    const bySheet = (a, b) => order.get(a.id) - order.get(b.id);
    if (ui.sort === 'odds') rows.sort((a, b) => oddsValue(a.odds) - oddsValue(b.odds) || bySheet(a, b));
    else if (ui.sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (ui.sort === 'shares') {
      rows.sort((a, b) => Pool.shares(state, b.id, me.id) - Pool.shares(state, a.id, me.id) ||
        Pool.onGolfer(state, b.id) - Pool.onGolfer(state, a.id) || bySheet(a, b));
    }

    return h('section', { class: 'view', id: 'view-picks' },
      h('div', { class: 'who' },
        h('span', { class: 'label', id: 'who-label' }, 'Buying shares for'),
        h('div', { class: 'chips', role: 'group', 'aria-labelledby': 'who-label' }, state.bettors.map((b) =>
          h('button', {
            type: 'button', class: 'chip', id: 'chip-' + b.id, 'aria-pressed': String(b.id === me.id),
            'data-action': 'pickBettor', 'data-id': b.id,
          }, b.name, h('span', { class: 'chip-n' }, String(Pool.heldBy(state, b.id))))))),
      h('p', { class: 'bettor-bar', id: 'bettor-bar', role: 'status' },
        h('strong', null, me.name), ' holds ' + plural(held, 'share') + ', ' + money(held * state.sharePrice) + ' staked.',
        best ? ' Best case ' + money(best.pays) + ' if ' + best.name + ' wins.' : ''),
      h('div', { class: 'toolbar', id: 'picks-tools' },
        h('div', { class: 'field' },
          h('label', { class: 'label', for: 'find' }, 'Find a golfer'),
          h('input', { class: 'input', id: 'find', type: 'search', autocomplete: 'off', value: ui.query, 'data-input': 'setQuery' })),
        h('div', { class: 'field' },
          h('label', { class: 'label', for: 'sort' }, 'Order'),
          h('select', { class: 'input', id: 'sort', 'data-change': 'setSort' }, Object.keys(SORTS).map((key) =>
            h('option', { value: key, selected: key === ui.sort }, SORTS[key])))),
        h('label', { class: 'check', for: 'backed-only' },
          h('input', { type: 'checkbox', id: 'backed-only', checked: ui.backedOnly, 'data-change': 'setBackedOnly' }),
          'Only golfers with shares'),
        h('span', { class: 'count', id: 'picks-count' }, rows.length + ' of ' + plural(state.golfers.length, 'golfer'))),
      h('div', { class: 'golfer-head' + (ranked ? '' : ' no-rank'), id: 'golfer-head', 'aria-hidden': 'true' },
        h('span', { class: 'num' }, 'Rank'), h('span', null, 'Golfer'), h('span', { class: 'num' }, 'Odds'),
        h('span', null, 'Shares'), h('span', { class: 'num' }, 'All shares'), h('span', { class: 'num' }, 'Cut'),
        h('span', { class: 'num' }, 'Pays')),
      rows.length
        ? h('ul', { class: 'golfers' + (ranked ? '' : ' no-rank'), id: 'golfers' }, rows.map((g) => pickRow(g, me)))
        : h('p', { class: 'empty', id: 'golfers-empty' }, query
          ? 'No golfer in the field matches “' + ui.query.trim() + '”.'
          : 'Nobody holds a share yet. Untick “Only golfers with shares” to see the field.'),
      state.oddsAsOf ? h('p', { class: 'small muted', id: 'odds-note' }, 'Odds: ' + state.oddsAsOf + '.') : null);
  }

  function pickRow(g, me) {
    const mine = Pool.shares(state, g.id, me.id);
    const all = Pool.onGolfer(state, g.id);
    const classes = ['golfer'];
    if (mine > 0) classes.push('is-mine');
    if (all === 0) classes.push('is-idle');
    if (g.wd) classes.push('is-wd');
    const blocked = !!g.wd && mine === 0;
    return h('li', { class: classes.join(' '), id: 'row-' + g.id },
      h('span', { class: 'g-rank', title: g.rank ? 'World rank ' + g.rank : null }, g.rank || ''),
      h('span', { class: 'g-name' },
        h('span', { class: 'g-text' }, g.name),
        g.wd ? h('span', { class: 'tag', title: 'Withdrawn' }, 'WD') : null,
        state.winner === g.id ? h('span', { class: 'tag tag-win' }, 'WINNER') : null),
      h('span', { class: 'g-odds' }, g.odds || ''),
      h('span', { class: 'stepper' },
        h('button', {
          type: 'button', class: 'step', id: 'less-' + g.id, disabled: mine === 0,
          'data-action': 'step', 'data-g': g.id, 'data-d': '-1',
          'aria-label': 'One share fewer on ' + g.name + ' for ' + me.name,
        }, '−'),
        h('input', {
          class: 'step-n', id: 'n-' + g.id, type: 'text', inputmode: 'numeric', autocomplete: 'off',
          value: String(mine), disabled: blocked, 'data-change': 'typeShares', 'data-g': g.id,
          'aria-label': me.name + '’s shares on ' + g.name,
        }),
        h('button', {
          type: 'button', class: 'step', id: 'more-' + g.id, disabled: !!g.wd || mine >= MAX_SHARES,
          'data-action': 'step', 'data-g': g.id, 'data-d': '1',
          'aria-label': 'One more share on ' + g.name + ' for ' + me.name,
        }, '+')),
      h('span', { class: 'g-detail' },
        h('span', null, h('span', { class: 'k' }, 'All shares'), all ? String(all) : '–'),
        h('span', null, h('span', { class: 'k' }, 'Cut'), mine ? percent(mine / all) : '–'),
        h('span', null, h('span', { class: 'k' }, 'Pays'), mine ? money(Pool.payout(state, g.id, me.id)) : '–')));
  }

  function viewBoard() {
    const backed = state.golfers.filter((g) => Pool.onGolfer(state, g.id) > 0);
    const rows = ui.boardAll ? state.golfers : backed;
    const table = h('div', { class: 'table-scroll', id: 'board-scroll', tabindex: '0', role: 'region', 'aria-label': 'Shares by golfer and bettor' },
      h('table', { class: 'board', id: 'board' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, 'Golfer'),
          h('th', { scope: 'col', class: 'num' }, 'Odds'),
          state.bettors.map((b) => h('th', { scope: 'col', class: 'num', id: 'bh-' + b.id },
            h('button', { type: 'button', class: 'btn-link', id: 'go-' + b.id, 'data-action': 'goPicks', 'data-id': b.id, title: 'Buy shares for ' + b.name }, b.name))),
          h('th', { scope: 'col', class: 'num' }, 'All'))),
        h('tbody', null, rows.map((g) => {
          const all = Pool.onGolfer(state, g.id);
          return h('tr', { id: 'brow-' + g.id },
            h('th', { scope: 'row' }, g.name,
              g.wd ? h('span', { class: 'tag', title: 'Withdrawn' }, 'WD') : null,
              state.winner === g.id ? h('span', { class: 'tag tag-win' }, 'WINNER') : null),
            h('td', { class: 'num muted' }, g.odds || ''),
            state.bettors.map((b) => {
              const n = Pool.shares(state, g.id, b.id);
              return n
                ? h('td', { class: 'num' }, h('span', { class: 'cell-sh' }, String(n)), h('span', { class: 'cell-pay' }, money(Pool.payout(state, g.id, b.id))))
                : h('td', { class: 'num cell-zero' }, '–');
            }),
            h('td', { class: 'num' }, all ? String(all) : h('span', { class: 'cell-zero' }, '–')));
        })),
        h('tfoot', null,
          h('tr', { id: 'bfoot-shares' },
            h('th', { scope: 'row' }, 'Shares bought'), h('td', null),
            state.bettors.map((b) => h('td', { class: 'num' }, String(Pool.heldBy(state, b.id)))),
            h('td', { class: 'num' }, String(Pool.total(state)))),
          h('tr', { id: 'bfoot-staked' },
            h('th', { scope: 'row' }, 'Staked'), h('td', null),
            state.bettors.map((b) => h('td', { class: 'num' }, money(Pool.heldBy(state, b.id) * state.sharePrice))),
            h('td', { class: 'num' }, money(Pool.pot(state)))))));

    return h('section', { class: 'view', id: 'view-board' },
      h('div', { class: 'toolbar', id: 'board-tools' },
        h('label', { class: 'check', for: 'board-all' },
          h('input', { type: 'checkbox', id: 'board-all', checked: ui.boardAll, 'data-change': 'setBoardAll' }),
          'Show the whole field (' + plural(state.golfers.length, 'golfer') + ')'),
        h('span', { class: 'count' }, plural(backed.length, 'golfer') + ' backed')),
      rows.length
        ? [table, h('p', { class: 'small muted' }, 'Each cell is the bettor’s shares on that golfer and what they collect if he wins. A bettor’s name opens their picks.')]
        : h('p', { class: 'empty', id: 'board-empty' }, 'Nobody holds a share yet. Buy some under Picks and they show up here.'));
  }

  function viewPayouts() {
    const pot = Pool.pot(state);
    const backed = state.golfers.filter((g) => Pool.onGolfer(state, g.id) > 0)
      .sort((a, b) => Pool.onGolfer(state, b.id) - Pool.onGolfer(state, a.id));
    const rest = state.golfers.filter((g) => Pool.onGolfer(state, g.id) === 0 && !g.wd);
    const winner = golferById(state.winner);
    const option = (g) => h('option', { value: g.id, selected: winner && g.id === winner.id }, g.name);

    let result = null;
    if (winner) {
      const all = Pool.onGolfer(state, winner.id);
      const holders = state.bettors.filter((b) => Pool.shares(state, winner.id, b.id) > 0);
      result = h('div', { class: 'panel', id: 'result' },
        h('h2', null, winner.name + ' wins', h('span', { class: 'tag tag-win' }, 'WINNER')),
        all
          ? h('ul', { class: 'meters', id: 'split' }, holders.map((b) => {
            const n = Pool.shares(state, winner.id, b.id);
            return h('li', { class: 'meter', id: 'split-' + b.id },
              h('span', { class: 'm-name' }, b.name),
              h('span', { class: 'm-bar' }, h('span', { class: 'm-fill', style: 'width:' + (n / all * 100).toFixed(2) + '%' })),
              h('span', { class: 'm-fig' }, plural(n, 'share') + ', ' + percent(n / all) + ' of the pot, ', h('strong', null, money(n / all * pot))));
          }))
          : h('p', { id: 'no-taker' }, 'Nobody holds a share on ' + winner.name + ', so the ' + money(pot) +
            ' pot has no taker. The sheet pays everyone $0 in that case; what happens to the pot is for the group to decide.'),
        h('div', { class: 'table-scroll', id: 'net-scroll' },
          h('table', { id: 'net' },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col' }, 'Bettor'), h('th', { scope: 'col', class: 'num' }, 'Staked'),
              h('th', { scope: 'col', class: 'num' }, 'Collects'), h('th', { scope: 'col', class: 'num' }, 'Net'))),
            h('tbody', null, state.bettors.map((b) => {
              const staked = Pool.heldBy(state, b.id) * state.sharePrice;
              const collects = Pool.payout(state, winner.id, b.id);
              const net = collects - staked;
              const cents = Math.round(net * 100);
              return h('tr', { id: 'net-' + b.id },
                h('th', { scope: 'row' }, b.name),
                h('td', { class: 'num' }, money(staked)),
                h('td', { class: 'num' }, money(collects)),
                h('td', { class: 'num ' + (cents > 0 ? 'net-up' : cents < 0 ? 'net-down' : 'muted') }, signedMoney(net)));
            })),
            h('tfoot', null, h('tr', null,
              h('th', { scope: 'row' }, 'Everyone'), h('td', { class: 'num' }, money(pot)),
              h('td', { class: 'num' }, money(all ? pot : 0)), h('td', { class: 'num' }, signedMoney(all ? 0 : -pot)))))));
    }

    return h('section', { class: 'view', id: 'view-payouts' },
      h('div', { class: 'toolbar', id: 'payout-tools' },
        h('div', { class: 'field' },
          h('label', { class: 'label', for: 'winner' }, 'Who won?'),
          h('select', { class: 'input', id: 'winner', 'data-change': 'setWinner' },
            h('option', { value: '', selected: !winner }, 'Not decided yet'),
            backed.length ? h('optgroup', { label: 'Golfers with shares' }, backed.map(option)) : null,
            rest.length ? h('optgroup', { label: 'Rest of the field' }, rest.map(option)) : null)),
        winner ? h('button', { type: 'button', class: 'btn', id: 'clear-winner', 'data-action': 'clearWinner' }, 'Clear the winner') : null),
      result || h('p', { class: 'muted', id: 'no-winner' }, 'Pick a golfer to see who collects and where each bettor ends up. Until then, the table below is every outcome that pays.'),
      h('h2', { id: 'outcomes-title' }, 'What each backed golfer pays'),
      backed.length
        ? h('div', { class: 'table-scroll', id: 'outcomes-scroll' },
          h('table', { id: 'outcomes' },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col' }, 'If he wins'), h('th', { scope: 'col', class: 'num' }, 'Odds'),
              h('th', { scope: 'col', class: 'num' }, 'Shares'), h('th', { scope: 'col' }, 'Who collects'))),
            h('tbody', null, backed.map((g) => h('tr', { id: 'out-' + g.id },
              h('th', { scope: 'row' }, g.name, state.winner === g.id ? h('span', { class: 'tag tag-win' }, 'WINNER') : null),
              h('td', { class: 'num muted' }, g.odds || ''),
              h('td', { class: 'num' }, String(Pool.onGolfer(state, g.id))),
              h('td', null, state.bettors.filter((b) => Pool.shares(state, g.id, b.id) > 0)
                .map((b) => b.name + ' ' + money(Pool.payout(state, g.id, b.id))).join(', ')))))))
        : h('p', { class: 'empty', id: 'outcomes-empty' }, 'Nobody holds a share yet, so no outcome pays. Buy some under Picks.'));
  }

  // A priced list that has been pulled or pasted, with what applying it would do.
  function oddsPreview(rows) {
    const loaded = ui.odds.loaded;
    const c = compareWithField(rows);
    const shortest = rows.filter((r) => r.odds).sort((a, b) => a.profit - b.profit).slice(0, 5)
      .map((r) => r.name + ' ' + r.odds).join(', ');
    const live = loaded.source === 'live';
    return h('div', { class: 'panel', id: 'odds-preview' },
      h('p', { id: 'odds-count' },
        h('strong', null, plural(rows.length, 'golfer') + (live ? ' priced for the ' + loaded.title : ' read from your list')),
        live ? ', pulled at ' + loaded.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.' : '.'),
      live && loaded.books.length > 1 ? h('div', { class: 'field' },
        h('label', { class: 'label', for: 'odds-book' }, 'Prices from'),
        h('select', { class: 'input', id: 'odds-book', 'data-change': 'setOddsBook' },
          h('option', { value: 'median', selected: ui.odds.book === 'median' }, 'Median of ' + loaded.books.length + ' sportsbooks'),
          loaded.books.map((b) => h('option', { value: b.key, selected: ui.odds.book === b.key }, b.title + ' (' + plural(b.prices.length, 'golfer') + ')')))) : null,
      shortest ? h('p', { class: 'small', id: 'odds-shortest' }, 'Shortest prices: ' + shortest + '.') : null,
      h('p', { class: 'small', id: 'odds-compare' },
        c.known + ' already in the field' + (c.fresh ? ', ' + c.fresh + ' new' : '') + '. ' +
        (c.missing
          ? plural(c.missing, 'golfer') + ' in the field ' + (c.missing === 1 ? 'is' : 'are') + ' not on this list' +
            (c.missingShares ? ' and ' + (c.missing === 1 ? 'holds ' : 'hold ') + plural(c.missingShares, 'share') : '') + '.'
          : 'Everyone in the field is on this list.')),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-primary', id: 'odds-update', 'data-action': 'updateOdds' }, 'Update odds, keep the field'),
        confirmable('replace-field', 'Replace the field with this list',
          c.missing ? 'Replace and drop ' + plural(c.missing, 'golfer') + (c.missingShares ? ' with ' + plural(c.missingShares, 'share') : '') : 'Replace the field',
          'replaceField'),
        h('button', { type: 'button', class: 'btn', id: 'odds-discard', 'data-action': 'discardOdds' }, 'Discard this list')));
  }

  function viewSetup() {
    const rows = loadedRows();
    return h('section', { class: 'view', id: 'view-setup' },
      h('div', { class: 'section', id: 'setup-pool' },
        h('h2', null, 'The pool'),
        h('div', { class: 'setup-grid' },
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'pool-name' }, 'Name of the pool'),
            h('input', { class: 'input', id: 'pool-name', type: 'text', maxlength: '80', value: state.title, 'data-change': 'setTitle' })),
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'event-name' }, 'Event'),
            h('input', { class: 'input', id: 'event-name', type: 'text', maxlength: '80', value: state.event, 'data-change': 'setEvent' })),
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'share-price' }, 'Price of a share, in dollars'),
            h('input', { class: 'input', id: 'share-price', type: 'text', inputmode: 'decimal', value: String(state.sharePrice), 'data-change': 'setPrice' }))),
        notice('pool')),

      h('div', { class: 'section', id: 'setup-bettors' },
        h('h2', null, 'Bettors'),
        h('ul', { class: 'rows', id: 'bettor-rows' }, state.bettors.map((b) => {
          const held = Pool.heldBy(state, b.id);
          return h('li', { class: 'row', id: 'sb-' + b.id },
            h('input', { class: 'input', id: 'bname-' + b.id, type: 'text', maxlength: '40', value: b.name, 'aria-label': 'Name of bettor ' + b.name, 'data-change': 'renameBettor', 'data-id': b.id }),
            h('span', { class: 'held' }, plural(held, 'share')),
            confirmable('rm-' + b.id, 'Remove', held ? 'Remove with ' + plural(held, 'share') : 'Remove ' + b.name, 'removeBettor', { id: b.id }));
        })),
        h('form', { class: 'add-form', id: 'add-bettor', 'data-submit': 'addBettor' },
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'new-bettor' }, 'New bettor'),
            h('input', { class: 'input', id: 'new-bettor', type: 'text', maxlength: '40', autocomplete: 'off', value: ui.draft.newBettor, 'data-input': 'draft', 'data-k': 'newBettor' })),
          h('button', { type: 'submit', class: 'btn btn-primary', id: 'add-bettor-go' }, 'Add bettor')),
        notice('bettors')),

      h('div', { class: 'section', id: 'setup-odds' },
        h('h2', null, 'Odds and the field'),
        h('p', { class: 'small muted' }, 'Load a priced list of golfers, then use it to refresh the odds or to swap in a whole new field. Shares stay with every golfer who remains.'),
        h('div', { class: 'add-form', id: 'odds-live' },
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'odds-sport' }, 'Tournament'),
            h('select', { class: 'input', id: 'odds-sport', 'data-change': 'setSport' }, Object.keys(TOURNAMENTS).map((key) =>
              h('option', { value: key, selected: key === ui.sport }, TOURNAMENTS[key])))),
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'odds-key' }, 'Odds API key'),
            h('input', { class: 'input', id: 'odds-key', type: 'password', autocomplete: 'off', spellcheck: 'false', value: oddsKey, 'data-change': 'setOddsKey' })),
          h('button', { type: 'button', class: 'btn btn-primary', id: 'odds-pull', disabled: ui.odds.busy, 'data-action': 'pullOdds' }, ui.odds.busy ? 'Pulling…' : 'Pull live odds')),
        h('p', { class: 'small muted' }, 'Live prices come from The Odds API, which covers the four majors. A free key allows 500 pulls a month. The key is kept in this browser and sent only to that service. ',
          h('a', { href: 'https://the-odds-api.com/', target: '_blank', rel: 'noopener', id: 'odds-get-key' }, 'Get a key')),
        h('div', { class: 'field' },
          h('label', { class: 'label', for: 'odds-text' }, 'Or paste a list: one golfer per line, price last'),
          h('textarea', { class: 'input', id: 'odds-text', rows: '4', autocomplete: 'off', spellcheck: 'false', placeholder: 'Scottie Scheffler 9/2\nRory McIlroy +650', value: ui.draft.oddsText, 'data-input': 'draft', 'data-k': 'oddsText' })),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn', id: 'odds-read', 'data-action': 'readOddsText' }, 'Read this list')),
        notice('odds'),
        rows ? oddsPreview(rows) : null),

      h('div', { class: 'section', id: 'setup-next' },
        h('h2', null, 'Next tournament'),
        h('p', { class: 'small muted', id: 'next-what' },
          'Starting a new event keeps the bettors and the share price, and clears every share and the winner. ' +
          (rows ? 'The ' + plural(rows.length, 'golfer') + ' loaded above become the new field.'
            : 'To swap in a new field at the same time, load a priced list above first.')),
        h('div', { class: 'add-form', id: 'next-form' },
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'next-event' }, 'Name of the next event'),
            h('input', { class: 'input', id: 'next-event', type: 'text', maxlength: '80', autocomplete: 'off', placeholder: '2027 Masters', value: ui.draft.nextEvent, 'data-input': 'draft', 'data-k': 'nextEvent' })),
          confirmable('next', 'Start the next tournament', 'Start it and clear ' + plural(Pool.total(state), 'share'), 'startNext')),
        notice('next')),

      h('div', { class: 'section', id: 'setup-field' },
        h('h2', null, 'Edit the field by hand'),
        h('form', { class: 'add-form', id: 'add-golfer', 'data-submit': 'addGolfer' },
          h('div', { class: 'field' },
            h('label', { class: 'label', for: 'new-golfer' }, 'New golfer'),
            h('input', { class: 'input', id: 'new-golfer', type: 'text', maxlength: '60', autocomplete: 'off', value: ui.draft.newGolfer, 'data-input': 'draft', 'data-k': 'newGolfer' })),
          h('div', { class: 'field field-odds' },
            h('label', { class: 'label', for: 'new-odds' }, 'Odds'),
            h('input', { class: 'input', id: 'new-odds', type: 'text', maxlength: '12', placeholder: '60/1', autocomplete: 'off', value: ui.draft.newOdds, 'data-input': 'draft', 'data-k': 'newOdds' })),
          h('button', { type: 'submit', class: 'btn btn-primary', id: 'add-golfer-go' }, 'Add golfer')),
        notice('field'),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn', id: 'field-toggle', 'aria-expanded': String(ui.fieldOpen), 'aria-controls': 'field-rows', 'data-action': 'toggleField' },
            (ui.fieldOpen ? 'Hide' : 'Edit') + ' the ' + plural(state.golfers.length, 'golfer'))),
        ui.fieldOpen ? h('ul', { class: 'rows', id: 'field-rows' }, state.golfers.map((g) => {
          const all = Pool.onGolfer(state, g.id);
          return h('li', { class: 'row', id: 'sg-' + g.id },
            h('input', { class: 'input', id: 'gname-' + g.id, type: 'text', maxlength: '60', value: g.name, 'aria-label': 'Name of ' + g.name, 'data-change': 'editGolfer', 'data-id': g.id, 'data-field': 'name' }),
            h('input', { class: 'input input-odds', id: 'godds-' + g.id, type: 'text', maxlength: '12', value: g.odds || '', 'aria-label': 'Odds on ' + g.name, 'data-change': 'editGolfer', 'data-id': g.id, 'data-field': 'odds' }),
            h('label', { class: 'check', for: 'gwd-' + g.id },
              h('input', { type: 'checkbox', id: 'gwd-' + g.id, checked: !!g.wd, 'data-change': 'editGolfer', 'data-id': g.id, 'data-field': 'wd' }), 'Withdrawn'),
            confirmable('rm-' + g.id, 'Remove', all ? 'Remove with ' + plural(all, 'share') : 'Remove ' + g.name, 'removeGolfer', { id: g.id }));
        })) : null),

      h('div', { class: 'section', id: 'setup-data' },
        h('h2', null, 'Keep or move the pool'),
        h('p', { class: 'small muted' }, 'Changes are saved in this browser only. To keep a copy, or to carry the pool to another device, copy it as text and load it there.'),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-primary', id: 'export-go', 'data-action': 'exportPool' }, 'Copy pool as text')),
        ui.exportText ? h('textarea', { class: 'input', id: 'export-text', readonly: true, rows: '4', 'aria-label': 'The pool as text', value: ui.exportText }) : null,
        h('div', { class: 'field' },
          h('label', { class: 'label', for: 'import-text' }, 'Load a pool from text'),
          h('textarea', { class: 'input', id: 'import-text', rows: '4', autocomplete: 'off', spellcheck: 'false', value: ui.draft.importText, 'data-input': 'draft', 'data-k': 'importText' })),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn', id: 'import-go', 'data-action': 'importPool' }, 'Replace the pool with this text')),
        notice('data'),
        h('div', { class: 'btn-row' },
          confirmable('clear', 'Clear every share', 'Clear all ' + plural(Pool.total(state), 'share'), 'clearShares'),
          confirmable('reset', 'Reset to the 2021 sheet', 'Reset now', 'resetPool')),
        previous ? h('p', { class: 'small', id: 'previous' },
          'Kept from before the last big change: ' + (previous.event || 'the earlier pool') + ', ' +
          plural(Pool.total(previous), 'share') + ' on a field of ' + previous.golfers.length + '. ',
          h('button', { type: 'button', class: 'btn-link', id: 'previous-back', 'data-action': 'restorePrevious' }, 'Bring it back')) : null));
  }

  /* ---------- render and events ---------- */

  const root = document.getElementById('app');
  const views = { picks: viewPicks, board: viewBoard, payouts: viewPayouts, setup: viewSetup };

  function render() {
    if (!bettorById(ui.bettor)) ui.bettor = busiestBettor();
    const view = currentView();
    const focused = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '';
    const next = h('div', null, viewHeader(), viewTabs(view), h('main', { class: 'wrap main', id: 'main' }, views[view]()));
    morphChildren(root, next);
    const target = document.getElementById(ui.focus || focused);
    if (target && target !== document.activeElement) target.focus({ preventScroll: true });
    ui.focus = null;
    saveUi();
  }

  function run(name, data, el) {
    const action = actions[name];
    if (!action) return;
    if (name !== 'askConfirm') ui.confirm = null;
    ui.notice = null;
    if (action(data, el)) save();
    render();
  }

  root.addEventListener('click', function (e) {
    const el = e.target.closest('[data-action]');
    if (el && root.contains(el) && !el.disabled) run(el.dataset.action, el.dataset, el);
  });
  root.addEventListener('change', function (e) {
    if (!e.target.dataset.change) return;
    committing = e.target.id;
    try { run(e.target.dataset.change, e.target.dataset, e.target); } finally { committing = ''; }
  });
  root.addEventListener('input', function (e) {
    const name = e.target.dataset.input;
    if (!name || !actions[name]) return;
    actions[name](e.target.dataset, e.target);
    if (name !== 'draft') render();   // drafts only need remembering
  });
  root.addEventListener('submit', function (e) {
    e.preventDefault();
    if (e.target.dataset.submit) run(e.target.dataset.submit, e.target.dataset, e.target);
  });
  window.addEventListener('hashchange', function () { ui.confirm = null; ui.notice = null; render(); });

  // Handy for checking sums and price reading in the console.
  window.CarcosaPool = Pool;
  window.CarcosaOdds = { profit: oddsProfit, fraction: toFraction, parse: parseOddsText, read: readOddsApi, list: priceList };
  render();
})();
