// Token Radar dashboard, model radar-2. Reads window.RADAR from ../data.js and renders the
// ranked board, filters, per-protocol detail and the model panel. No network: everything
// shown comes from data.js, and farm steps are rendered verbatim from the snapshot.
(function () {
  'use strict';

  // Bail out quietly when the snapshot is missing: this page is a static view of data.js.
  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !DATA.rows || !app) {
    if (app) app.innerHTML = '<p class="loading">No radar snapshot found. This page reads ../data.js.</p>';
    return;
  }
  var MODEL = DATA.model || {};

  // --- Formatting helpers -------------------------------------------------
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(digits === undefined ? 2 : digits);
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function chainsOf(r) { return (r.chains || []).filter(Boolean); }
  function chainLabel(r) { var c = chainsOf(r); return c.length ? c.slice(0, 2).join(', ') : 'an unnamed chain'; }

  // --- The model, recomputed in the page ----------------------------------
  // Same arithmetic the snapshot used: peer multiple from the row, growth from the
  // clamped 7d change, maturity from age, breadth from chain count.
  function recompute(row) {
    var growthPct = clamp(row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d, MODEL.growth_floor, MODEL.growth_cap);
    var growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var maturityMult = MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    var breadthMult = 1 + MODEL.breadth_per_chain * Math.min(Math.max(chainsOf(row).length - 1, 0), MODEL.breadth_max_chains);
    var implied = Math.max(1, Math.round(row.tvl_usd * row.peer_multiple * growthMult * maturityMult * breadthMult));
    return { growthPct: growthPct, growthMult: growthMult, maturityMult: maturityMult, breadthMult: breadthMult, implied: implied, age: age };
  }

  // The watchlist itself, as the model lists it: coverage and the watchlist-only
  // toggle count membership, never a TVL cut — protocols above the floor can still
  // be off the watchlist (bridges, staked products, exchanges).
  var WATCHLIST = {};
  (DATA.watchlist || []).forEach(function (s) { WATCHLIST[s] = true; });
  var state = { q: '', category: 'all', chain: 'all', watchlist: false, tab: 'pre', sort: 'rank', dir: 1, selected: null };

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q') !== null) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlist = true;
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlist) params.set('watchlist', '1');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  // Filters compose: search, category, chain and the watchlist toggle all apply.
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && chainsOf(r).indexOf(state.chain) < 0) return false;
      if (state.watchlist && !WATCHLIST[r.slug]) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, chainsOf(r).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function visibleLive() {
    var q = state.q.trim().toLowerCase();
    return (DATA.live || []).filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && chainsOf(r).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, chainsOf(r).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortValue(r, key) {
    if (key === 'rank') return r.rank;
    if (key === 'name') return (r.name || '').toLowerCase();
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'growth') return r.change_7d === null || r.change_7d === undefined ? -Infinity : r.change_7d;
    if (key === 'age') return r.age_days === null || r.age_days === undefined ? Infinity : r.age_days;
    return r.implied_value_usd;
  }
  function sortRows(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av = sortValue(a, key), bv = sortValue(b, key);
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.rank - b.rank;
    });
  }
  function uniqueSorted(values) {
    return Array.from(new Set(values.filter(Boolean))).sort(function (a, b) { return a.localeCompare(b); });
  }

  // --- Header, lede and controls -------------------------------------------
  function headerHtml() {
    return '<header class="top">' +
      '<div class="brand"><span class="mark" aria-hidden="true"></span>' +
      '<span class="brand-name">Token <em>Radar</em></span></div>' +
      '<div class="top-meta">' +
      '<span>Snapshot <b>' + esc(DATA.as_of) + '</b></span>' +
      '<span>Source: <b>' + esc(DATA.source || 'DefiLlama') + '</b></span>' +
      '<span><b>' + esc(DATA.model_version) + '</b> model</span>' +
      '</div></header>';
  }
  function ledeHtml() {
    var covered = DATA.rows.filter(function (r) { return !!WATCHLIST[r.slug]; }).length;
    return '<section class="lede"><div>' +
      '<h1>' + esc(DATA.board_size) + ' pre-token protocols, ranked by implied value</h1>' +
      '<p>The watchlist is the floor: every protocol with at least ' + fmtUsd(DATA.floor_usd) +
      ' of TVL and no token on record. The early radar adds ' + esc(DATA.early_size) +
      ' pre-token protocols below that floor. Implied value is a model estimate, not a price — ' +
      'open a row to see every input that produced its number.</p></div>' +
      '<div class="facts">' +
      '<div class="fact"><b>' + covered + ' / ' + esc(DATA.watchlist_size) + '</b><span>Watchlist covered</span></div>' +
      '<div class="fact"><b>' + esc(DATA.board_size) + '</b><span>Pre-token rows scored</span></div>' +
      '<div class="fact"><b>' + esc(DATA.early_size) + '</b><span>Early rows below the floor</span></div>' +
      '<div class="fact"><b>' + esc(DATA.live_size) + '</b><span>Live-token protocols set aside</span></div>' +
      '</div></section>';
  }
  function optionsHtml(values, current, allLabel) {
    var out = '<option value="all"' + (current === 'all' ? ' selected' : '') + '>' + esc(allLabel) + '</option>';
    values.forEach(function (v) {
      out += '<option value="' + esc(v) + '"' + (current === v ? ' selected' : '') + '>' + esc(v) + '</option>';
    });
    return out;
  }
  function controlsHtml(countText) {
    var categories = uniqueSorted(DATA.rows.map(function (r) { return r.category; }).concat((DATA.live || []).map(function (r) { return r.category; })));
    var chains = uniqueSorted(DATA.rows.reduce(function (a, r) { return a.concat(chainsOf(r)); }, []).concat((DATA.live || []).reduce(function (a, r) { return a.concat(chainsOf(r)); }, [])));
    return '<div class="controls">' +
      '<div class="field"><label for="q">Search</label>' +
      '<input type="search" id="q" placeholder="Search name, slug, category or chain" value="' + esc(state.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label>' +
      '<select id="category" aria-label="Filter by category">' + optionsHtml(categories, state.category, 'All categories') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label>' +
      '<select id="chain" aria-label="Filter by chain">' + optionsHtml(chains, state.chain, 'All chains') + '</select></div>' +
      '<div class="field"><span>Scope</span>' +
      '<label class="toggle"><input type="checkbox" id="watchlist"' + (state.watchlist ? ' checked' : '') + '><span>Watchlist only</span></label></div>' +
      '<div class="field"><span>Token status</span><div class="tabs" role="group" aria-label="Token status">' +
      '<button type="button" data-tab="pre" aria-pressed="' + (state.tab === 'pre') + '">Pre-token</button>' +
      '<button type="button" data-tab="live" aria-pressed="' + (state.tab === 'live') + '">Live token</button>' +
      '</div></div>' +
      '<span class="count">' + esc(countText) + '</span>' +
      '</div>';
  }

  // --- Board table -----------------------------------------------------------
  function sortHeaderHtml(key, label) {
    var arrow = state.sort === key ? '<span class="arrow" aria-hidden="true">' + (state.dir < 0 ? '&#9660;' : '&#9650;') + '</span>' : '';
    return '<th scope="col"><button type="button" data-sort="' + key + '">' + esc(label) + ' ' + arrow + '</button></th>';
  }
  function emptyHtml() {
    return '<div class="panel"><div class="empty">' +
      '<h2>No protocol matches those filters</h2>' +
      '<p>Clear the search, pick another category or chain, or switch the watchlist toggle off to see the board again.</p>' +
      '<button class="button primary" type="button" data-clear="1">Clear filters</button>' +
      '</div></div>';
  }
  function boardHtml() {
    var list = sortRows(visibleRows());
    if (list.length === 0) return emptyHtml();
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd || 1; }));
    var rows = list.map(function (r) {
      var growth = r.change_7d === null || r.change_7d === undefined ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null || r.change_7d === undefined ? '' : (r.change_7d >= 0 ? ' pos' : ' neg');
      return '<tr data-slug="' + esc(r.slug) + '" data-selected="' + (state.selected === r.slug) + '" tabindex="0">' +
        '<td class="rank">' + esc(r.rank) + '</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc(chainLabel(r)) + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num' + growthClass + '">' + growth + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td><div class="implied"><div class="bar" aria-hidden="true"><i style="width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%"></i></div>' +
        '<span class="num">' + fmtUsd(r.implied_value_usd) + '</span></div></td>' +
        '<td><span class="badge">no token</span></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption class="sub">Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.</caption>' +
      '<thead><tr>' + sortHeaderHtml('rank', 'Rank') + sortHeaderHtml('name', 'Protocol') +
      sortHeaderHtml('tvl', 'TVL') + sortHeaderHtml('growth', '7d') + sortHeaderHtml('age', 'Age') +
      sortHeaderHtml('implied', 'Implied value') + '<th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  }

  // --- Live-token table ------------------------------------------------------
  function liveHtml() {
    var list = visibleLive();
    if (list.length === 0) return emptyHtml();
    var rows = list.map(function (r) {
      var growthClass = r.change_7d === null || r.change_7d === undefined ? '' : (r.change_7d >= 0 ? ' pos' : ' neg');
      return '<tr class="static">' +
        '<td class="num">live</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc(chainLabel(r)) + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num' + growthClass + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td><span class="badge live">already trades</span></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption class="sub">Already trades — market cap is a fact, not a model. These protocols are set aside from the pre-token ranking.</caption>' +
      '<thead><tr><th scope="col">Status</th><th scope="col">Protocol</th><th scope="col">TVL</th><th scope="col">7d</th><th scope="col">Market cap</th><th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  }

  // --- Model panel -----------------------------------------------------------
  function modelHtml() {
    var m = MODEL;
    return '<section class="panel model"><h2>How implied value is computed</h2>' +
      '<p class="sub">One function scores every row from the snapshot figures. No protocol name is special-cased, and no row is hand-picked.</p>' +
      '<div class="formula">implied = round( tvl_usd &times; <b>peer_multiple</b> &times; <b>growthMult</b> &times; <b>maturityMult</b> &times; <b>breadthMult</b> )</div>' +
      '<ul class="factors">' +
      '<li><b>peer_multiple</b> — the median mcap / TVL of live-token protocols in the same category, when at least ' + esc(m.peer_min_count) + ' such peers exist. With fewer peers the global median over all live-token protocols applies. The multiple is clamped to ' + fmtMult(m.peer_floor) + ' – ' + fmtMult(m.peer_cap) + '.</li>' +
      '<li><b>growthMult</b> = 1 + clamp(change_7d, ' + esc(m.growth_floor) + ', ' + esc(m.growth_cap) + ') / 100 &times; ' + esc(m.growth_weight) + ' — a rising week lifts the value, a falling week cuts it, and the clamp keeps one wild week from dominating.</li>' +
      '<li><b>maturityMult</b> = ' + esc(m.maturity_floor) + ' + min(age_days, ' + esc(m.maturity_days) + ') / ' + esc(m.maturity_days) + ' &times; ' + esc(m.maturity_range) + ' — older protocols with no token score higher, up to ' + esc(m.maturity_days) + ' days. An unknown age counts as ' + esc(m.unknown_age_days) + ' days.</li>' +
      '<li><b>breadthMult</b> = 1 + ' + esc(m.breadth_per_chain) + ' &times; min(chains &minus; 1, ' + esc(m.breadth_max_chains) + ') — each extra chain adds a little, capped at ' + esc(m.breadth_max_chains) + ' extra chains.</li>' +
      '</ul>' +
      '<p class="caveats">Implied value is an estimate, not a price: it says what a protocol would be worth if it traded at its peers&rsquo; valuation, nothing more. &ldquo;No token&rdquo; means ' + esc(DATA.source || 'DefiLlama') + ' records no token for the protocol — that is a record, not proof that none exists. The snapshot is frozen at ' + esc(DATA.as_of) + ' and does not update.</p>' +
      '</section>';
  }

  // --- Detail dialog ---------------------------------------------------------
  var dialog = document.createElement('dialog');
  dialog.className = 'detail';
  dialog.id = 'detail';
  document.body.appendChild(dialog);
  dialog.addEventListener('close', function () {
    state.selected = null;
    writeHash();
    render();
  });

  // Split a farm step into its action and its "Cost: ... Time: ..." tail; the tail
  // renders as a smaller cost line. Steps are rendered verbatim from the snapshot.
  function stepHtml(step) {
    var at = step.indexOf(' Cost: ');
    var action = at >= 0 ? step.slice(0, at) : step;
    var tail = at >= 0 ? step.slice(at + 1) : '';
    return '<li><span class="step-action">' + esc(action) + '</span>' +
      (tail ? '<span class="step-cost">' + esc(tail) + '</span>' : '') + '</li>';
  }
  function peerNoteHtml(row) {
    if (row.peer_category) {
      return 'median mcap / TVL of ' + esc(row.peer_count) + ' live ' + esc(row.peer_category) + ' peers';
    }
    return 'global fallback: median mcap / TVL of ' + esc(row.peer_count) + ' live-token protocols across all categories';
  }
  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    var c = recompute(row);
    var match = c.implied === row.implied_value_usd;
    var diff = Math.abs(c.implied - row.implied_value_usd);
    var steps = (row.farm_steps || []).map(stepHtml).join('');
    dialog.innerHTML = '<div class="detail-body">' +
      '<div class="detail-head"><div>' +
      '<span class="rank-chip">Rank ' + esc(row.rank) + ' of ' + esc(DATA.board_size) + ' &middot; <span class="badge">no token</span></span>' +
      '<h2 id="detail-title">' + esc(row.name) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' on ' + esc(chainsOf(row).join(', ') || 'an unnamed chain') + '</p>' +
      '</div><button class="close" type="button" data-close="1" aria-label="Close details">Close</button></div>' +
      '<section class="detail-section"><h3>Model breakdown</h3>' +
      '<table class="breakdown"><tbody>' +
      '<tr><th scope="row">TVL</th><td class="num">' + fmtUsd(row.tvl_usd) + '</td></tr>' +
      '<tr><th scope="row">Peer multiple</th><td class="num">' + fmtMult(row.peer_multiple) + '<span class="note">' + peerNoteHtml(row) + '</span></td></tr>' +
      '<tr><th scope="row">7d growth</th><td class="num">' + fmtPct(row.change_7d) + '<span class="note">growth multiplier ' + fmtMult(c.growthMult, 4) + ' (clamped 7d change ' + fmtPct(c.growthPct) + ')</span></td></tr>' +
      '<tr><th scope="row">Age with no token</th><td class="num">' + fmtAge(row.age_days) + '<span class="note">maturity multiplier ' + fmtMult(c.maturityMult, 4) + ' (age ' + esc(c.age) + ' days)</span></td></tr>' +
      '<tr><th scope="row">Chains</th><td class="num">' + esc(chainsOf(row).length) + '<span class="note">breadth multiplier ' + fmtMult(c.breadthMult, 4) + '</span></td></tr>' +
      '<tr class="total"><th scope="row">Implied value</th><td class="num">' + fmtUsd(row.implied_value_usd) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="check">Recomputed here from the same figures: ' + fmtUsd(row.tvl_usd) + ' &times; ' + fmtMult(row.peer_multiple, 4) + ' &times; ' + fmtMult(c.growthMult, 4) + ' &times; ' + fmtMult(c.maturityMult, 4) + ' &times; ' + fmtMult(c.breadthMult, 4) + ' = <b>' + fmtUsd(c.implied) + '</b>. ' +
      (match ? '<span class="match">Matches the board&rsquo;s ' + fmtUsd(row.implied_value_usd) + '.</span>'
        : '<span class="mismatch">Differs from the board&rsquo;s ' + fmtUsd(row.implied_value_usd) + ' by ' + fmtUsd(diff) + ' — the snapshot and the board disagree.</span>') +
      ' This is an estimate, not a price.</p></section>' +
      '<section class="detail-section"><h3>Farm plan</h3><ol class="steps">' + steps + '</ol></section>' +
      '</div>';
    if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  // --- Render and events -------------------------------------------------------
  function render() {
    var countText = state.tab === 'pre'
      ? visibleRows().length + ' of ' + DATA.board_size + ' rows'
      : visibleLive().length + ' live-token protocols';
    app.innerHTML = '<div class="shell">' + headerHtml() + ledeHtml() + controlsHtml(countText) +
      (state.tab === 'pre' ? boardHtml() : liveHtml()) + modelHtml() + '</div>';
    app.setAttribute('aria-busy', 'false');
    if (state.selected) openDetail(state.selected);
  }

  app.addEventListener('click', function (e) {
    var t = e.target;
    var sortBtn = t.closest ? t.closest('[data-sort]') : null;
    if (sortBtn) {
      var key = sortBtn.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'name' || key === 'rank') ? 1 : -1; }
      render();
      return;
    }
    var tabBtn = t.closest ? t.closest('[data-tab]') : null;
    if (tabBtn) { state.tab = tabBtn.getAttribute('data-tab'); render(); return; }
    if (t.closest && t.closest('[data-clear]')) {
      state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlist = false;
      writeHash(); render(); return;
    }
    var row = t.closest ? t.closest('tr[data-slug]') : null;
    if (row) openDetail(row.getAttribute('data-slug'));
  });
  app.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest) {
      var row = e.target.closest('tr[data-slug]');
      if (row) { e.preventDefault(); openDetail(row.getAttribute('data-slug')); }
    }
  });
  app.addEventListener('input', function (e) {
    if (e.target.id === 'q') { state.q = e.target.value; writeHash(); render(); }
  });
  app.addEventListener('change', function (e) {
    if (e.target.id === 'category') { state.category = e.target.value; writeHash(); render(); }
    else if (e.target.id === 'chain') { state.chain = e.target.value; writeHash(); render(); }
    else if (e.target.id === 'watchlist') { state.watchlist = e.target.checked; writeHash(); render(); }
  });
  dialog.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('[data-close]')) dialog.close();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });

  readHash();
  render();
})();
