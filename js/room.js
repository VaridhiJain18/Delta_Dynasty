/* A room: the lobby plus the game. The host's browser is the referee. It holds the real state,
   checks every request, and sends each player what they may see. Guests only send requests. */
(function () {
  const CHARS = Object.keys(DDData.CHARACTERS);
  const BOT_MS = 1100, BOT_BANK_MS = 450; // pause before each bot move, and between bank trades
  const AWAY_MS = 75000; // hidden browser tabs may only wake once a minute
  const SAVE = 'dd-host-room';

  const loadSaved = () => { try { return JSON.parse(localStorage.getItem(SAVE)); } catch (e) { return null; } };

  // The host's side. Also used on its own for pass-and-play.
  function createHost({ me, name, local, saved, onView, onError, onStatus }) {
    const room = saved || { code: local ? 'LOCAL' : DDNet.newCode(), rev: 0, host: me, local: !!local, players: [], first: CHARS[0], game: null, chat: [] };
    const seen = {};
    let net = null, timer = null, botTimer = null, botDue = 0;

    const online = p => room.local || p.bot || p.cid === room.host || Date.now() - (seen[p.cid] || 0) < AWAY_MS;
    // Everything but the game itself, which depends on who is looking.
    const table = () => ({ code: room.code, rev: room.rev, host: room.host, local: room.local, first: room.first, chat: room.chat,
      players: room.players.map(p => ({ cid: p.cid, name: p.name, char: p.char, bot: !!p.bot, online: online(p) })) });
    const seatOf = p => room.game.players.findIndex(q => q.char === p.char);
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
      if (g) room.players.forEach(p => { if (!p.bot && p.cid !== room.host) secrets[p.cid] = DD.viewFor(g, [seatOf(p)]); });
      net.send({ t: 'state', view: Object.assign(table(), { game: g && DD.viewFor(g, []) }) }, secrets);
    }

    function changed() {
      room.rev++;
      if (!room.local) try { localStorage.setItem(SAVE, JSON.stringify(room)); } catch (e) { /* private mode: no resume */ }
      onView(JSON.parse(JSON.stringify(hostView())));
      publish();
      planBot();
    }

    // The host's browser plays the bots, one move at a time so people can follow.
    const botToMove = () => {
      const g = room.game;
      if (!g || g.winner !== null) return -1;
      const isBot = seat => { const p = room.players.find(q => q.char === g.players[seat].char); return !!p && p.bot; };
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
    const freeChar = () => CHARS.find(c => !room.players.some(p => p.char === c));
    const byCid = cid => room.players.find(p => p.cid === cid);

    // Returns an error string, or nothing.
    function handle(cid, m) {
      const isHost = cid === room.host, p = byCid(cid);
      switch (m.t) {
        case 'hello':
          if (!p && !room.game && room.players.length < 4) room.players.push({ cid, name: cleanName(m.name), char: freeChar() });
          return changed();
        case 'char':
          if (room.game || !p || !CHARS.includes(m.char)) return 'You cannot change character now.';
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
          const seat = room.game.players.findIndex(q => q.char === char);
          const err = DD.apply(room.game, seat, m.a);
          return err || changed();
        }
      }
      if (!isHost) return 'Only the host can do that.';
      switch (m.t) {
        case 'first': if (room.players.some(q => q.char === m.char)) room.first = m.char; return changed();
        case 'kick': room.players = room.players.filter(q => q.cid !== m.cid || q.cid === room.host); return changed();
        case 'bot':
          if (room.game || !CHARS.includes(m.char) || room.players.some(q => q.char === m.char)) return 'That seat is not open.';
          room.players.push({ cid: 'bot-' + m.char, name: DDBot.NAMES[m.char], char: m.char, bot: true });
          return changed();
        case 'start':
          if (room.game) return;
          if (room.players.length < 2) return 'You need at least 2 players.';
          if (!room.players.some(q => q.char === room.first)) room.first = room.players[0].char;
          room.game = DD.createGame(room.players, room.first);
          return changed();
        case 'lobby': room.game = null; room.chat = []; return changed();
      }
    }

    function setLocalPlayers(list) { room.players = list.map((x, i) => ({ cid: 'local' + i, name: x.bot ? DDBot.NAMES[x.char] : cleanName(x.name), char: x.char, bot: !!x.bot })); }

    const api = {
      isHost: true, code: room.code, setLocalPlayers,
      send(m) { const e = handle(room.local ? room.host : me, m); if (e) onError(e); },
      close() { clearInterval(timer); clearTimeout(botTimer); botDue = Infinity; if (net) { net.send({ t: 'bye' }); setTimeout(() => net.close(), 300); } }
    };

    if (!room.local) {
      DDNet.join(room.code, me, m => {
        if (botDue && Date.now() > botDue + 500) playBot(); // timers are slow while the host's tab is hidden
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
          m.view.game = m.mine;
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

  window.DDRoom = { createHost, createGuest, loadSaved, forget: () => localStorage.removeItem(SAVE) };
})();
