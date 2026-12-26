/* Screens, board drawing and input. */
(function () {
  const { RULES, RESOURCES, SEASONS, CHARACTERS, SPACES, CARDS, money: vnd } = DDData;
  const RES = Object.keys(RESOURCES), CHARS = Object.keys(CHARACTERS);
  const PAWN = { weaver: '\u{1F9F6}', shrimp: '\u{1F990}', fish: '\u{1F41F}', teacher: '\u{1F4D6}' };
  const GLYPH = { action: '\u26A0\uFE0F', market: '\u{1F6D2}', skip: '\u{1F37A}', travel: '\u{1F9ED}', seedbank: '\u{1F331}', temple: '\u{1F3B2}', insurance: '\u{1F6E1}\uFE0F' };
  const DIE = ['', '\u2680', '\u2681', '\u2682', '\u2683', '\u2684', '\u2685'];

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = r => '<svg class="ic" role="img" aria-label="' + RESOURCES[r] + '"><use href="#i-' + r + '"/></svg>';

  let room = null, view = null, info = null, busy = 0, lastMoveId = 0;
  const shown = {}; // seat -> space where the pawn is drawn

  /* Identity lives in this tab, so a refresh keeps your seat and a second tab is a second player. */
  const session = (() => { try { return JSON.parse(sessionStorage.getItem('dd')) || {}; } catch (e) { return {}; } })();
  if (!session.cid) session.cid = DDNet.randomId(8);
  const keep = () => sessionStorage.setItem('dd', JSON.stringify(session));
  keep();

  function toast(text) {
    const t = $('toast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
  }
  function show(screen) {
    if ($(screen).hidden) scrollTo(0, 0);
    ['home', 'lobby', 'game'].forEach(s => { $(s).hidden = s !== screen; });
  }

  /* ---------- connecting ---------- */
  const common = () => ({ me: session.cid, name: session.name, onView, onError: e => { busy = 0; toast(e); if (view && view.game) renderGame(); }, onStatus });

  function onStatus(s) {
    const text = { ok: '', offline: 'Connection lost. Reconnecting\u2026', finding: 'Looking for the host\u2026', nohost: 'Can\u2019t reach the host. The game continues when they are back.' }[s];
    $('status').textContent = text; $('status').hidden = !text;
  }
  function host(saved) {
    room = DDRoom.createHost(Object.assign(common(), { saved }));
    session.code = room.code; session.role = 'host'; keep();
    history.replaceState(null, '', '#' + room.code);
  }
  function resume(saved) { // the host may be on a new tab, so carry the host seat over
    const mine = saved.players.find(p => p.cid === saved.host);
    if (mine) { mine.cid = session.cid; session.name = mine.name; }
    saved.host = session.cid;
    host(saved);
  }
  function guest(code) {
    session.code = code; session.role = 'guest'; keep();
    history.replaceState(null, '', '#' + code);
    onStatus('finding');
    room = DDRoom.createGuest(Object.assign(common(), { code }));
  }
  function leave() {
    if (room) room.close();
    room = null; view = null; lastMoveId = 0;
    Object.keys(shown).forEach(k => delete shown[k]);
    delete session.code; delete session.role; keep();
    history.replaceState(null, '', location.pathname);
    onStatus('ok'); renderHome();
  }

  function onView(v) {
    view = v; busy = 0;
    if (v.game) renderGame(); else { lastMoveId = 0; Object.keys(shown).forEach(k => delete shown[k]); renderLobby(); }
  }

  /* ---------- home ---------- */
  function renderHome() {
    show('home');
    document.title = 'Delta Dynasty';
    const code = location.hash.slice(1).toUpperCase();
    $('name').value = session.name || '';
    if (/^[A-Z2-9]{6}$/.test(code)) $('code').value = code;
    const saved = DDRoom.loadSaved();
    $('resume').hidden = !saved;
    if (saved) $('resume').textContent = 'Resume hosting room ' + saved.code;
  }
  function takeName() {
    const n = $('name').value.trim();
    if (!n) { toast('Enter your name first.'); $('name').focus(); return false; }
    session.name = n.slice(0, 16); keep();
    return true;
  }
  $('create').onclick = () => { if (takeName()) host(null); };
  $('resume').onclick = () => resume(DDRoom.loadSaved());
  $('joinForm').onsubmit = e => {
    e.preventDefault();
    const code = $('code').value.trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(code)) return toast('Room codes have 6 letters and numbers.');
    if (takeName()) guest(code);
  };
  $('localForm').innerHTML = CHARS.map(c => '<div class="seat ' + c + '"><span>' + PAWN[c] + ' ' + CHARACTERS[c].name +
    '</span><input name="' + c + '" maxlength="16" placeholder="Not playing" aria-label="' + CHARACTERS[c].name + ' player name">' +
    '<label><input type="checkbox" name="bot-' + c + '"> Bot</label></div>').join('') + '<button>Start on this device</button>';
  $('localForm').onchange = e => {
    if (e.target.type !== 'checkbox') return;
    const field = $('localForm').elements[e.target.name.slice(4)];
    field.disabled = e.target.checked;
    field.placeholder = e.target.checked ? DDBot.NAMES[field.name] : 'Not playing';
    if (e.target.checked) field.value = '';
  };
  $('localForm').onsubmit = e => {
    e.preventDefault();
    const f = e.target.elements;
    const list = CHARS.map(c => ({ char: c, name: f[c].value.trim(), bot: f['bot-' + c].checked })).filter(p => p.name || p.bot);
    if (!list.some(p => !p.bot)) return toast('Enter a name for at least 1 character.');
    if (list.length < 2) return toast('Add a second name or a bot.');
    room = DDRoom.createHost(Object.assign(common(), { local: true }));
    room.setLocalPlayers(list);
    room.send({ t: 'start' });
  };

  /* ---------- lobby ---------- */
  function renderLobby() {
    show('lobby');
    const mine = view.players.find(p => p.cid === session.cid), isHost = room.isHost;
    $('lobbyCode').textContent = view.code;
    $('seats').innerHTML = CHARS.map(c => {
      const p = view.players.find(q => q.char === c), C = CHARACTERS[c];
      return '<article class="card ' + c + '"><h3>' + PAWN[c] + ' ' + C.name + '</h3><p>' + esc(C.story) + '</p>' +
        '<p><b>Starts with</b> ' + costs(C.start) + '</p>' +
        '<p><b>Home bonus</b> +1 ' + RESOURCES[C.bonus] + '</p>' +
        C.milestones.map(m => '<p><b>' + m.name + '</b> ' + costs(m.cost) + '</p>').join('') +
        '<footer>' + (p ? '<strong>' + esc(p.name) + (p === mine ? ' (you)' : '') + (p.online ? '' : ' (away)') + '</strong>' +
          (isHost && p !== mine ? '<button class="small" data-kick="' + esc(p.cid) + '">Remove</button>' : '')
          : (mine ? '<button data-char="' + c + '" aria-label="Play as ' + C.name + '">Play this</button>' : '<span>Open</span>') +
            (isHost ? '<button class="small quiet" data-bot="' + c + '">Add bot</button>' : '')) + '</footer></article>';
    }).join('');
    $('first').innerHTML = view.players.map(p => '<option value="' + p.char + '"' + (p.char === view.first ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
    $('first').disabled = !isHost;
    $('start').hidden = !isHost;
    $('start').disabled = view.players.length < 2;
    $('lobbyNote').textContent = !mine ? 'This room is full, so you are watching.' : view.players.length < 2 ? (isHost ? 'Wait for friends to join, or add a bot.' : 'Waiting for more players to join.') : isHost ? '' : 'Waiting for the host to start.';
  }
  const costs = o => '<span class="costs">' + RES.filter(r => o[r]).map(r => '<span>' + o[r] + icon(r) + '</span>').join('') + '</span>';
  $('seats').onclick = e => {
    const b = e.target.closest('button');
    if (b) room.send(b.dataset.bot ? { t: 'bot', char: b.dataset.bot } : b.dataset.kick ? { t: 'kick', cid: b.dataset.kick } : { t: 'char', char: b.dataset.char });
  };
  $('first').onchange = e => room.send({ t: 'first', char: e.target.value });
  $('start').onclick = () => room.send({ t: 'start' });
  $('copy').onclick = async () => {
    const link = location.origin + location.pathname + '#' + view.code;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied.'); } catch (e) { prompt('Copy this link:', link); }
  };
  document.querySelectorAll('[data-leave]').forEach(b => { b.onclick = () => { if (!view || !view.game || confirm('Leave this game?')) leave(); }; });

  /* ---------- board ---------- */
  const TRACKS = [1.1, 1, 1, 1, 1.9, 1, 1, 1, 1.1], SUM = TRACKS.reduce((a, b) => a + b);
  const middle = i => (TRACKS.slice(0, i).reduce((a, b) => a + b, 0) + TRACKS[i] / 2) / SUM * 100;
  const cell = i => (i < 9 ? [0, i] : i < 16 ? [i - 8, 8] : i < 25 ? [8, 24 - i] : [32 - i, 0]); // [row, col]

  function tileIcons(s) {
    if (s.type === 'market' || !(s.trade || s.icons)) return '<span class="glyph">' + (GLYPH[s.type] || '') + '</span>';
    return '<span class="icons">' + (s.trade ? icon(s.trade[0]) + '<span class="swap">\u21C4</span>' + icon(s.trade[1])
      : (GLYPH[s.type] ? '<span class="glyph">' + GLYPH[s.type] + '</span>' : '') + s.icons.map(icon).join('')) + '</span>';
  }
  $('tiles').style.gridTemplate = TRACKS.map(t => t + 'fr').join(' ') + ' / ' + TRACKS.map(t => t + 'fr').join(' ');
  $('tiles').insertAdjacentHTML('beforeend', SPACES.map((s, i) => {
    const [r, c] = cell(i);
    return '<button class="tile ' + s.zone + ' ' + s.type + '" data-space="' + i + '" style="grid-area:' + (r + 1) + '/' + (c + 1) + '" title="' + esc(s.name + ': ' + s.text) + '">' +
      '<span class="tname">' + (s.type === 'home' ? '\u{1F3E0} ' : '') + esc(s.name) + '</span>' + tileIcons(s) + '</button>';
  }).join(''));
  $('tiles').onclick = e => {
    const b = e.target.closest('[data-space]');
    if (!b) return;
    const i = +b.dataset.space, g = view.game, d = g.pending;
    if (d && d.kind === 'travel' && d.seat === actor() && d.options.some(o => o.v === i)) return act({ t: 'choose', id: d.id, v: i });
    info = i; renderCentre();
  };

  function placePawn(p, space) {
    let el = $('pawn' + p.seat);
    if (!el) {
      $('board').insertAdjacentHTML('beforeend', '<div class="pawn ' + p.char + '" id="pawn' + p.seat + '">' + PAWN[p.char] + '</div>');
      el = $('pawn' + p.seat);
    }
    const [r, c] = cell(space);
    // pawns stand on the inner edge of the space so they don't cover its text
    const row = r === 0 || r === 8, along = (p.seat - 1.5) * 2.6, inward = i => (i === 0 ? 5.4 : -5.4);
    el.style.left = middle(c) + (row ? along : inward(c)) + '%';
    el.style.top = middle(r) + (row ? inward(r) : along) + '%';
    el.title = p.name;
    shown[p.seat] = space;
  }
  let walk = null, walker = -1; // the pawn being animated, which may outlast the turn that moved it
  function placePawns(g) {
    const m = g.move, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (m && m.id !== lastMoveId && shown[m.seat] === m.from && !still) {
      let at = m.from;
      clearInterval(walk);
      walker = m.seat;
      walk = setInterval(() => {
        const now = view && view.game;
        if (!now || !now.players[m.seat]) { clearInterval(walk); walk = null; return; }
        if (at === m.to) { clearInterval(walk); walk = null; placePawn(now.players[m.seat], now.players[m.seat].pos); return; }
        at = (at + 1) % SPACES.length;
        placePawn(now.players[m.seat], at);
      }, 190);
    }
    if (m) lastMoveId = m.id;
    document.querySelectorAll('.pawn').forEach(el => { if (!g.players[+el.id.slice(4)]) el.remove(); });
    g.players.forEach(p => { if (!walk || p.seat !== walker) placePawn(p, p.pos); });
  }

  /* ---------- game screen ---------- */
  const online = char => { const p = view.players.find(q => q.char === char); return !p || p.online; };
  const mySeat = () => { const p = view.players.find(q => q.cid === session.cid); return p ? view.game.players.findIndex(q => q.char === p.char) : -1; };
  // The seat this screen controls: mine, everyone's in pass-and-play, or an absent player's if I host.
  function actor() {
    const g = view.game, w = DD.waitingFor(g);
    if (view.local) { // while a bot decides, stay with the person whose turn it is
      const person = seat => !view.players.find(q => q.char === g.players[seat].char).bot;
      return person(w) ? w : person(g.turn) ? g.turn : g.players.findIndex(p => person(p.seat));
    }
    if (room.isHost && !online(g.players[w].char)) return w;
    return mySeat();
  }
  function act(a) {
    if (Date.now() - busy < 4000) return;
    const char = view.game.players[actor()].char;
    busy = room.isHost ? 0 : Date.now();
    room.send({ t: 'act', a, char });
  }

  function mat(g, p) {
    const C = CHARACTERS[p.char];
    const tags = [p.insured && 'Insured', p.skip && 'Skips ' + (p.skip > 1 ? p.skip + ' turns' : 'next turn'), p.seed && 'Seed Bank: ' + RESOURCES[p.seed], !online(p.char) && 'Away'].filter(Boolean);
    return '<div class="mat ' + (g.turn === p.seat ? 'active' : '') + '"><h3>' + PAWN[p.char] + ' ' + esc(p.name) + '</h3><div class="cash">' + vnd(p.cash) + '</div>' +
      '<div class="res">' + RES.map(r => '<span class="' + (p.res[r] ? '' : 'zero') + '" title="' + RESOURCES[r] + '">' + icon(r) + p.res[r] + '</span>').join('') + '</div>' +
      C.milestones.map((m, i) => '<div class="ms ' + (p.done[i] ? 'done' : '') + '"><b>' + (p.done[i] ? '\u2713 ' : '') + m.name + '</b>' + (p.done[i] ? '' : costs(m.cost)) + '</div>').join('') +
      (tags.length ? '<div class="tags">' + tags.join(' \u00B7 ') + '</div>' : '') + '</div>';
  }

  function renderCentre() {
    const g = view.game;
    let html;
    if (info !== null) html = '<b>' + esc(SPACES[info].name) + '</b><span>' + esc(SPACES[info].text) + '</span>';
    else if (g.card) html = '<b>' + CARDS[g.card.id].name + '</b><span>' + esc(CARDS[g.card.id].text) + '</span>';
    else html = '<b>Action Cards</b><span>' + g.deck + ' left in the deck</span>';
    $('centre').className = info === null && g.card ? 'drawn' : '';
    $('centre').innerHTML = html + (g.dice ? '<span class="die" role="img" aria-label="Rolled ' + g.dice + '">' + DIE[g.dice] + '</span>' : '');
  }

  function renderGame() {
    show('game');
    const g = view.game, me = actor(), cur = g.players[g.turn];
    if (g.move && g.move.id !== lastMoveId) info = null;
    placePawns(g);
    ['weaver', 'shrimp', 'teacher', 'fish'].forEach(c => {
      const p = g.players.find(q => q.char === c);
      $('q-' + c).innerHTML = '<span class="zone">' + { weaver: 'City', shrimp: 'Farm', teacher: 'Pagoda', fish: 'Riverside' }[c] + '</span>' + (p ? mat(g, p) : '');
    });
    $('mats').innerHTML = g.players.map(p => '<div class="' + p.char + '">' + mat(g, p) + '</div>').join('');
    renderCentre();
    const season = SEASONS[g.season.idx];
    $('season').innerHTML = '<b>' + season.name + '</b> Round ' + g.round + (g.blockedRound === g.round ? ' \u00B7 Road blocked: no bank trading' : '');
    $('season').className = season.char;
    renderMove(g, me, cur);
    renderPrices(g, me);
    const lines = $('log'), stick = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40;
    lines.innerHTML = g.log.map(l => '<p class="' + l.kind + '">' + esc(l.text) + '</p>').join('');
    if (stick || !lines.dataset.ready) { lines.scrollTop = lines.scrollHeight; lines.dataset.ready = 1; }
    $('chatBox').hidden = view.local;
    $('chat').innerHTML = view.chat.map(m => '<p><b>' + esc(m.name) + '</b> ' + esc(m.text) + '</p>').join('');
    $('chat').scrollTop = $('chat').scrollHeight;
    $('gameCode').textContent = view.local ? '' : 'Room ' + view.code;
    if (me !== g.turn || g.pending || g.winner !== null) $('trade').close();
    document.title = (!view.local && g.winner === null && DD.waitingFor(g) === mySeat() ? '\u25CF Your move \u2013 ' : '') + 'Delta Dynasty';
  }

  function renderMove(g, me, cur) {
    const box = $('move'), w = g.players[DD.waitingFor(g)], d = g.pending;
    const btn = (label, a, cls) => '<button class="' + (cls || '') + '" data-act="' + esc(JSON.stringify(a)) + '">' + label + '</button>';
    let h = '';
    document.querySelectorAll('.tile.pick').forEach(t => t.classList.remove('pick'));
    box.className = w.char;
    if (g.winner !== null) {
      const p = g.players[g.winner];
      box.className = p.char;
      h = '<h2>' + esc(p.name) + ' wins!</h2><p>Both milestones completed in ' + g.round + ' rounds.</p>' +
        (view.local ? '<button data-leave2>Back to start</button>' : room.isHost ? '<button data-lobby>Play again</button>' : '<p>The host can start another game.</p>');
      box.innerHTML = h;
      return;
    }
    if (me < 0) {
      const away = view.players.filter(p => !p.online);
      h = '<h2>You are watching</h2>' + (away.length ? '<p>Rejoining? Take your seat:</p>' + away.map(p => '<button data-seat="' + p.char + '">' + esc(p.name) + '</button>').join('') : '');
      box.innerHTML = h;
      return;
    }
    const myName = view.local || me !== mySeat() ? esc(g.players[me].name) : 'You';
    const proxy = !view.local && me !== mySeat() ? '<p>' + myName + ' is away, so you play for them.</p>' : '';
    if (d && d.seat === me) {
      h = '<h2>' + (myName === 'You' ? 'Your choice' : myName + ' chooses') + '</h2>' + proxy + '<p>' + esc(d.prompt) + '</p>';
      if (d.kind === 'travel') {
        d.options.forEach(o => document.querySelector('[data-space="' + o.v + '"]').classList.add('pick'));
        h += '<p>Tap a space on the board, or pick one here:</p><select id="travelSel" aria-label="Destination">' +
          d.options.map(o => '<option value="' + o.v + '">' + esc(o.label) + ' (' + { city: 'City', farm: 'Farm', river: 'Riverside', pagoda: 'Pagoda', black: 'Crossing' }[SPACES[o.v].zone] + ')</option>').join('') +
          '</select><button data-travel="' + d.id + '">Go</button>';
      } else h += '<div class="opts">' + d.options.map(o => btn((o.res ? icon(o.res) : '') + esc(o.label), { t: 'choose', id: d.id, v: o.v })).join('') + '</div>';
    } else if (d) {
      h = '<h2>' + esc(w.name) + ' is choosing\u2026</h2>';
    } else if (g.trade && g.trade.to === me) {
      const t = g.trade;
      h = '<h2>' + esc(g.players[t.from].name) + ' offers ' + (myName === 'You' ? 'you' : myName) + ' a trade</h2>' + proxy + '<p>Get <b>' + esc(DD.describe(t.give)) + '</b><br>Give <b>' + esc(DD.describe(t.get)) + '</b></p>' +
        '<div class="opts">' + btn('Accept', { t: 'answer', id: t.id, yes: true }) + btn('Decline', { t: 'answer', id: t.id, yes: false }, 'quiet') + '</div>';
    } else if (g.turn === me) {
      h = '<h2>' + (myName === 'You' ? 'Your turn' : myName + '\u2019s turn') + '</h2>' + proxy;
      if (g.trade) h += '<p>Offer sent to ' + esc(g.players[g.trade.to].name) + '.</p>' + btn('Cancel offer', { t: 'cancel' }, 'quiet');
      h += '<div class="opts">';
      if (g.debt) {
        const canPay = DD.canPay(g);
        h = h.replace('<div class="opts">', '<p>You owe <b>' + esc(DD.owed(g.debt)) + '</b>. ' + (canPay ? 'You can pay it now.' : 'Trade with a player to get it, or go back to your Home Zone without salary.') + '</p><div class="opts">');
        if (canPay) h += btn('Pay ' + (g.debt.cash ? vnd(g.debt.cash) : esc(DD.describe({ res: { [g.debt.res.find(r => cur.res[r])]: 1 } }))), { t: 'pay' }, 'claim');
      }
      if (g.stage === 'roll') h += btn('Roll the dice', { t: 'roll' });
      DD.claimable(g).forEach(i => { h += btn('Complete ' + CHARACTERS[cur.char].milestones[i].name, { t: 'claim', i }, 'claim'); });
      if (!g.trade) h += '<button class="quiet" data-trade>Trade with a player</button>';
      if (g.debt && !DD.canPay(g)) h += btn('Go home', { t: 'home' }, 'quiet');
      if (g.stage === 'act' && !g.debt) h += btn('End turn', { t: 'end' });
      h += '</div>';
      const swap = DD.swapList(g), mine = RES.filter(r => cur.res[r]);
      if (swap.length && mine.length) h += '<div class="swapbox"><label>Swap 1 <select id="swapGive">' + mine.map(r => '<option value="' + r + '">' + RESOURCES[r] + '</option>').join('') + '</select> for</label>' +
        swap.map(r => '<button class="small" data-swap="' + r + '">' + icon(r) + '1 ' + (r === 'docs' ? 'Doc' : RESOURCES[r]) + '</button>').join('') + '<small>You can swap or sell to the bank this turn, not both.</small></div>';
      if (g.stage === 'act' && SPACES[cur.pos].trade && g.blockedRound !== g.round) h += '<p>Bank trades left this turn: ' + DD.tradesLeft(g) + (g.swapped ? '. You swapped, so you can only buy.' : '') + '</p>';
      if (g.stage === 'act' && DD.atClaimSpot(cur) && !g.debt && !DD.claimable(g).length) h += '<p>Milestones can be completed here once you have the resources.</p>';
    } else {
      h = '<h2>' + esc(cur.name) + '\u2019s turn</h2>' + (g.trade ? '<p>Waiting for ' + esc(w.name) + ' to answer a trade offer.</p>' : '');
    }
    box.innerHTML = h;
  }

  function renderPrices(g, me) {
    const list = me === g.turn ? DD.bankList(g) : [], p = g.players[me];
    $('prices').innerHTML = RES.map(r => {
      const c = DD.price(g, r), on = list.includes(r);
      const b = (dir, ok) => '<button class="small" ' + (ok ? '' : 'disabled ') + 'data-act="' + esc(JSON.stringify({ t: 'bank', res: r, dir })) + '" aria-label="' + dir + ' 1 ' + RESOURCES[r] + '">' + (dir === 'buy' ? 'Buy' : 'Sell ' + DD.sellPrice(g, r) + 'k') + '</button>';
      return '<tr><td>' + icon(r) + ' ' + RESOURCES[r] + '</td><td class="num">' + c + 'k</td><td class="deal">' + (on ? b('buy', p.cash >= c) + b('sell', p.res[r] > 0 && !g.swapped) : '') + '</td></tr>';
    }).join('');
  }

  $('side').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.act) act(JSON.parse(b.dataset.act));
    else if (b.dataset.swap) act({ t: 'swap', give: $('swapGive').value, get: b.dataset.swap });
    else if (b.dataset.travel) act({ t: 'choose', id: +b.dataset.travel, v: +$('travelSel').value });
    else if (b.dataset.seat) room.send({ t: 'seat', char: b.dataset.seat });
    else if ('lobby' in b.dataset) room.send({ t: 'lobby' });
    else if ('leave2' in b.dataset) leave();
    else if ('trade' in b.dataset) openTrade();
  });

  /* ---------- trade window ---------- */
  function openTrade() {
    const g = view.game, me = g.players[g.turn];
    $('tradeTo').innerHTML = g.players.filter(p => p !== me).map(p => '<option value="' + p.seat + '">' + esc(p.name) + '</option>').join('');
    fillTrade();
    $('trade').showModal();
  }
  function fillTrade() {
    const g = view.game, me = g.players[g.turn], to = g.players[+$('tradeTo').value];
    const col = (id, p) => {
      const row = (k, label, max, step) => '<label><span>' + label + '</span><input type="number" inputmode="numeric" min="0" step="' + step + '" max="' + max + '" value="0" data-k="' + k + '"><small>of ' + max + '</small></label>';
      $(id).innerHTML = row('cash', 'k VND', p.cash, 1) + RES.map(r => row(r, icon(r) + ' ' + RESOURCES[r], p.res[r], 1)).join('');
    };
    col('give', me); col('get', to);
    $('getTitle').textContent = 'You get from ' + to.name;
  }
  $('tradeTo').onchange = fillTrade;
  $('tradeCancel').onclick = () => $('trade').close();
  $('tradeForm').onsubmit = e => {
    e.preventDefault();
    const read = id => {
      const b = { cash: 0, res: {} };
      $(id).querySelectorAll('input').forEach(i => { const n = parseInt(i.value, 10) || 0; if (i.dataset.k === 'cash') b.cash = n; else if (n) b.res[i.dataset.k] = n; });
      return b;
    };
    act({ t: 'offer', to: +$('tradeTo').value, give: read('give'), get: read('get') });
    $('trade').close();
  };

  $('chatForm').onsubmit = e => {
    e.preventDefault();
    const text = $('chatText').value.trim();
    if (text) room.send({ t: 'chat', text });
    $('chatText').value = '';
  };
  document.querySelectorAll('[data-rules]').forEach(b => { b.onclick = () => $('rules').showModal(); });
  $('rulesClose').onclick = () => $('rules').close();
  $('ruleNumbers').textContent = 'You start with ' + vnd(RULES.startCash) + '. Reaching your Home Zone pays ' + vnd(RULES.salary) + ', and rent is ' + vnd(RULES.rent) + '.';
  $('bankNote').textContent = 'The bank buys from you at ' + RULES.bankFee + 'k below these prices.';
  $('bankRule').textContent = 'You can make ' + RULES.bankTrades + ' bank trades per turn, each buying or selling 1 resource. The bank buys from you at ' + RULES.bankFee + 'k below the listed price.';

  addEventListener('pagehide', () => { if (room) room.close(); });
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  /* ---------- start: go back to the room after a refresh ---------- */
  renderHome();
  const saved = DDRoom.loadSaved();
  if (session.role === 'host' && saved && saved.code === session.code && saved.host === session.cid) host(saved);
  else if (session.role === 'guest' && session.code) guest(session.code);
})();
