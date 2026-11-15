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
  const SORTS = { sheet: 'Sheet order', odds: 'Shortest odds', name: 'Name', shares: 'Most shares' };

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
      draft: { importText: '', newBettor: '', newGolfer: '', newOdds: '' },
    };
  }

  let state = loadPool();
  const ui = loadUi();

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* keep working unsaved */ }
  }
  function saveUi() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({
        bettor: ui.bettor, sort: ui.sort, backedOnly: ui.backedOnly, boardAll: ui.boardAll,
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
  // "60/1" -> 60, so shorter odds sort first; golfers without odds go last.
  function oddsValue(odds) {
    const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(odds || '');
    return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : Infinity;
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
      state = next;
      ui.draft.importText = '';
      ui.exportText = '';
      ui.bettor = null;
      note('data', 'Loaded: ' + plural(state.bettors.length, 'bettor') + ', ' + plural(state.golfers.length, 'golfer') + ', ' + plural(Pool.total(state), 'share') + '.');
      return true;
    },
    clearShares() {
      state.shares = Object.create(null);
      state.winner = null;
      note('data', 'Every share is cleared. Bettors and the field are unchanged.');
      return true;
    },
    resetPool() {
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
  function morph(live, next) {
    Array.from(live.attributes).forEach((a) => { if (!next.hasAttribute(a.name)) live.removeAttribute(a.name); });
    Array.from(next.attributes).forEach((a) => { if (live.getAttribute(a.name) !== a.value) live.setAttribute(a.name, a.value); });
    const tag = live.tagName;
    const nextValue = next.value;   // read before its children move into the live tree
    if (tag === 'INPUT' && (live.type === 'checkbox' || live.type === 'radio')) {
      if (live.checked !== next.checked) live.checked = next.checked;
    } else if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (live.value !== nextValue) live.value = nextValue;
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
      h('div', { class: 'golfer-head', id: 'golfer-head', 'aria-hidden': 'true' },
        h('span', { class: 'num' }, 'Rank'), h('span', null, 'Golfer'), h('span', { class: 'num' }, 'Odds'),
        h('span', null, 'Shares'), h('span', { class: 'num' }, 'All shares'), h('span', { class: 'num' }, 'Cut'),
        h('span', { class: 'num' }, 'Pays')),
      rows.length
        ? h('ul', { class: 'golfers', id: 'golfers' }, rows.map((g) => pickRow(g, me)))
        : h('p', { class: 'empty', id: 'golfers-empty' }, query
          ? 'No golfer in the field matches “' + ui.query.trim() + '”.'
          : 'Nobody holds a share yet. Untick “Only golfers with shares” to see the field.'));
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

  function viewSetup() {
    return h('section', { class: 'view', id: 'view-setup' },
      h('div', { class: 'section', id: 'setup-pool' },
        h('h2', null, 'The pool'),
        h('div', { class: 'setup-grid' },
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

      h('div', { class: 'section', id: 'setup-field' },
        h('h2', null, 'The field'),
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
          confirmable('reset', 'Reset to the 2021 sheet', 'Reset and lose these changes', 'resetPool'))));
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
    if (e.target.dataset.change) run(e.target.dataset.change, e.target.dataset, e.target);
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

  window.CarcosaPool = Pool;   // handy for checking sums in the console
  render();
})();
