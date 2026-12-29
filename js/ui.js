/* Screens, board drawing and input. */
(function () {
  const { RULES, RESOURCES, SEASONS, CHARACTERS, SPACES, CARDS, money: vnd } = DDData;
  const RES = Object.keys(RESOURCES), CHARS = Object.keys(CHARACTERS);
  const PAWN = { weaver: '\u{1F9F6}', shrimp: '\u{1F990}', fish: '\u{1F41F}', teacher: '\u{1F4D6}', rice: '\u{1F33E}', trader: '\u{1F4E6}', goldsmith: '\u{1F48D}', seller: '\u{1F96D}' };
  const ZONES = { city: 'City', farm: 'Farm', river: 'Riverside', pagoda: 'Pagoda', black: 'Crossing', paddy: 'Rice Fields', border: 'Border', jewel: 'Gold Street', float: 'Floating Market' };
  const inGame = g => RES.filter(r => g.supply[r]); // Fruit is only on the big board
  const second = slot => (slot.endsWith('2') ? ' second' : '');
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

  /* ---------- settings chosen before every game ---------- */
  const SETTINGS = {
    mode: ['Players', { villagers: 'Different villagers', rivals: 'Two rivals per character', teams: 'Teams of two' }],
    goal: ['To win, complete', { 2: 'Both milestones', 1: 'The first milestone' }],
    timer: ['Turn timer', { 0: 'Unlimited', 15: '15 seconds', 20: '20 seconds', 30: '30 seconds' }]
  };
  const MODE_NOTE = {
    villagers: 'Everyone plays a different villager. With more than 4 players, or any of the four new villagers, the game uses a bigger board.',
    rivals: 'Up to 2 players per character. They share a home, split its rent, and race each other to the same milestones.',
    teams: 'Partners share a character and milestones, and see each other\u2019s cards. Team milestones cost double, paid from both hands. Needs 4, 6 or 8 players.'
  };
  const settingsHtml = (o, off) => Object.keys(SETTINGS).map(k => '<fieldset class="setting"><legend>' + SETTINGS[k][0] + '</legend>' + DDRoom.OPTIONS[k].map(v =>
    '<button type="button" data-opt="' + k + '" data-value="' + v + '" aria-pressed="' + (o[k] === v) + '"' + (off ? ' disabled' : '') + '>' + SETTINGS[k][1][v] + '</button>').join('') + '</fieldset>').join('') + '<p class="note">' + MODE_NOTE[o.mode] + '</p>';
  const picked = b => ({ key: b.dataset.opt, value: b.dataset.opt === 'mode' ? b.dataset.value : +b.dataset.value });

  /* ---------- connecting ---------- */
  const common = () => ({ me: session.cid, name: session.name, onView, onError: e => { busy = 0; toast(e); if (view && view.game) renderGame(); }, onStatus });

  function onStatus(s) {
    const text = { ok: '', offline: 'Connection lost. Reconnecting\u2026', finding: 'Looking for the host\u2026', nohost: 'Can\u2019t reach the host. The game continues when they are back.' }[s];
    $('status').textContent = text; $('status').hidden = !text;
  }
  function host(saved) {
    room = DDRoom.createHost(Object.assign(common(), { saved, options: localOpts }));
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
    show('home'); renderLocal();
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
  // Your last settings are kept on this device.
  const localOpts = Object.assign({ mode: 'villagers', goal: 2, timer: 0 }, (() => { try { return JSON.parse(localStorage.getItem('dd-settings')); } catch (e) { return {}; } })());
  const keepOpts = o => { try { localStorage.setItem('dd-settings', JSON.stringify(o)); } catch (e) { /* private mode */ } };
  function renderLocal() {
    const f = $('localForm'), old = [...f.querySelectorAll('.seat')].map(s => ({ name: s.querySelector('input').value, bot: s.querySelector('[type=checkbox]').checked }));
    const order = DD.slotsFor(localOpts.mode);
    f.innerHTML = '<div class="settings">' + settingsHtml(localOpts) + '</div>' + order.map((c, i) => {
      const char = DD.charOf(c), o = old[i] || { name: '', bot: false }, label = CHARACTERS[char].name + (localOpts.mode === 'villagers' ? '' : c === char ? ' 1' : ' 2');
      return '<div class="seat ' + char + '"><span>' + PAWN[char] + ' ' + label + '</span><input name="' + c + '" maxlength="16" placeholder="' + (o.bot ? DDBot.NAMES[c] : 'Not playing') + '" aria-label="' + label + ' player name"' + (o.bot ? ' disabled' : '') + ' value="' + esc(o.name) + '">' +
        '<label><input type="checkbox" name="bot-' + c + '"' + (o.bot ? ' checked' : '') + '> Bot</label></div>';
    }).join('') + '<button>Start on this device</button>';
  }
  $('localForm').onclick = e => {
    const b = e.target.closest('[data-opt]');
    if (!b) return;
    const { key, value } = picked(b);
    localOpts[key] = value; keepOpts(localOpts); renderLocal();
    $('localForm').querySelector('[data-opt="' + key + '"][data-value="' + value + '"]').focus();
  };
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
    const list = DD.slotsFor(localOpts.mode).map(c => ({ char: c, name: f[c].value.trim(), bot: f['bot-' + c].checked })).filter(p => p.name || p.bot);
    if (!list.some(p => !p.bot)) return toast('Enter a name for at least 1 character.');
    if (list.length < 2) return toast('Add a second name or a bot.');
    const no = DD.cannotStart(list.map(p => p.char), localOpts.mode);
    if (no) return toast(no);
    room = DDRoom.createHost(Object.assign(common(), { local: true, options: localOpts }));
    holder = -1;
    room.setLocalPlayers(list);
    room.send({ t: 'start' });
  };

  /* ---------- lobby ---------- */
  function renderLobby() {
    show('lobby');
    const mine = view.players.find(p => p.cid === session.cid), isHost = room.isHost;
    $('lobbyCode').textContent = view.code;
    const slots = DD.slotsFor(view.options.mode), team = view.options.mode === 'teams';
    $('options').innerHTML = settingsHtml(view.options, !isHost);
    $('seats').innerHTML = CHARS.filter(c => slots.includes(c)).map(c => {
      const C = CHARACTERS[c], take = slot => {
        const p = view.players.find(q => q.char === slot);
        return '<footer>' + (p ? '<strong>' + esc(p.name) + (p === mine ? ' (you)' : '') + (p.online ? '' : ' (away)') + '</strong>' +
          (isHost && p !== mine ? '<button class="small" data-kick="' + esc(p.cid) + '">Remove</button>' : '')
          : (mine ? '<button class="small" data-char="' + slot + '" aria-label="Play as ' + C.name + '">Play this</button>' : '<span>Open</span>') +
            (isHost ? '<button class="small quiet" data-bot="' + slot + '">Add bot</button>' : '')) + '</footer>';
      };
      return '<article class="card ' + c + '"><h3>' + PAWN[c] + ' ' + C.name + '</h3><p>' + esc(C.story) + '</p>' +
        '<p><b>Starts with</b> ' + costs(DD.startOf(c, view.options.goal)) + '</p>' +
        '<p><b>Home bonus</b> +1 ' + RESOURCES[C.bonus] + '</p>' +
        DD.milestones({ char: c, team }).map(m => '<p><b>' + m.name + '</b> ' + costs(m.cost) + '</p>').join('') + slots.filter(s => DD.charOf(s) === c).map(take).join('') + '</article>';
    }).join('');
    $('first').innerHTML = view.players.map(p => '<option value="' + p.char + '"' + (p.char === view.first ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
    $('first').disabled = !isHost;
    $('start').hidden = !isHost;
    const no = DD.cannotStart(view.players.map(p => p.char), view.options.mode);
    $('start').disabled = !!no;
    $('lobbyNote').textContent = !mine ? 'This room is full, so you are watching.' : view.players.length < 2 ? (isHost ? 'Wait for friends to join, or add a bot.' : 'Waiting for more players to join.') : no ? no : isHost ? '' : 'Waiting for the host to start.';
  }
  const costs = o => '<span class="costs">' + RES.filter(r => o[r]).map(r => '<span>' + o[r] + chip(r) + '</span>').join('') + '</span>';
  $('seats').onclick = e => {
    const b = e.target.closest('button');
    if (b) room.send(b.dataset.bot ? { t: 'bot', char: b.dataset.bot } : b.dataset.kick ? { t: 'kick', cid: b.dataset.kick } : { t: 'char', char: b.dataset.char });
  };
  $('options').onclick = e => {
    const b = e.target.closest('[data-opt]');
    if (!b || b.disabled) return;
    const o = picked(b);
    localOpts[o.key] = o.value; keepOpts(localOpts);
    room.send(Object.assign({ t: 'option' }, o));
  };
  $('first').onchange = e => room.send({ t: 'first', char: e.target.value });
  $('start').onclick = () => room.send({ t: 'start' });
  $('copy').onclick = async () => {
    const link = location.origin + location.pathname + '#' + view.code;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied.'); } catch (e) { prompt('Copy this link:', link); }
  };
  document.querySelectorAll('[data-leave]').forEach(b => { b.onclick = () => { if (!view || !view.game || confirm('Leave this game?')) leave(); }; });

  /* ---------- board ---------- */
  // The small board has 9 spaces a side and wide black crossings, the big one 11 equal spaces.
  let tracks = [], side = 8;
  const setSize = n => { side = n / 4; tracks = Array.from({ length: side + 1 }, (_, i) => (i === 0 || i === side ? 1.1 : side === 8 && i === 4 ? 1.9 : 1)); };
  const middle = i => (tracks.slice(0, i).reduce((a, b) => a + b, 0) + tracks[i] / 2) / tracks.reduce((a, b) => a + b) * 100;
  const cell = i => (i <= side ? [0, i] : i <= 2 * side ? [i - side, side] : i <= 3 * side ? [side, 3 * side - i] : [4 * side - i, 0]); // [row, col]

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
  // Every game has its own board, so the tiles and the districts in the middle are laid out when one starts.
  let drawn = '';
  function drawBoard(g) {
    const key = String(g.board);
    if (key === drawn) return;
    drawn = key; info = null;
    const n = DD.sizeOf(g), big = n > 32;
    setSize(n);
    $('board').classList.toggle('big', big);
    $('tiles').style.gridTemplate = tracks.map(t => t + 'fr').join(' ') + ' / ' + tracks.map(t => t + 'fr').join(' ');
    $('quads').style.gridArea = '2 / 2 / ' + (side + 1) + ' / ' + (side + 1);
    document.querySelectorAll('.quad, .tile').forEach(t => t.remove());
    // Each district sits in the middle next to its own spaces: 4 corners, or 8 around the action cards.
    $('quads').insertAdjacentHTML('afterbegin', CHARS.filter(c => DD.homeOf(g, c) >= 0).map(c => '<div id="q-' + c + '" class="quad ' + c + ' ' +
      (big ? ['tl', 'tc', 'tr', 'mr', 'br', 'bc', 'bl', 'ml'][Math.floor(DD.homeOf(g, c) / 5)] : ['tr', 'br', 'bl', 'tl'][DD.homeOf(g, c) >> 3]) + '"></div>').join(''));
    $('tiles').insertAdjacentHTML('beforeend', Array.from({ length: n }, (_, i) => {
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
      $('board').insertAdjacentHTML('beforeend', '<div class="pawn ' + p.char + second(p.slot) + '" id="pawn' + p.seat + '">' + PAWN[p.char] + '</div>');
      el = $('pawn' + p.seat);
    }
    el.title = p.name;
    shown[p.seat] = space;
    // Pawns stand on the inner edge of their space so they don't cover its text, in rows of two if they share it.
    Object.keys(shown).forEach(seat => {
      const pawn = $('pawn' + seat);
      if (!pawn) return;
      const [r, c] = cell(shown[seat]), here = Object.keys(shown).filter(s => shown[s] === shown[seat]);
      const k = here.indexOf(seat), pair = k - k % 2 + 1 < here.length, size = side > 8 ? 0.84 : 1, along = pair ? (k % 2 ? 3.3 : -3.3) * size : 0, deep = (k >> 1) * 6.4 * size, inward = i => (i === 0 ? 1 : i === side ? -1 : 0);
      const corner = inward(r) && inward(c), push = (corner ? 6 : 8.2) * (side > 8 ? 0.88 : 1) + deep;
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
        at = (at + 1) % DD.sizeOf(now);
        placePawn(now.players[m.seat], at);
      }, 190);
    }
    if (m) lastMoveId = m.id;
    document.querySelectorAll('.pawn').forEach(el => { const p = g.players[+el.id.slice(4)]; if (!p || el.classList[1] !== p.char || el.classList.contains('second') !== p.slot.endsWith('2')) { delete shown[+el.id.slice(4)]; el.remove(); } });
    g.players.forEach(p => {
      if (!walk || p.seat !== walker || !$('pawn' + p.seat)) placePawn(p, p.pos);
      $('pawn' + p.seat).classList.toggle('active', p.seat === g.turn);
    });
  }

  /* ---------- game screen ---------- */
  const online = slot => { const p = view.players.find(q => q.char === slot); return !p || p.online; };
  const mySeat = () => { const p = view.players.find(q => q.cid === session.cid); return p ? view.game.players.findIndex(q => q.slot === p.char) : -1; };
  // The seat this screen controls: mine, everyone's in pass-and-play, or an absent player's if I host.
  function actor() {
    const g = view.game, w = DD.waitingFor(g);
    if (view.local) { // while a bot decides, stay with the person whose turn it is
      const person = seat => !view.players.find(q => q.char === g.players[seat].slot).bot;
      return person(w) ? w : person(g.turn) ? g.turn : holder >= 0 ? holder : g.players.findIndex(p => person(p.seat));
    }
    if (room.isHost && !online(g.players[w].slot)) return w;
    return mySeat();
  }
  function act(a) {
    if (Date.now() - busy < 4000) return;
    const char = view.game.players[actor()].slot;
    busy = room.isHost ? 0 : Date.now();
    room.send({ t: 'act', a, char });
  }

  const plain = b => (b.cash ? '<span class="note-money">' + vnd(b.cash) + '</span>' : '') + RES.filter(r => b.res[r]).map(r => '<span class="lot">' + b.res[r] + chip(r) + '</span>').join('');
  const lot = b => '<span class="bundle">' + (plain(b) || 'nothing') + '</span>';

  // What everyone may know about the players of a character. Cards and cash appear once someone has won.
  const tagsOf = p => {
    const t = [p.insured && 'Insured', p.skip && 'Skips ' + (p.skip > 1 ? p.skip + ' turns' : 'next turn'), p.seed && '1 card in the Seed Bank', !online(p.slot) && 'Away'].filter(Boolean);
    return t.length ? '<div class="tags">' + t.join(' \u00B7 ') + '</div>' : '';
  };
  function mats(g, char) {
    const ps = g.players.filter(p => p.char === char), team = g.mode === 'teams';
    const who = p => '<div class="who' + (g.turn === p.seat ? ' active' : '') + '"><span class="avatar' + second(p.slot) + '">' + PAWN[char] + '</span><div><h3>' + esc(p.name) + '</h3>' + (ps.length < 2 ? '<small>' + CHARACTERS[char].name + '</small>' : '') + '</div></div>';
    const goals = p => DD.milestones(p).map((m, i) => '<div class="ms ' + (p.done[i] ? 'done' : '') + '"><b>' + (p.done[i] ? '\u2713 ' : '') + m.name + '</b>' + (p.done[i] ? '' : costs(m.cost)) + '</div>').join('');
    const end = p => (g.winner !== null ? '<div class="ms">' + lot(p) + '</div>' : '') + tagsOf(p);
    // Rivals need the same things, so their costs are listed once, with a tick by whoever is done.
    const ticks = () => DD.milestones(ps[0]).map((m, i) => { const by = ps.filter(p => p.done[i]); return '<div class="ms ' + (by.length === ps.length ? 'done' : '') + '"><b>' + m.name + (by.length ? ' \u2713 ' + by.map(p => esc(p.name)).join(', ') : '') + '</b>' + (by.length < ps.length ? costs(m.cost) : '') + '</div>'; }).join('');
    if (!ps.length) return '';
    return '<div class="mat' + (ps.length > 1 ? ' double' : '') + '">' + ps.map(p => who(p) + (ps.length > 1 ? end(p) : '')).join('') + (ps.length > 1 && !team ? ticks() : goals(ps[0])) + (ps.length > 1 ? '' : end(ps[0])) + '</div>';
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
    CHARS.forEach(c => {
      if (!$('q-' + c)) return;
      $('q-' + c).innerHTML = '<span class="zone">' + ZONES[CHARACTERS[c].zone] + '</span>' + mats(g, c);
      $('q-' + c).classList.toggle('turn', cur.char === c);
    });
    $('mats').innerHTML = CHARS.map(c => { const m = mats(g, c); return m && '<div class="' + c + (cur.char === c ? ' turn' : '') + '">' + m + '</div>'; }).join('');
    clockEnds = view.clock ? Date.now() + view.clock.left : 0;
    renderClock();
    if (view.local && !covered && view.clock && view.clock.hold) setTimeout(() => { if (room && room.isHost) room.send({ t: 'reveal' }); }, 0);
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

  // The host runs the clock. Screens only count down from what it last said.
  let clockEnds = 0;
  function renderClock() {
    const c = view && view.game && view.clock, box = $('clock');
    box.hidden = !c;
    if (!c) return;
    const left = c.hold ? c.left : Math.max(0, clockEnds - Date.now()), who = view.game.players, mine = c.seats.includes(view.local ? -1 : mySeat());
    box.innerHTML = '<span>' + (mine ? 'Your time' : c.seats.length > 1 ? 'Waiting for ' + c.seats.length + ' players' : esc(who[c.seats[0]].name)) + '</span><i><b style="width:' + Math.min(100, 100 * left / c.total) + '%"></b></i><strong>' + Math.ceil(left / 1000) + 's</strong>';
    box.classList.toggle('low', left < 5500);
  }
  setInterval(renderClock, 250);

  function renderHand(g, me) {
    const box = $('hand'), p = g.players[me];
    box.hidden = !p;
    if (!p) return;
    if (covered) {
      box.innerHTML = '<div class="head"><h2>Cards face down</h2></div><div class="row">' + inGame(g).map(() => '<div class="rc down"></div>').join('') + '</div>';
      return;
    }
    const mate = DD.mateOf(g, p), pool = DD.together(g, p), mine = !view.local && me === mySeat();
    // Each milestone has one slot per card it needs, filled by the cards in hand.
    const goals = DD.milestones(p).map((m, i) => {
      if (p.done[i]) return '<div class="goal done"><b>\u2713 ' + m.name + '</b><span>Completed</span></div>';
      const missing = RES.reduce((s, r) => s + Math.max(0, (m.cost[r] || 0) - pool[r]), 0);
      return '<div class="goal"><b>' + m.name + '</b><span>' + (missing ? missing + ' to go' : 'Ready!') + '</span><div class="slots">' +
        RES.filter(r => m.cost[r]).map(r => Array.from({ length: m.cost[r] }, (_, k) => '<span class="slot' + (k < pool[r] ? ' have' : '') + '">' + chip(r) + '</span>').join('')).join('') + '</div></div>';
    }).join('');
    box.innerHTML = '<div class="head"><h2>' + (mine || (view.local && view.players.filter(x => !x.bot).length < 2) ? 'Your hand' : esc(p.name) + '\u2019s hand') + '</h2><span class="note-money">' + vnd(p.cash) + '</span></div>' +
      '<div class="row">' + inGame(g).map(r => '<div class="rc r-' + r + (p.res[r] ? p.res[r] > 1 ? ' many' : '' : ' none') + '">' + face(r) + '<span class="n">' + p.res[r] + '</span></div>').join('') + '</div>' +
      (mate ? '<p class="mate"><b>' + esc(mate.name) + ' has</b> ' + lot(mate) + '</p>' : '') +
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
      const mate = DD.mateOf(g, p);
      h = '<h2>' + esc(p.name) + (mate ? ' and ' + esc(mate.name) + ' win!' : ' wins!') + '</h2><p>' + (g.goal === 1 ? 'First milestone' : 'Both milestones') + ' completed in ' + g.round + (g.round === 1 ? ' round.' : ' rounds.') + '</p>' +
        (view.local ? '<button data-leave2>Play again</button>' : room.isHost ? '<button data-lobby>Play again</button>' : '<p>The host can start another game.</p>');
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
          d.options.map(o => '<option value="' + o.v + '">' + esc(o.label) + ' (' + ZONES[DD.spaceAt(g, o.v).zone] + ')</option>').join('') +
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
      DD.claimable(g).forEach(i => { h += btn('Complete ' + DD.milestones(cur)[i].name, { t: 'claim', i }, 'claim'); });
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
    const listed = inGame(g).map(r => prices[r]), cheap = Math.min(...listed), dear = Math.max(...listed);
    $('side').style.setProperty('--n', inGame(g).length);
    $('bank').innerHTML = inGame(g).map(r => {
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
    else if ('leave2' in b.dataset) { leave(); $('localForm').parentNode.open = true; $('localForm').scrollIntoView(); }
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
        inGame(g).map(r => '<div><button type="button" class="rc r-' + r + '" data-side="' + id + '" data-add="' + r + '" aria-label="Add 1 ' + RESOURCES[r] + '">' + face(r) + '<span class="n"></span></button>' +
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
  $('supplyRule').innerHTML = 'There is a fixed number of each card: ' + [2, 3, 4, 5, 6, 7, 8].map(n => n + ' players: ' + RULES.supply[n][0] + ' Gold, ' + RULES.supply[n][1] + ' of each other card').join('; ') + '. Cards you pay go back to the bank. If a pile is empty, nobody can buy or gain that card until someone pays or sells one, so you have to trade for it.';
  $('bankRule').textContent = 'You can make ' + RULES.bankTrades + ' bank trades per turn, each buying or selling 1 resource. The bank buys from you at ' + RULES.bankFee + 'k below the listed price.';

  addEventListener('pagehide', () => { if (room) room.close(); });
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  /* ---------- start: go back to the room after a refresh ---------- */
  renderHome();
  const saved = DDRoom.loadSaved();
  if (session.role === 'host' && saved && saved.code === session.code && saved.host === session.cid) host(saved);
  else if (session.role === 'guest' && session.code) guest(session.code);
})();
