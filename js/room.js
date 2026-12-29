/* A room: the lobby plus the game. The host's browser is the referee. It holds the real state,
   checks every request, and sends each player what they may see. Guests only send requests. */
(function () {
  // In a room, a player's char is their slot id: 'weaver', or 'weaver2' for the second player of a character.
  const OPTIONS = { mode: ['villagers', 'rivals', 'teams'], goal: [2, 1], timer: [0, 15, 20, 30] }; // first is the default
  const MOST = 8, PAUSED_MS = 5000; // the least a player gets back after others had to answer
  const BOT_MS = 1100, BOT_BANK_MS = 450; // pause before each bot move, and between bank trades
  const AWAY_MS = 75000; // hidden browser tabs may only wake once a minute
  const SAVE = 'dd-host-room-2';

  const loadSaved = () => { try { return JSON.parse(localStorage.getItem(SAVE)); } catch (e) { return null; } };

  // The host's side. Also used on its own for pass-and-play.
  function createHost({ me, name, local, saved, options, onView, onError, onStatus }) {
    const room = saved || { code: local ? 'LOCAL' : DDNet.newCode(), rev: 0, host: me, local: !!local, players: [], first: 'weaver', game: null, chat: [], options: Object.assign({ mode: 'villagers', goal: 2, timer: 0 }, options) };
    const slots = () => DD.slotsFor(room.options.mode);
    const seen = {};
    let net = null, timer = null, botTimer = null, botDue = 0;

    const online = p => room.local || p.bot || p.cid === room.host || Date.now() - (seen[p.cid] || 0) < AWAY_MS;
    // Everything but the game itself, which depends on who is looking.
    const table = () => ({ code: room.code, rev: room.rev, host: room.host, local: room.local, first: room.first, chat: room.chat, options: room.options, clock: clockView(),
      players: room.players.map(p => ({ cid: p.cid, name: p.name, char: p.char, bot: !!p.bot, online: online(p) })) });
    const seatOf = p => room.game.players.findIndex(q => q.slot === p.char);
    // The host sees their own hand, plus an absent player's while playing for them. On one device the screen does the hiding.
    function hostView() {
      const v = table(), g = room.game;
      if (!g || room.local) return Object.assign(v, { game: g });
      const w = DD.waitingFor(g);
      v.game = DD.viewFor(g, room.players.filter(p => p.cid === room.host || (seatOf(p) === w && !online(p))).map(seatOf));
      return v;
    }
    // One message for the room: the public game, with each guest's own hand locked so only they can read it.
    function publish() {
      if (!net) return;
      const g = room.game, secrets = {};
      if (g) room.players.forEach(p => { if (!p.bot && p.cid !== room.host) secrets[p.cid] = secretsOf(DD.viewFor(g, [seatOf(p)])); });
      net.send({ t: 'state', view: Object.assign(table(), { game: g && DD.viewFor(g, []) }) }, secrets);
    }

    /* ---------- turn timer ----------
       One clock runs at a time. The turn clock stops while other players answer an offer or a question, and each of
       those gets the full time. When it runs out, the host makes a safe move for whoever it was waiting for. */
    let clock = null, clockTimer = null;
    const botAt = seat => { const p = room.players.find(q => q.char === room.game.players[seat].slot); return !!p && !!p.bot; };
    function setClock() {
      const g = room.game, total = room.options.timer * 1000, now = Date.now();
      clearTimeout(clockTimer);
      if (!total || !g || g.winner !== null) { clock = null; return; }
      const w = DD.waitingFor(g), asked = DD.asked(g), turn = g.round + ':' + g.turn;
      const kind = g.pending && g.pending.seat !== g.turn ? 'choose' + g.pending.id : asked.length ? 'answer' + g.trade.id + (room.local ? ':' + w : '') : 'turn' + turn;
      const seats = (kind[0] === 'a' && !room.local ? asked : [w]).filter(s => !botAt(s)), mine = kind === 'turn' + turn;
      if (!clock || clock.turn !== turn) clock = { turn, turnLeft: total, moved: g.move && g.move.id };
      if (clock.kind !== kind) {
        if (clock.mine && clock.until) {
          clock.turnLeft = Math.max(0, clock.until - now);
          if (clock.turnLeft < PAUSED_MS && !clock.eased) { clock.turnLeft = PAUSED_MS; clock.eased = true; } // once per turn, so offers can't stretch it
        }
        clock.kind = kind; clock.mine = mine;
        clock.left = mine ? clock.turnLeft : total;
        clock.hold = room.local && room.players.filter(p => !p.bot).length > 1; // on one device, wait until the cards are shown
        clock.until = clock.hold ? null : now + clock.left;
      }
      if (g.move && g.move.id !== clock.moved) { clock.moved = g.move.id; if (mine && clock.until) clock.until += g.dice * 190; } // the pawn is walking
      clock.seats = seats;
      if (!seats.length) clock.until = null;
      if (clock.until) clockTimer = setTimeout(timeUp, Math.max(50, clock.until - now));
    }
    const clockView = () => clock && clock.seats.length ? { left: clock.until ? Math.max(0, clock.until - Date.now()) : clock.left, hold: !clock.until, total: room.options.timer * 1000, seats: clock.seats } : null;
    function timeUp() {
      if (!clock || !clock.until || Date.now() < clock.until - 20) return;
      const g = room.game, { turn, mine, seats } = clock;
      seats.forEach(s => DD.log(g, g.players[s].name + ' ran out of time.', 'bad'));
      const move = seat => {
        let a;
        try { a = g.pending ? DDBot.decide(g, seat) : g.trade && g.trade.from === seat ? { t: 'cancel' } : DDBot.fallback(g); } catch (e) { a = DDBot.fallback(g); }
        if (DD.apply(g, seat, a)) DD.apply(g, seat, DDBot.fallback(g));
      };
      if (!mine) seats.forEach(s => { if (g.pending ? g.pending.seat === s : DD.asked(g).includes(s)) move(s); });
      else for (let i = 0; i < 60 && g.winner === null && g.round + ':' + g.turn === turn && (g.pending ? g.pending.seat === g.turn : true); i++) move(g.turn);
      if (mine) clock = { turn, turnLeft: PAUSED_MS, moved: g.move && g.move.id }; // only used if someone else must choose before the turn can end
      changed();
    }

    function changed() {
      room.rev++;
      setClock();
      if (!room.local) try { localStorage.setItem(SAVE, JSON.stringify(room)); } catch (e) { /* private mode: no resume */ }
      onView(JSON.parse(JSON.stringify(hostView())));
      publish();
      planBot();
    }

    // The host's browser plays the bots, one move at a time so people can follow.
    const botToMove = () => {
      const g = room.game;
      if (!g || g.winner !== null) return -1;
      const isBot = seat => { const p = room.players.find(q => q.char === g.players[seat].slot); return !!p && p.bot; };
      const seat = DD.asked(g).find(isBot); // everyone may answer an open offer at once
      return seat !== undefined ? seat : isBot(DD.waitingFor(g)) ? DD.waitingFor(g) : -1;
    };
    function planBot() {
      if (botDue || botToMove() < 0) return;
      const g = room.game, walking = g.move && g.move.id === walked ? 0 : g.dice * 190;
      if (g.move) walked = g.move.id;
      const wait = (trading ? BOT_BANK_MS : BOT_MS) + walking;
      botDue = Date.now() + wait;
      botTimer = setTimeout(playBot, wait);
    }
    let walked = 0, trading = false;
    function playBot() {
      clearTimeout(botTimer); botDue = 0;
      const seat = botToMove(), g = room.game;
      if (seat < 0) return;
      let a;
      try { a = DDBot.decide(g, seat); } catch (e) { console.error(e); a = DDBot.fallback(g); }
      if (DD.apply(g, seat, a)) DD.apply(g, seat, DDBot.fallback(g));
      trading = a.t === 'bank';
      changed();
    }
    const cleanName = n => String(n || '').trim().slice(0, 16) || 'Player';
    const freeChar = () => slots().find(c => !room.players.some(p => p.char === c));
    // After a change of mode, players whose slot no longer exists get a free one.
    function reseat() {
      const ok = slots(), was = room.players.find(p => p.char === room.first);
      room.players.filter(p => !ok.includes(p.char)).forEach(p => { p.char = ''; });
      room.players.filter(p => !p.char).forEach(p => { p.char = freeChar(); if (p.bot) p.name = DDBot.NAMES[p.char]; });
      if (was) room.first = was.char;
    }
    const byCid = cid => room.players.find(p => p.cid === cid);

    // Returns an error string, or nothing.
    function handle(cid, m) {
      const isHost = cid === room.host, p = byCid(cid);
      switch (m.t) {
        case 'hello':
          if (!p && !room.game && room.players.length < MOST) room.players.push({ cid, name: cleanName(m.name), char: freeChar() });
          return changed();
        case 'char':
          if (room.game || !p || !slots().includes(m.char)) return 'You cannot change character now.';
          if (room.players.some(q => q !== p && q.char === m.char)) return 'That character is taken.';
          if (room.first === p.char) room.first = m.char;
          p.char = m.char;
          return changed();
        case 'seat': { // someone returns on a new tab or device and takes over an absent player's seat
          const q = room.game && room.players.find(x => x.char === m.char);
          if (!q || p) return 'That seat is not available.';
          if (online(q)) return q.name + ' is still connected.';
          q.cid = cid;
          return changed();
        }
        case 'chat': {
          const text = String(m.text || '').trim().slice(0, 200);
          if (!text || !p) return;
          room.chat.push({ name: p.name, char: p.char, text });
          room.chat = room.chat.slice(-40);
          return changed();
        }
        case 'reveal': // on one device, the cards are showing now
          if (!room.local || !clock || clock.until || !clock.hold || !clock.seats.length) return;
          clock.hold = false; clock.until = Date.now() + clock.left;
          return changed();
        case 'act': {
          if (!room.game) return 'The game has not started.';
          let char = p && p.char;
          if (room.local) {
            if (room.players.some(x => x.bot && x.char === m.char)) return 'A bot plays that character.';
            char = m.char;
          } else if (isHost && m.char && m.char !== char) {
            const q = room.players.find(x => x.char === m.char);
            if (!q || online(q)) return 'That player is connected.';
            char = m.char;
          }
          const seat = room.game.players.findIndex(q => q.slot === char);
          const err = DD.apply(room.game, seat, m.a);
          return err || changed();
        }
      }
      if (!isHost) return 'Only the host can do that.';
      switch (m.t) {
        case 'option':
          if (room.game || !OPTIONS[m.key] || !OPTIONS[m.key].includes(m.value)) return 'You cannot change that now.';
          room.options[m.key] = m.value;
          if (m.key === 'mode') reseat();
          return changed();
        case 'first': if (room.players.some(q => q.char === m.char)) room.first = m.char; return changed();
        case 'kick': room.players = room.players.filter(q => q.cid !== m.cid || q.cid === room.host); return changed();
        case 'bot':
          if (room.game || !slots().includes(m.char) || room.players.some(q => q.char === m.char)) return 'That seat is not open.';
          room.players.push({ cid: 'bot-' + DDNet.randomId(4), name: DDBot.NAMES[m.char], char: m.char, bot: true });
          return changed();
        case 'start': {
          if (room.game) return;
          const no = DD.cannotStart(room.players.map(q => q.char), room.options.mode);
          if (no) return no;
          if (!room.players.some(q => q.char === room.first)) room.first = room.players[0].char;
          room.game = DD.createGame(room.players, room.first, room.options);
          clock = null;
          return changed();
        }
        case 'lobby': room.game = null; room.chat = []; return changed();
      }
    }

    function setLocalPlayers(list) { room.players = list.map((x, i) => ({ cid: 'local' + i, name: x.bot ? DDBot.NAMES[x.char] : cleanName(x.name), char: x.char, bot: !!x.bot })); }

    const api = {
      isHost: true, code: room.code, setLocalPlayers,
      send(m) { const e = handle(room.local ? room.host : me, m); if (e) onError(e); },
      close() { clearInterval(timer); clearTimeout(clockTimer); clock = null; clearTimeout(botTimer); botDue = Infinity; if (net) { net.send({ t: 'bye' }); setTimeout(() => net.close(), 300); } }
    };

    if (!room.local) {
      DDNet.join(room.code, me, m => {
        if (botDue && Date.now() > botDue + 500) playBot(); // timers are slow while the host's tab is hidden
        if (clock && clock.until && Date.now() > clock.until + 500) timeUp();
        const before = byCid(m.from) && online(byCid(m.from));
        if (m.t === 'bye') { seen[m.from] = 0; return changed(); }
        seen[m.from] = Date.now();
        if (m.t === 'ping') {
          if (before === false) return changed();
          if (m.rev !== room.rev) publish();
          return;
        }
        if (m.t === 'state' || m.t === 'err') return;
        const e = handle(m.from, m);
        if (e) net.send({ t: 'err', to: m.from, text: e });
        else if (before === false && m.t !== 'hello') changed();
      }, n => { onStatus(n ? 'ok' : 'offline'); if (n) changed(); }).then(n => { net = n; });
      let last = '';
      timer = setInterval(() => {
        const now = room.players.map(online).join();
        if (now !== last) { last = now; changed(); } else if (net) net.send({ t: 'beat', rev: room.rev });
      }, 5000);
      setTimeout(() => { if (!saved) handle(me, { t: 'hello', name }); else changed(); }, 0); // after the caller has the room
    }
    return api;
  }

  // What only one player may see, to send next to the public game: the hands they know, their question and secret log lines.
  const secretsOf = v => ({ players: v.players.filter(p => p.res), pending: v.pending, said: v.log.filter(l => l.own).map(l => [l.n, l.text]) });
  function reveal(game, mine) {
    mine.players.forEach(p => { game.players[p.seat] = p; });
    game.pending = mine.pending;
    mine.said.forEach(([n, text]) => { const l = game.log.find(x => x.n === n); if (l) { l.text = text; l.own = true; } });
    return game;
  }

  function createGuest({ me, name, code, onView, onError, onStatus }) {
    let net = null, rev = -1, hostSeen = 0, asked = 0, status = '';
    const say = s => { if (s !== status) { status = s; onStatus(s); } };
    DDNet.join(code, me, m => {
      if (m.t === 'state') {
        hostSeen = Date.now(); say('ok');
        if (m.view.rev <= rev) return;
        if (m.view.game && m.view.players.some(p => p.cid === me)) {
          if (!m.mine) { // the host reloaded and has no key for us yet, so send ours
            if (Date.now() - asked > 2000) { asked = Date.now(); net.send({ t: 'ping', rev }); }
            return;
          }
          reveal(m.view.game, m.mine);
        }
        rev = m.view.rev; onView(m.view);
      } else if (m.t === 'beat') {
        hostSeen = Date.now(); say('ok');
        if (m.rev !== rev) net.send({ t: 'ping', rev });
      } else if (m.t === 'err' && m.to === me) onError(m.text);
      else if (m.t === 'bye' && m.from === hostCid()) { hostSeen = 0; say('nohost'); }
    }, n => {
      if (!n) return say('offline');
      say(hostSeen ? 'ok' : 'finding');
      net.send({ t: 'hello', name });
    }).then(n => { net = n; });
    let hostId = null;
    const hostCid = () => hostId;
    const inner = onView;
    onView = v => { hostId = v.host; inner(v); };
    const began = Date.now();
    const timer = setInterval(() => {
      if (!net) return;
      if (hostSeen) { net.send({ t: 'ping', rev }); if (Date.now() - hostSeen > AWAY_MS) say('nohost'); }
      else {
        if (status !== 'offline') net.send({ t: 'hello', name });
        if (Date.now() - began > 15000 && status === 'finding') say('nohost');
      }
    }, 5000);
    return {
      isHost: false, code,
      send(m) { if (net) net.send(m); },
      close() { clearInterval(timer); if (net) { net.send({ t: 'bye' }); setTimeout(() => net.close(), 300); } }
    };
  }

  window.DDRoom = { createHost, createGuest, loadSaved, OPTIONS, secretsOf, reveal, forget: () => localStorage.removeItem(SAVE) };
})();
