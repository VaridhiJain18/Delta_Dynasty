/* Screens, board drawing and input. */
(function () {
  const { RULES, RESOURCES, SEASONS, CHARACTERS, SPACES, CARDS, money: vnd } = DDData;
  const RES = Object.keys(RESOURCES), CHARS = Object.keys(CHARACTERS);
  const PAWN = { weaver: '\u{1F9F6}', shrimp: '\u{1F990}', fish: '\u{1F41F}', teacher: '\u{1F4D6}' };
  const GLYPH = { action: '\u26A0\uFE0F', market: '\u{1F6D2}', skip: '\u{1F37A}', travel: '\u{1F9ED}', seedbank: '\u{1F331}', temple: '\u{1F3B2}', insurance: '\u{1F6E1}\uFE0F' };
  const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
  const die = n => '<span class="die" role="img" aria-label="Rolled ' + n + '">' + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => '<i' + (PIPS[n].includes(i) ? ' class="on"' : '') + '></i>').join('') + '</span>';

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = r => '<svg class="ic" role="img" aria-label="' + RESOURCES[r] + '"><use href="#i-' + r + '"/></svg>';
  // A small card for lists and the board, and the face of a full-size one.
  const chip = r => '<span class="chip r-' + r + '" title="' + RESOURCES[r] + '">' + icon(r) + '</span>';
  const face = r => '<span class="art"><svg class="ic" aria-hidden="true"><use href="#i-' + r + '"/></svg></span><b>' + RESOURCES[r] + '</b>';

  let room = null, view = null, info = null, busy = 0, lastMoveId = 0;
  let holder = -1, covered = false; // pass-and-play: whose cards are showing, and whether they are face down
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
    room = null; view = null; lastMoveId = 0; holder = -1;
    Object.keys(shown).forEach(k => delete shown[k]);
    delete session.code; delete session.role; keep();
    history.replaceState(null, '', location.pathname);
    onStatus('ok'); renderHome();
  }

  function onView(v) {
    view = v; busy = 0;
    if (v.game) renderGame(); else { lastMoveId = 0; holder = -1; Object.keys(shown).forEach(k => delete shown[k]); renderLobby(); }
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
    holder = -1;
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
  const costs = o => '<span class="costs">' + RES.filter(r => o[r]).map(r => '<span>' + o[r] + chip(r) + '</span>').join('') + '</span>';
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

  // What a space does, in pictures: minus is paid, plus is gained.
  function tileIcons(s) {
    const g = x => '<span class="glyph">' + x + '</span>', t = (x, c) => '<span class="sign ' + (c || '') + '">' + x + '</span>';
    let h;
    if (s.type === 'market') h = g(GLYPH.market);
    else if (s.trade) h = '<span class="pair">' + chip(s.trade[0]) + t('\u21C4', 'first') + chip(s.trade[1]) + '</span>';
    else if (s.type === 'lose') h = t('\u2212', s.reward ? 'word' : 'first') + chip(s.res) + (s.reward ? t('\u2192') + Object.keys(s.reward).map(chip).join('') : s.alt === 'skip' ? t('or skip', 'word') : s.alt ? t('or', 'word') + chip(s.alt) : '');
    else if (s.type === 'gain') h = t('+', 'first') + chip(s.res);
    else if (s.type === 'festive') h = t('\u2212', 'word') + chip('faith') + t('\u2192') + t('any 2', 'any');
    else if (s.type === 'insurance') h = g(GLYPH.insurance) + '<span class="pair">' + t('\u2212') + chip('gold') + '</span>';
    else if (s.type === 'temple') h = g(GLYPH.temple) + '<span class="pair">' + t('\u00B1') + chip('faith') + '</span>';
    else h = g(GLYPH[s.type] || '');
    return '<span class="icons">' + h + '</span>';
  }
  $('tiles').style.gridTemplate = TRACKS.map(t => t + 'fr').join(' ') + ' / ' + TRACKS.map(t => t + 'fr').join(' ');
  // Every game has its own board, so the tiles and the four districts in the middle are laid out when one starts.
  let drawn = '';
  function drawBoard(g) {
    const key = String(g.board);
    if (key === drawn) return;
    drawn = key; info = null;
    CHARS.forEach(c => { $('q-' + c).className = 'quad ' + c + ' ' + ['tr', 'br', 'bl', 'tl'][DD.homeOf(g, c) >> 3]; });
    document.querySelectorAll('.tile').forEach(t => t.remove());
    $('tiles').insertAdjacentHTML('beforeend', SPACES.map((_, i) => {
      const s = DD.spaceAt(g, i), [r, c] = cell(i);
      return '<button class="tile ' + s.zone + ' ' + s.type + '" data-space="' + i + '" style="grid-area:' + (r + 1) + '/' + (c + 1) + '" title="' + esc(s.name + ': ' + s.text) + '">' +
        '<span class="tname">' + esc(s.name) + '</span>' + tileIcons(s) + '</button>';
    }).join(''));
  }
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
    el.title = p.name;
    shown[p.seat] = space;
    // Pawns stand on the inner edge of their space so they don't cover its text, in rows of two if they share it.
    Object.keys(shown).forEach(seat => {
      const pawn = $('pawn' + seat);
      if (!pawn) return;
      const [r, c] = cell(shown[seat]), here = Object.keys(shown).filter(s => shown[s] === shown[seat]);
      const k = here.indexOf(seat), pair = k - k % 2 + 1 < here.length, along = pair ? (k % 2 ? 3.3 : -3.3) : 0, deep = k > 1 ? 6.4 : 0, inward = i => (i === 0 ? 1 : i === 8 ? -1 : 0);
      const corner = inward(r) && inward(c), push = (corner ? 6 : 8.2) + deep;
      pawn.style.left = middle(c) + inward(c) * push + (inward(r) ? along : 0) + '%';
      pawn.style.top = middle(r) + inward(r) * push + (inward(r) ? 0 : along) + '%';
    });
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
    document.querySelectorAll('.pawn').forEach(el => { const p = g.players[+el.id.slice(4)]; if (!p || !el.classList.contains(p.char)) { delete shown[+el.id.slice(4)]; el.remove(); } });
    g.players.forEach(p => {
      if (!walk || p.seat !== walker || !$('pawn' + p.seat)) placePawn(p, p.pos);
      $('pawn' + p.seat).classList.toggle('active', p.seat === g.turn);
    });
  }

  /* ---------- game screen ---------- */
  const online = char => { const p = view.players.find(q => q.char === char); return !p || p.online; };
  const mySeat = () => { const p = view.players.find(q => q.cid === session.cid); return p ? view.game.players.findIndex(q => q.char === p.char) : -1; };
  // The seat this screen controls: mine, everyone's in pass-and-play, or an absent player's if I host.
  function actor() {
    const g = view.game, w = DD.waitingFor(g);
    if (view.local) { // while a bot decides, stay with the person whose turn it is
      const person = seat => !view.players.find(q => q.char === g.players[seat].char).bot;
      return person(w) ? w : person(g.turn) ? g.turn : holder >= 0 ? holder : g.players.findIndex(p => person(p.seat));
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

  const plain = b => (b.cash ? '<span class="note-money">' + vnd(b.cash) + '</span>' : '') + RES.filter(r => b.res[r]).map(r => '<span class="lot">' + b.res[r] + chip(r) + '</span>').join('');
  const lot = b => '<span class="bundle">' + (plain(b) || 'nothing') + '</span>';

  // What everyone may know about a player. Cards and cash appear once someone has won.
  function mat(g, p) {
    const C = CHARACTERS[p.char];
    const tags = [p.insured && 'Insured', p.skip && 'Skips ' + (p.skip > 1 ? p.skip + ' turns' : 'next turn'), p.seed && '1 card in the Seed Bank', !online(p.char) && 'Away'].filter(Boolean);
    return '<div class="mat ' + (g.turn === p.seat ? 'active' : '') + '"><div class="who"><span class="avatar">' + PAWN[p.char] + '</span><div><h3>' + esc(p.name) + '</h3><small>' + C.name + '</small></div></div>' +
      C.milestones.map((m, i) => '<div class="ms ' + (p.done[i] ? 'done' : '') + '"><b>' + (p.done[i] ? '\u2713 ' : '') + m.name + '</b>' + (p.done[i] ? '' : costs(m.cost)) + '</div>').join('') +
      (g.winner !== null ? '<div class="ms">' + lot(p) + '</div>' : '') +
      (tags.length ? '<div class="tags">' + tags.join(' \u00B7 ') + '</div>' : '') + '</div>';
  }

  function renderCentre() {
    const g = view.game;
    let html;
    if (info !== null) html = '<b>' + esc(DD.spaceAt(g, info).name) + '</b><span>' + esc(DD.spaceAt(g, info).text) + '</span>';
    else if (g.card) html = '<b>' + CARDS[g.card.id].name + '</b><span>' + esc(CARDS[g.card.id].text) + '</span>';
    else html = '<b>Action Cards</b><span>' + g.deck + ' left in the deck</span>';
    $('centre').className = info === null && !g.card ? 'back' : 'drawn';
    $('centre').innerHTML = '<div class="acard">' + html + '</div>' + (g.dice ? die(g.dice) : '');
  }

  function renderGame() {
    show('game');
    if (view.local) { // one device: show only the hand of the person holding it
      view.raw = view.raw || view.game;
      const me = actor(), people = view.players.filter(p => !p.bot).length;
      if (people < 2) holder = me;
      covered = me !== holder && view.raw.winner === null;
      view.game = DD.viewFor(view.raw, covered ? [] : [me]);
    } else covered = false;
    const g = view.game, me = actor(), cur = g.players[g.turn];
    drawBoard(g);
    if (g.move && g.move.id !== lastMoveId) info = null;
    placePawns(g);
    document.querySelectorAll('.tile.here').forEach(t => t.classList.remove('here'));
    document.querySelector('[data-space="' + cur.pos + '"]').classList.add('here');
    ['weaver', 'shrimp', 'teacher', 'fish'].forEach(c => {
      const p = g.players.find(q => q.char === c);
      $('q-' + c).innerHTML = '<span class="zone">' + { weaver: 'City', shrimp: 'Farm', teacher: 'Pagoda', fish: 'Riverside' }[c] + '</span>' + (p ? mat(g, p) : '');
      $('q-' + c).classList.toggle('turn', !!p && p.seat === g.turn);
    });
    $('mats').innerHTML = g.players.map(p => '<div class="' + p.char + '">' + mat(g, p) + '</div>').join('');
    renderCentre();
    const season = SEASONS[g.season.idx], left = RULES.roundsPerSeason - (g.round - 1) % RULES.roundsPerSeason;
    $('season').innerHTML = '<b>' + season.name + '</b><span>Round ' + g.round + ' \u00B7 ' + (left === 1 ? 'prices change after this round' : 'prices change in ' + left + ' rounds') + (g.blockedRound === g.round ? ' \u00B7 Road blocked: no bank trading' : '') + '</span>';
    $('season').className = season.char;
    renderMove(g, me, cur);
    renderHand(g, me);
    renderBank(g, me);
    const lines = $('log'), stick = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40;
    lines.innerHTML = g.log.map(l => '<p class="' + l.kind + '">' + esc(l.text) + '</p>').join('');
    if (stick || !lines.dataset.ready) { lines.scrollTop = lines.scrollHeight; lines.dataset.ready = 1; }
    $('chatBox').hidden = view.local;
    $('chat').innerHTML = view.chat.map(m => '<p><b>' + esc(m.name) + '</b> ' + esc(m.text) + '</p>').join('');
    $('chat').scrollTop = $('chat').scrollHeight;
    $('gameCode').textContent = view.local ? '' : 'Room ' + view.code;
    if (me !== g.turn || covered || g.pending || g.winner !== null) $('trade').close();
    document.title = (!view.local && g.winner === null && (DD.waitingFor(g) === mySeat() || DD.asked(g).includes(mySeat())) ? '\u25CF Your move \u2013 ' : '') + 'Delta Dynasty';
  }

  function renderHand(g, me) {
    const box = $('hand'), p = g.players[me];
    box.hidden = !p;
    if (!p) return;
    if (covered) {
      box.innerHTML = '<div class="head"><h2>Cards face down</h2></div><div class="row">' + RES.map(() => '<div class="rc down"></div>').join('') + '</div>';
      return;
    }
    const C = CHARACTERS[p.char], mine = !view.local && me === mySeat();
    // Each milestone has one slot per card it needs, filled by the cards in hand.
    const goals = C.milestones.map((m, i) => {
      if (p.done[i]) return '<div class="goal done"><b>\u2713 ' + m.name + '</b><span>Completed</span></div>';
      const missing = RES.reduce((s, r) => s + Math.max(0, (m.cost[r] || 0) - p.res[r]), 0);
      return '<div class="goal"><b>' + m.name + '</b><span>' + (missing ? missing + ' to go' : 'Ready!') + '</span><div class="slots">' +
        RES.filter(r => m.cost[r]).map(r => Array.from({ length: m.cost[r] }, (_, k) => '<span class="slot' + (k < p.res[r] ? ' have' : '') + '">' + chip(r) + '</span>').join('')).join('') + '</div></div>';
    }).join('');
    box.innerHTML = '<div class="head"><h2>' + (mine || (view.local && view.players.filter(x => !x.bot).length < 2) ? 'Your hand' : esc(p.name) + '\u2019s hand') + '</h2><span class="note-money">' + vnd(p.cash) + '</span></div>' +
      '<div class="row">' + RES.map(r => '<div class="rc r-' + r + (p.res[r] ? p.res[r] > 1 ? ' many' : '' : ' none') + '">' + face(r) + '<span class="n">' + p.res[r] + '</span></div>').join('') + '</div>' +
      '<div class="goals">' + goals + '</div>' + (p.seed ? '<p class="note">In the Seed Bank: 1 ' + chip(p.seed) + '</p>' : '');
  }

  function renderMove(g, me, cur) {
    const box = $('move'), w = g.players[DD.waitingFor(g)], d = g.pending;
    const where = () => (g.stage === 'act' ? '<p class="where"><b>' + esc(DD.spaceAt(g, cur.pos).name) + '.</b> ' + esc(DD.spaceAt(g, cur.pos).text) + '</p>' : '');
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
    if (covered) {
      const p = g.players[me];
      box.className = p.char;
      box.innerHTML = '<h2>Pass the device to ' + esc(p.name) + '</h2><p>Everyone else, look away.</p><button data-show="' + me + '">Show ' + esc(p.name) + '\u2019s cards</button>';
      return;
    }
    const myName = view.local || me !== mySeat() ? esc(g.players[me].name) : 'You';
    const proxy = !view.local && me !== mySeat() ? '<p>' + myName + ' is away, so you play for them.</p>' : '';
    if (d && d.seat === me) {
      h = '<h2>' + (myName === 'You' ? 'Your choice' : myName + ' chooses') + '</h2>' + proxy + '<p>' + esc(d.prompt) + '</p>';
      if (d.kind === 'travel') {
        d.options.forEach(o => document.querySelector('[data-space="' + o.v + '"]').classList.add('pick'));
        h += '<p>Tap a space on the board, or pick one here:</p><select id="travelSel" aria-label="Destination">' +
          d.options.map(o => '<option value="' + o.v + '">' + esc(o.label) + ' (' + { city: 'City', farm: 'Farm', river: 'Riverside', pagoda: 'Pagoda', black: 'Crossing' }[DD.spaceAt(g, o.v).zone] + ')</option>').join('') +
          '</select><button data-travel="' + d.id + '">Go</button>';
      } else h += '<div class="opts">' + d.options.map(o => btn(o.res ? face(o.res) : esc(o.label), { t: 'choose', id: d.id, v: o.v }, o.res ? 'rc r-' + o.res : '')).join('') + '</div>';
    } else if (d) {
      h = '<h2>' + esc(w.name) + ' is choosing\u2026</h2>';
    } else if (DD.asked(g).includes(me)) {
      const t = g.trade, can = DD.covers(g.players[me], t.get);
      h = '<h2>' + esc(g.players[t.from].name) + ' offers ' + (t.open ? 'everyone' : myName === 'You' ? 'you' : myName) + ' a trade</h2>' + proxy + '<div class="deal2"><span>You get</span>' + lot(t.give) + '<span>You give</span>' + lot(t.get) + '</div>' + (!can ? '<p>You don\u2019t have enough for this.</p>' : t.open ? '<p>If several players accept, ' + esc(g.players[t.from].name) + ' picks one.</p>' : '') +
        '<div class="opts">' + (can ? btn('Accept', { t: 'answer', id: t.id, yes: true }) : '<button disabled>Accept</button>') + btn('Decline', { t: 'answer', id: t.id, yes: false }, 'quiet') + '</div>';
    } else if (g.turn === me) {
      h = '<h2>' + (myName === 'You' ? 'Your turn' : myName + '\u2019s turn') + '</h2>' + proxy + where();
      if (g.trade && g.trade.open) h += '<p>Open offer: you give ' + lot(g.trade.give) + ' for ' + lot(g.trade.get) + '</p><div class="replies">' + replies(g, me, btn) + '</div><div class="opts">' + btn('Cancel offer', { t: 'cancel' }, 'quiet') + '</div>';
      else if (g.trade) h += '<p>Offer sent to ' + esc(g.players[g.trade.to].name) + '. You give ' + lot(g.trade.give) + ' for ' + lot(g.trade.get) + '</p>' + btn('Cancel offer', { t: 'cancel' }, 'quiet');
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
        swap.map(r => '<button class="small" data-swap="' + r + '">' + chip(r) + ' 1 ' + (r === 'docs' ? 'Doc' : RESOURCES[r]) + '</button>').join('') + '<small>You can swap or sell to the bank this turn, not both.</small></div>';
      if (g.stage === 'act' && DD.spaceAt(g, cur.pos).trade && g.blockedRound !== g.round) h += '<p>Bank trades left this turn: ' + DD.tradesLeft(g) + (g.swapped ? '. You swapped, so you can only buy.' : '') + '</p>';
      if (g.stage === 'act' && DD.atClaimSpot(g, cur) && !g.debt && !DD.claimable(g).length) h += '<p>Milestones can be completed here once you have the resources.</p>';
    } else {
      h = '<h2>' + esc(cur.name) + '\u2019s turn</h2>' + where() + (g.debt ? '<p>' + esc(cur.name) + ' owes ' + esc(DD.owed(g.debt)) + '.</p>' : '') +
        (g.trade ? '<p>' + esc(cur.name) + ' offers ' + (g.trade.open ? 'everyone' : esc(w.name)) + ' ' + lot(g.trade.give) + ' for ' + lot(g.trade.get) + '</p>' + (g.trade.open ? '<div class="replies">' + replies(g, me) + '</div>' : '') : '');
    }
    box.innerHTML = h;
  }
  // Who has answered an open offer. The sender gets a button for each player who would take it.
  function replies(g, me, btn) {
    const t = g.trade;
    return g.players.filter(p => p.seat !== t.from).map(p => '<span>' + esc(p.name) + (p.seat === me ? ' (you)' : '') + '</span>' +
      (t.yes.includes(p.seat) ? (btn ? btn('Trade with ' + esc(p.name), { t: 'pick', id: t.id, to: p.seat }, 'claim small') : '<b>Would take it</b>') : '<span>' + (t.open.includes(p.seat) ? 'Deciding\u2026' : 'No thanks') + '</span>')).join('');
  }

  function renderBank(g, me) {
    const mine = me === g.turn && !covered, list = mine ? DD.bankList(g) : [], p = g.players[me], prices = SEASONS[g.season.idx].prices;
    const cheap = Math.min(...Object.values(prices)), dear = Math.max(...Object.values(prices));
    $('bank').innerHTML = RES.map(r => {
      const c = prices[r], on = list.includes(r), left = DD.stock(g, r);
      const b = (dir, ok, n) => '<button class="small" ' + (ok ? '' : 'disabled ') + 'data-act="' + esc(JSON.stringify({ t: 'bank', res: r, dir })) + '" aria-label="' + dir + ' 1 ' + RESOURCES[r] + ' for ' + vnd(n) + '">' + (dir === 'buy' ? 'Buy' : 'Sell') + '<small>' + n + 'k</small></button>';
      return '<div class="pile"><div class="rc r-' + r + (left ? left > 1 ? ' many' : '' : ' none') + '">' + face(r) + '<span class="n">' + left + '</span></div>' +
        '<span class="price' + (c === cheap ? ' cheap' : c === dear ? ' dear' : '') + '">' + c + 'k</span>' +
        (on ? b('buy', left > 0 && p.cash >= c, c) + b('sell', p.res[r] > 0 && !g.swapped, DD.sellPrice(g, r)) : '') + '</div>';
    }).join('');
  }

  $('side').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.show) { holder = +b.dataset.show; renderGame(); }
    else if (b.dataset.act) act(JSON.parse(b.dataset.act));
    else if (b.dataset.swap) act({ t: 'swap', give: $('swapGive').value, get: b.dataset.swap });
    else if (b.dataset.travel) act({ t: 'choose', id: +b.dataset.travel, v: +$('travelSel').value });
    else if (b.dataset.seat) room.send({ t: 'seat', char: b.dataset.seat });
    else if ('lobby' in b.dataset) room.send({ t: 'lobby' });
    else if ('leave2' in b.dataset) leave();
    else if ('trade' in b.dataset) openTrade();
  });

  /* ---------- trade window ---------- */
  let deal = null; // {give, get}, each {cash, res}
  function openTrade() {
    const g = view.game, me = g.players[g.turn];
    $('tradeTo').innerHTML = (g.players.length > 2 ? '<option value="all">Everyone (open offer)</option>' : '') + g.players.filter(p => p !== me).map(p => '<option value="' + p.seat + '">' + esc(p.name) + '</option>').join('');
    deal = { give: { cash: 0, res: {} }, get: { cash: 0, res: {} } };
    ['give', 'get'].forEach(id => {
      $(id).innerHTML = '<label class="cashrow">Cash <input type="number" inputmode="numeric" min="0" step="10" value="0" data-cash="' + id + '"> k VND</label><div class="picks">' +
        RES.map(r => '<div><button type="button" class="rc r-' + r + '" data-side="' + id + '" data-add="' + r + '" aria-label="Add 1 ' + RESOURCES[r] + '">' + face(r) + '<span class="n"></span></button>' +
          '<button type="button" class="less" data-side="' + id + '" data-less="' + r + '" aria-label="Remove 1 ' + RESOURCES[r] + '">\u2212</button></div>').join('') + '</div>';
    });
    drawTrade();
    $('trade').showModal();
  }
  // Your side is limited to your hand. Theirs is limited to what the others hold between them, since you don't know who
  // has what. Cards in the Seed Bank don't count: nobody can trade those.
  function tradeLimit(id, r) {
    const g = view.game, p = g.players[g.turn];
    return id === 'give' ? p.res[r] : Math.max(0, g.inHands[r] - p.res[r]);
  }
  function drawTrade() {
    const to = $('tradeTo').value;
    $('getTitle').textContent = 'You ask ' + (to === 'all' ? 'everyone' : view.game.players[+to].name) + ' for';
    $('openNote').hidden = to !== 'all';
    $('giveCash').textContent = 'You have ' + vnd(view.game.players[view.game.turn].cash) + '.';
    ['give', 'get'].forEach(id => $(id).querySelectorAll('[data-add]').forEach(b => {
      const r = b.dataset.add, n = deal[id].res[r] || 0, max = tradeLimit(id, r), less = b.parentNode.querySelector('.less');
      b.querySelector('.n').textContent = n;
      b.disabled = n >= max; b.classList.toggle('none', !max); b.classList.toggle('picked', n > 0);
      less.disabled = !n;
      b.title = max ? '' : id === 'give' ? 'You have none' : 'No other player has any';
    }));
  }
  $('trade').addEventListener('click', e => {
    const b = e.target.closest('[data-side]');
    if (!b || b.disabled) return;
    const res = deal[b.dataset.side].res, r = b.dataset.add || b.dataset.less;
    res[r] = (res[r] || 0) + (b.dataset.add ? 1 : -1);
    if (!res[r]) delete res[r];
    drawTrade();
  });
  $('trade').addEventListener('input', e => { if (e.target.dataset.cash) deal[e.target.dataset.cash].cash = Math.max(0, parseInt(e.target.value, 10) || 0); });
  $('tradeTo').onchange = drawTrade;
  $('tradeCancel').onclick = () => $('trade').close();
  $('tradeForm').onsubmit = e => {
    e.preventDefault();
    const to = $('tradeTo').value;
    act({ t: 'offer', to: to === 'all' ? to : +to, give: deal.give, get: deal.get });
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
  $('bankNote').textContent = 'The number on each pile is how many the bank has left. It buys from you at ' + RULES.bankFee + 'k below these prices.';
  $('supplyRule').innerHTML = 'There is a fixed number of each card: ' + [2, 3, 4].map(n => RULES.supply[n][0] + ' Gold and ' + RULES.supply[n][1] + ' of everything else with ' + n + ' players').join(', ') + '. Cards you pay go back to the bank. If a pile is empty, nobody can buy or gain that card until someone pays or sells one, so you have to trade for it.';
  $('bankRule').textContent = 'You can make ' + RULES.bankTrades + ' bank trades per turn, each buying or selling 1 resource. The bank buys from you at ' + RULES.bankFee + 'k below the listed price.';

  addEventListener('pagehide', () => { if (room) room.close(); });
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  /* ---------- start: go back to the room after a refresh ---------- */
  renderHome();
  const saved = DDRoom.loadSaved();
  if (session.role === 'host' && saved && saved.code === session.code && saved.host === session.cid) host(saved);
  else if (session.role === 'guest' && session.code) guest(session.code);
})();
