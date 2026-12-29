/* Delta Dynasty rules engine. No DOM and no network: a plain JSON state plus apply().
   Every question the game asks a player is one "pending" decision with a list of options,
   answered with {t:'choose', id, v}. */
(function (root) {
  const D = root.DDData || require('./data.js');
  const { RULES, RESOURCES, SEASONS, CHARACTERS, SPACES, SMALL, LUCK, HEAD_START, LUCK_BIG, HEAD_START_BIG, CARDS, money } = D;
  const RES = Object.keys(RESOURCES);
  const CHAR_ORDER = Object.keys(CHARACTERS), FIRST_FOUR = CHAR_ORDER.slice(0, 4);
  /* Every seat has its own slot id: 'weaver', or 'weaver2' for the second player of a character. Game modes:
     villagers: everyone is a different character. rivals: up to two players per character, each for themselves.
     teams: two partners per character, who share milestones and see each other's cards. */
  const charOf = slot => slot.replace('2', '');
  const SLOT_ORDER = CHAR_ORDER.concat(CHAR_ORDER.map(c => c + '2'));
  const slotsFor = mode => (mode === 'rivals' ? FIRST_FOUR.concat(FIRST_FOUR.map(c => c + '2')) : mode === 'teams' ? [].concat(...FIRST_FOUR.map(c => [c, c + '2'])) : CHAR_ORDER);
  // A player's two milestones. A team has two people working on them, so they cost double.
  const doubled = {};
  CHAR_ORDER.forEach(c => { doubled[c] = CHARACTERS[c].milestones.map(m => ({ name: m.name, cost: Object.keys(m.cost).reduce((o, r) => { o[r] = 2 * m.cost[r]; return o; }, {}) })); });
  const milestones = p => (p.team ? doubled[p.char] : CHARACTERS[p.char].milestones);
  const startOf = (c, goal) => CHARACTERS[c][goal === 1 ? 'quick' : 'start'];
  // Why these slots cannot start a game, or null.
  function cannotStart(slots, mode) {
    if (slots.length < 2) return 'You need at least 2 players.';
    if (mode === 'teams' && (slots.length < 4 || slots.some(s => !slots.includes(charOf(s)) || !slots.includes(charOf(s) + '2')))) return 'Every team needs 2 partners, and you need at least 2 teams.';
    return null;
  }

  let rng = Math.random;
  const setRng = f => { rng = f; };
  const die = n => 1 + Math.floor(rng() * n);
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- the board ---------- */
  /* Every game has its own board. g.board lists, for each of the 32 positions, which space of SPACES is there.
     The four districts (7 spaces each) change places, the spaces inside each are shuffled, and so are the four black
     crossings between them. Homes and corners keep their place in a district, so homes are always 8 spaces apart. */
  const PRINTED = SPACES.slice(0, SMALL).map((_, i) => i), START = [5, 13, 21, 29], HOME_AT = 1, CORNER_AT = 3;
  function shuffledBoard() {
    const board = [], crossings = shuffle([4, 12, 20, 28]);
    shuffle(START.slice()).forEach((from, q) => {
      const own = Array.from({ length: 7 }, (_, k) => (from + k) % 32);
      const loose = shuffle(own.filter((_, k) => k !== HOME_AT && k !== CORNER_AT));
      own.forEach((s, k) => { board[(START[q] + k) % 32] = k === HOME_AT || k === CORNER_AT ? s : loose.pop(); });
      board[(START[q] + 7) % 32] = crossings[q];
    });
    return board;
  }
  /* The big board has 40 positions: eight districts of 5 spaces, each an Action space, a home 2 spaces further on and 3
     others. The first four districts use their own zone and two of their other spaces, so some are left out each game. */
  const ZONES = CHAR_ORDER.map(c => CHARACTERS[c].zone);
  function bigBoard() {
    const board = [];
    shuffle(ZONES.slice()).forEach(z => {
      const own = SPACES.map((_, i) => i).filter(i => SPACES[i].zone === z), is = t => own.find(i => SPACES[i].type === t);
      const others = shuffle(own.filter(i => !['action', 'home', 'zone'].includes(SPACES[i].type))).slice(0, 2);
      const loose = shuffle(others.concat(is('zone')));
      board.push(is('action'), loose[0], is('home'), loose[1], loose[2]);
    });
    return board;
  }
  // The chance that a pawn leaving home lands on the space d ahead (LANDS[d]), and how much that space counts:
  // most when it is likely to be hit early in the lap, negative near the end.
  const LANDS = [1];
  for (let d = 1; d < 32; d++) LANDS[d] = LANDS.slice(-6).reduce((a, b) => a + b) / 6;
  for (let d = 32; d < 40; d++) LANDS[d] = 1 / 3.5;
  const soon = size => LANDS.slice(0, size).map((x, d) => (d ? (size / 2 - d) / (size / 2) + 1.5 * (3.5 * x - 1) : 0));
  const SOON = { 32: soon(32), 40: soon(40) };
  // How uneven a board is: the gap between the luckiest and the unluckiest of these characters.
  function unfairness(board, chars) {
    const n = board.length, big = n > SMALL, table = big ? LUCK_BIG : LUCK, head = big ? HEAD_START_BIG : HEAD_START;
    const luck = (chars || FIRST_FOUR).map(c => {
      const home = homeOf({ board }, c);
      return board.reduce((sum, s, i) => sum + (table[SPACES[s].name] || 0) * SOON[n][(i - home + n) % n], head[c] || 0);
    });
    return Math.max(...luck) - Math.min(...luck);
  }
  function fairBoard() {
    let best, low = Infinity;
    for (let i = 0; i < 3000 && low > RULES.fairBoard; i++) {
      const board = shuffledBoard(), u = unfairness(board);
      if (u < low) { low = u; best = board; }
    }
    return best;
  }
  // With this many characters a fair big board is rare, so start from a random one and keep swaps that make it fairer.
  function fairBigBoard(chars) {
    let best, low = Infinity;
    for (let start = 0; start < 6 && low > RULES.fairBoard; start++) {
      let board = bigBoard(), now = unfairness(board, chars);
      for (let i = 0; i < 1500 && now > RULES.fairBoard; i++) {
        const b = board.slice(), q = 5 * Math.floor(rng() * 8), k = [1, 3, 4];
        if (rng() < 0.4) { // two districts change places
          const r = 5 * Math.floor(rng() * 8);
          for (let j = 0; j < 5; j++) [b[q + j], b[r + j]] = [b[r + j], b[q + j]];
        } else { // two spaces of a district change places, or one is replaced by a space that was left out
          const x = q + k[Math.floor(rng() * 3)], y = q + k[Math.floor(rng() * 3)], s = SPACES[b[x]];
          const spare = SPACES.map((_, j) => j).filter(j => SPACES[j].zone === s.zone && !b.includes(j));
          if (x === y && s.type !== 'zone' && spare.length) b[x] = spare[Math.floor(rng() * spare.length)]; else [b[x], b[y]] = [b[y], b[x]];
        }
        const u = unfairness(b, chars);
        if (u <= now) { board = b; now = u; }
      }
      if (now < low) { low = now; best = board; }
    }
    return best;
  }
  const sizeOf = g => (g.board || PRINTED).length;
  const spaceAt = (g, i) => SPACES[g.board ? g.board[i] : i];
  const homeOf = (g, char) => (g.board || PRINTED).findIndex(s => SPACES[s].char === char);

  /* ---------- setup ---------- */
  // picks: [{name, char}], first: char of the player who starts (the youngest), opts: {mode, goal: milestones needed
  // to win, board: only to fix the layout, for tests}. char is a slot id here.
  function createGame(picks, first, opts) {
    const { mode = 'villagers', goal = 2 } = opts || {}, slots = SLOT_ORDER.filter(c => picks.some(p => p.char === c)), chars = [...new Set(slots.map(charOf))];
    const big = opts && opts.board ? opts.board.length > SMALL : chars.length > 4 || chars.some(c => !FIRST_FOUR.includes(c));
    const board = (opts && opts.board) || (big ? fairBigBoard(chars) : fairBoard());
    const players = slots.map((slot, i) => {
      const res = {}, c = charOf(slot);
      RES.forEach(r => { res[r] = startOf(c, goal)[r] || 0; });
      return { seat: i, slot, char: c, goal, team: mode === 'teams', name: picks.find(p => p.char === slot).name, pos: homeOf({ board }, c),
        cash: RULES.startCash, res, done: [false, false], skip: 0, insured: false, seed: null };
    });
    const start = Math.max(0, players.findIndex(p => p.slot === first));
    const g = { mode, goal, players, board, supply: supplyFor(players.length, big), starter: start, turn: start, round: 1, stage: 'roll', dice: null, season: null,
      deck: shuffle(Object.keys(CARDS)), discard: [], card: null, pending: null, nextId: 1,
      trade: null, blockedRound: 0, move: null, winner: null, log: [] };
    log(g, 'The board has been shuffled.');
    if (goal === 1) log(g, 'The first to complete a milestone wins.');
    log(g, players[start].name + ' goes first.');
    rollSeason(g);
    return g;
  }

  /* ---------- helpers ---------- */
  function log(g, text, kind) {
    g.log.push({ n: g.nextId++, text, kind: kind || '' });
    if (g.log.length > 40) g.log.shift();
  }
  // Everyone sees that a card moved, but only the seats involved see which one.
  function secretly(g, seats, open, hidden, kind) {
    log(g, open, kind);
    g.log[g.log.length - 1].secret = { seats, text: hidden };
  }

  /* There is a fixed number of each resource card. Whatever nobody holds is in the bank, so the bank's stock is
     worked out rather than stored. Views sent to players hide hands, so those carry the stock in g.bank. */
  function supplyFor(n, big) {
    const out = {};
    RES.forEach(r => { out[r] = r === 'fruit' && !big ? 0 : RULES.supply[n][r === 'gold' ? 0 : 1]; });
    return out;
  }
  function stock(g, r) {
    if (g.bank) return g.bank[r];
    return Math.max(0, (g.supply || supplyFor(g.players.length))[r] - g.players.reduce((s, p) => s + p.res[r] + (p.seed === r ? 1 : 0), 0));
  }
  // Takes up to n cards from the bank and returns how many there were. Paying a card back is just p.res[r]--.
  function gain(g, p, r, n) {
    n = n || 1;
    const got = Math.min(n, stock(g, r));
    p.res[r] += got;
    if (got < n) log(g, 'The bank ' + (got ? 'had only ' + got : 'has no') + ' ' + RESOURCES[r] + (got ? '.' : ' left.'), 'bad');
    return got;
  }
  // Gives a set like {cloth: 1, food: 1} and returns " and gets ..." for the log.
  function rewardText(g, p, reward) {
    const got = Object.keys(reward).filter(r => gain(g, p, r, reward[r]));
    return got.length ? ' and gets ' + got.map(one).join(' and ') : '';
  }
  // One card each, starting with the player whose turn it is, until the bank runs out.
  function dealAll(g, p, r) {
    const got = afterYou(g, p).filter(q => stock(g, r) && ++q.res[r]);
    if (got.length === g.players.length) return log(g, 'Everyone gains ' + one(r) + '.', 'good');
    log(g, 'The bank runs out of ' + RESOURCES[r] + '. ' + (got.length ? got.map(q => q.name).join(' and ') + ' got 1.' : 'Nobody gets any.'), 'bad');
  }
  const cur = g => g.players[g.turn];
  const others = (g, p) => g.players.filter(q => q !== p);
  const mateOf = (g, p) => (g.mode === 'teams' ? g.players.find(q => q.char === p.char && q.seat !== p.seat) : undefined);
  const sameSide = (g, a, b) => a === b || (g.mode === 'teams' && g.players[a].char === g.players[b].char);
  const total = p => RES.reduce((s, r) => s + p.res[r], 0);
  const owned = p => RES.filter(r => p.res[r] > 0);
  const one = r => '1 ' + (r === 'docs' ? 'Doc' : RESOURCES[r]);
  const resOpts = list => list.map(r => ({ v: r, label: RESOURCES[r], res: r }));
  const playerOpts = list => list.map(q => ({ v: q.seat, label: q.name }));
  const afterYou = (g, p) => g.players.map((_, i) => g.players[(p.seat + i) % g.players.length]);

  function rollSeason(g) {
    const roll = die(4);
    g.season = { idx: roll - 1, number: g.season ? g.season.number + 1 : 1 };
    log(g, 'Season dice: ' + roll + '. ' + SEASONS[roll - 1].name + ' begins and bank prices change.', 'season');
  }

  // A single-option question answers itself, so a decision can never be a dead end.
  function ask(g, p, kind, prompt, options, ctx) {
    if (!options.length) { log(g, 'Nothing to choose, so nothing happens.'); return; }
    if (options.length === 1) { handlers[kind](g, p, options[0].v, ctx || {}); return; }
    g.pending = { id: g.nextId++, seat: p.seat, kind, prompt, options, ctx: ctx || {} };
  }

  /* Forced Shortage Rule. When the current player cannot pay, they owe a debt: {seat, res, reward, cash, to, donate}.
     They can trade to get what they need, then pay it, or go home. res lists what is accepted, preferred first. */
  function owe(g, p, debt) {
    g.debt = Object.assign({ seat: p.seat }, debt);
    log(g, p.name + ' owes ' + owed(g.debt) + (debt.cash ? ' but has only ' + money(p.cash) : '') + ' and may trade for it.', 'bad');
  }
  const owed = d => (d.cash ? money(d.cash) + ' rent' : d.res.map(one).join(' or '));
  const canPay = g => { const d = g.debt, p = g.players[d.seat]; return d.cash ? p.cash >= d.cash : d.res.some(r => p.res[r] > 0); };
  // Players who share a home split the rent.
  function payRent(g, p, cash, to) {
    p.cash -= cash;
    to.forEach(s => { g.players[s].cash += cash / to.length; });
    log(g, p.name + ' pays ' + to.map(s => g.players[s].name).join(' and ') + ' ' + money(cash) + ' rent.', 'bad');
  }
  function payDebt(g, p) {
    const d = g.debt;
    g.debt = null;
    if (d.cash) {
      return payRent(g, p, d.cash, [].concat(d.to));
    }
    if (d.donate) return cardEffects.donation(g, p);
    const r = d.res.find(x => p.res[x] > 0);
    p.res[r]--;
    const reward = r === d.res[0] && d.reward;
    log(g, p.name + ' pays ' + one(r) + (reward ? rewardText(g, p, reward) : '') + '.', reward ? 'good' : 'bad');
  }

  /* How player a feels about player b, from -2 to 2. Generous trades raise it, stingy ones and theft lower it.
     It moves by exactly what a trade gave or took at bank prices, so nobody can earn it for free. Only bots act on it. */
  const feels = (g, a, b) => (g.goodwill && g.goodwill[a + '>' + b]) || 0;
  function feel(g, a, b, by) {
    g.goodwill = g.goodwill || {};
    g.goodwill[a + '>' + b] = Math.max(-2, Math.min(2, feels(g, a, b) + by));
  }
  const marketValue = (g, b) => b.cash + Object.keys(b.res).reduce((s, r) => s + b.res[r] * price(g, r), 0);

  function goHome(g, p) {
    p.pos = homeOf(g, p.char);
    log(g, p.name + ' cannot pay and goes back to their Home Zone (no salary).', 'bad');
  }

  function insuredAgainst(g, p, what) {
    if (!p.insured) return false;
    p.insured = false;
    log(g, p.name + '\u2019s insurance covers ' + what + '.', 'good');
    return true;
  }

  function nextTurn(g) {
    g.trade = null; g.offers = 0; g.trades = 0; g.swapped = false; g.sold = false; g.asked = []; g.card = null; g.dice = null; g.move = null;
    for (;;) {
      g.turn = (g.turn + 1) % g.players.length;
      if (g.turn === g.starter) {
        g.round++;
        if ((g.round - 1) % RULES.roundsPerSeason === 0) rollSeason(g);
      }
      const p = cur(g);
      if (!p.skip) break;
      p.skip--;
      log(g, p.name + ' skips this turn.', 'bad');
    }
    g.stage = 'roll';
  }

  // Moves clockwise, collecting salary whenever the Home Zone is passed or reached.
  function advance(g, p, steps) {
    const home = homeOf(g, p.char);
    for (let i = 0; i < steps; i++) {
      p.pos = (p.pos + 1) % sizeOf(g);
      if (p.pos === home) { p.cash += RULES.salary; log(g, p.name + ' reaches home and collects ' + money(RULES.salary) + '.', 'good'); }
    }
  }

  function travelTo(g, p, to) {
    log(g, p.name + ' travels to ' + spaceAt(g, to).name + '.');
    advance(g, p, (to - p.pos + sizeOf(g)) % sizeOf(g));
    land(g, p);
  }

  /* ---------- landing on a space ---------- */
  function land(g, p) {
    const s = spaceAt(g, p.pos);
    switch (s.type) {
      case 'action': return drawCard(g, p);
      case 'home': {
        if (s.char === p.char) {
          const b = CHARACTERS[p.char].bonus;
          if (gain(g, p, b)) log(g, p.name + ' is home: +' + one(b) + '.', 'good');
          return;
        }
        const owners = g.players.filter(q => q.char === s.char).map(q => q.seat);
        if (!owners.length) return;
        if (p.cash < RULES.rent) return owe(g, p, { cash: RULES.rent, to: owners });
        return payRent(g, p, RULES.rent, owners);
      }
      case 'gain':
        if (gain(g, p, s.res)) log(g, s.name + ': ' + p.name + ' gains ' + one(s.res) + '.', 'good');
        return;
      case 'skip':
        p.skip++;
        return log(g, s.name + ': ' + p.name + ' will skip their next turn.', 'bad');
      case 'lose':
        if (s.disaster && insuredAgainst(g, p, s.name)) return;
        if (p.res[s.res] > 0) {
          p.res[s.res]--;
          let msg = s.name + ': ' + p.name + ' pays ' + one(s.res);
          if (s.reward) msg += rewardText(g, p, s.reward);
          return log(g, msg + '.', s.reward ? 'good' : 'bad');
        }
        if (s.alt === 'skip') {
          p.skip++;
          return log(g, s.name + ': no ' + RESOURCES[s.res] + ', so ' + p.name + ' will skip their next turn.', 'bad');
        }
        if (s.alt && p.res[s.alt] > 0) {
          p.res[s.alt]--;
          return log(g, s.name + ': no ' + RESOURCES[s.res] + ', so ' + p.name + ' pays ' + one(s.alt) + '.', 'bad');
        }
        return owe(g, p, { res: s.alt ? [s.res, s.alt] : [s.res], reward: s.reward });
      case 'temple': {
        const r = die(6);
        if (r >= 4) { log(g, 'Temple Fortune: rolled ' + r + ', a Blessing.' + (gain(g, p, 'faith') ? ' ' + p.name + ' gains 1 Faith.' : ''), 'good'); return; }
        log(g, 'Temple Fortune: rolled ' + r + ', a Bad Omen. ' + p.name + ' loses 1 Faith.', 'bad');
        if (p.res.faith > 0) p.res.faith--; else owe(g, p, { res: ['faith'] });
        return;
      }
      case 'insurance':
        if (p.insured) return log(g, p.name + ' is already insured.');
        if (!p.res.gold) return log(g, p.name + ' has no Gold for insurance.');
        return ask(g, p, 'insure', 'Pay 1 Gold to ignore your next disaster event?',
          [{ v: 'yes', label: 'Pay 1 Gold' }, { v: 'no', label: 'No thanks' }]);
      case 'seedbank':
        if (p.seed) {
          const r = p.seed;
          p.seed = null; p.res[r]++; // their own card back, and the rest from the bank
          const n = 1 + gain(g, p, r, RULES.seedBankMultiplier - 1);
          log(g, p.name + ' retrieves ' + (n > 1 ? n + ' ' + RESOURCES[r] : one(r)) + ' from the Seed Bank.', 'good');
        }
        if (!total(p)) return;
        return ask(g, p, 'seed', 'Store 1 resource in the Seed Bank? You get double when you next land here.',
          resOpts(owned(p)).concat({ v: 'no', label: 'Store nothing' }));
      case 'festive':
        if (!p.res.faith) return log(g, p.name + ' has no Faith to spend at the Festive Grounds.');
        return ask(g, p, 'festive', 'Spend 1 Faith to get 2 of one resource?',
          resOpts(RES.filter(r => r === 'faith' || stock(g, r))).concat({ v: 'no', label: 'No thanks' }));
      case 'travel':
        return askTravel(g, p);
    }
  }

  function askTravel(g, p) {
    ask(g, p, 'travel', 'Travel to any spot on the board.',
      Array.from({ length: sizeOf(g) }, (_, i) => ({ v: i, label: spaceAt(g, i).name, space: i })).filter(o => o.v !== p.pos));
  }

  /* ---------- action cards ---------- */
  function drawCard(g, p) {
    if (!g.deck.length) { g.deck = shuffle(g.discard); g.discard = []; }
    const id = g.deck.pop();
    g.discard.push(id);
    g.card = { id, seat: p.seat };
    log(g, p.name + ' draws ' + CARDS[id].name + '.', 'card');
    cardEffects[id](g, p);
  }

  const YES_NO = (yes, no) => [{ v: 'yes', label: yes }, { v: 'no', label: no || 'No thanks' }];
  const cardEffects = {
    hostile(g, p) {
      if (!total(p)) return log(g, p.name + ' has nothing to swap.');
      ask(g, p, 'hostileWho', 'Swap 1 resource with which player?', playerOpts(others(g, p).filter(total)));
    },
    gambling(g, p) { ask(g, p, 'gamble', 'Who do you gamble against?', playerOpts(others(g, p))); },
    roadblock(g) { g.blockedRound = g.round; log(g, 'No bank trading for the rest of round ' + g.round + '.', 'bad'); },
    flood(g) {
      g.players.forEach(q => {
        if (!q.res.food || insuredAgainst(g, q, 'the Flash Flood')) return;
        q.res.food--;
      });
      log(g, 'The flood takes 1 Food from every uninsured player who has any.', 'bad');
    },
    raid(g, p) {
      if (!p.res.docs) return owe(g, p, { res: ['docs'] });
      p.res.docs--; log(g, p.name + ' loses 1 Doc.', 'bad');
    },
    bribe(g, p) {
      if (!p.res.gold) return log(g, p.name + ' has no Gold for a bribe.');
      if (!stock(g, 'docs')) return log(g, 'The bank has no Docs left.', 'bad');
      ask(g, p, 'bribe', 'Pay 1 Gold and get 1 Doc?', YES_NO('Pay 1 Gold'));
    },
    gifts(g, p) { nextGift(g, p, afterYou(g, p).filter(total).map(q => q.seat), []); },
    goldtax(g, p) {
      const n = g.players.map(q => q.res.gold), hi = Math.max(...n), lo = Math.min(...n);
      if (!hi) return log(g, 'Nobody has any Gold.');
      ask(g, p, 'taxFrom', 'Tied for most Gold. Who gives 1 Gold?', playerOpts(g.players.filter(q => q.res.gold === hi)), { lo });
    },
    bureaucrat(g, p) { if (gain(g, p, 'docs')) log(g, p.name + ' gains 1 Doc.', 'good'); },
    debris(g, p) {
      const r = die(6), b = CHARACTERS[p.char].bonus, n = r < 3 ? 0 : gain(g, p, b, r < 5 ? 1 : 2);
      log(g, 'Rolled ' + r + ': ' + (n ? p.name + ' gains ' + n + ' ' + RESOURCES[b] + '.' : 'nothing.'), n ? 'good' : '');
    },
    eating(g, p) { ask(g, p, 'eatA', 'Choose the first competitor.', playerOpts(g.players)); },
    scholar(g, p) {
      if (!p.res.docs) return log(g, p.name + ' has no Doc for the scholarship.');
      if (!stock(g, 'faith')) return log(g, 'The bank has no Faith left.', 'bad');
      ask(g, p, 'scholar', 'Pay 1 Doc and gain 2 Faith?', YES_NO('Pay 1 Doc'));
    },
    blackmkt(g, p) {
      const can = p.res.faith ? RES.filter(r => p.res[r] > (r === 'faith' ? 1 : 0) && (r === 'gold' || stock(g, 'gold'))) : [];
      if (!can.length) return log(g, p.name + ' cannot use the Black Market.');
      ask(g, p, 'blackmkt', 'Trade 1 resource and 1 Faith for 2 Gold?', resOpts(can).concat({ v: 'no', label: 'No thanks' }));
    },
    surplus(g, p) { dealAll(g, p, 'food'); },
    corrupt(g, p) {
      if (p.res.gold < 2) return handlers.corrupt(g, p, 'no');
      ask(g, p, 'corrupt', 'Pay 2 Gold or skip your next turn?', YES_NO('Pay 2 Gold', 'Skip next turn'));
    },
    blessing(g, p) { dealAll(g, p, 'faith'); },
    smuggler(g, p) { ask(g, p, 'stealWho', 'Steal 1 resource from which player?', playerOpts(others(g, p).filter(total))); },
    farming(g, p) {
      const o = [];
      if (p.res.food && stock(g, 'oxygen')) o.push({ v: 'food', label: 'Food \u2192 Oxygen' });
      if (p.res.oxygen && stock(g, 'food')) o.push({ v: 'oxygen', label: 'Oxygen \u2192 Food' });
      if (!o.length) return log(g, p.name + ' cannot swap Food and Oxygen.');
      ask(g, p, 'farming', 'Swap 1 Food and 1 Oxygen?', o.concat({ v: 'no', label: 'No thanks' }));
    },
    freeride(g, p) { askTravel(g, p); },
    donation(g, p) {
      if (!p.res.cloth) return owe(g, p, { res: ['cloth'], donate: true });
      ask(g, p, 'donate', 'Donate 1 Cloth to which player?', playerOpts(others(g, p)));
    }
  };

  // Everyone chooses a gift in turn, then all gifts move at once.
  function nextGift(g, p, queue, gifts) {
    if (queue.length) {
      const q = g.players[queue[0]];
      return ask(g, q, 'gift', 'Festive Season: gift 1 resource to the player on your left (' +
        g.players[(q.seat + 1) % g.players.length].name + ').', resOpts(owned(q)), { by: p.seat, queue: queue.slice(1), gifts });
    }
    gifts.forEach(([seat, r]) => {
      const a = g.players[seat], b = g.players[(seat + 1) % g.players.length];
      a.res[r]--; b.res[r]++;
      secretly(g, [a.seat, b.seat], a.name + ' gifts 1 card to ' + b.name + '.', a.name + ' gifts ' + one(r) + ' to ' + b.name + '.');
    });
  }

  const handlers = {
    insure(g, p, v) { if (v === 'yes') { p.res.gold--; p.insured = true; log(g, p.name + ' buys insurance.', 'good'); } },
    seed(g, p, v) { if (v !== 'no') { p.res[v]--; p.seed = v; secretly(g, [p.seat], p.name + ' stores 1 card in the Seed Bank.', p.name + ' stores ' + one(v) + ' in the Seed Bank.'); } },
    festive(g, p, v) { if (v !== 'no') { p.res.faith--; const n = gain(g, p, v, 2); log(g, p.name + ' spends 1 Faith and gets ' + (n > 1 ? '2 ' + RESOURCES[v] : one(v)) + '.', 'good'); } },
    travel(g, p, v) { travelTo(g, p, v); },
    hostileWho(g, p, v) {
      ask(g, p, 'hostileTake', 'Which resource do you want from ' + g.players[v].name + '?', resOpts(owned(g.players[v])), { to: v });
    },
    hostileTake(g, p, v, c) { ask(g, p, 'hostileGive', 'Which resource do you give in return?', resOpts(owned(p)), { to: c.to, take: v }); },
    hostileGive(g, p, v, c) {
      const q = g.players[c.to], opts = [{ v: 'yes', label: 'Accept the swap' }];
      if (q.res.gold) opts.push({ v: 'no', label: 'Refuse (pay 1 Gold)' });
      ask(g, q, 'hostileReply', p.name + ' wants your ' + one(c.take) + ' for their ' + one(v) + '.', opts, { by: p.seat, take: c.take, give: v });
    },
    hostileReply(g, q, v, c) {
      const p = g.players[c.by];
      if (v === 'no') { q.res.gold--; return log(g, q.name + ' pays 1 Gold to refuse the takeover.'); }
      feel(g, q.seat, p.seat, -0.3); q.res[c.take]--; p.res[c.take]++; p.res[c.give]--; q.res[c.give]++;
      log(g, p.name + ' swaps ' + one(c.give) + ' for ' + q.name + '\u2019s ' + one(c.take) + '.');
    },
    gamble(g, p, v) {
      const q = g.players[v];
      let a, b;
      do { a = die(6); b = die(6); } while (a === b);
      const [w, l] = a > b ? [p, q] : [q, p];
      const had = l.res.gold > 0;
      if (had) { l.res.gold--; w.res.gold++; }
      log(g, p.name + ' rolls ' + a + ', ' + q.name + ' rolls ' + b + '. ' + w.name + (had ? ' steals 1 Gold.' : ' wins, but ' + l.name + ' has no Gold.'));
    },
    bribe(g, p, v) { if (v === 'yes') { p.res.gold--; gain(g, p, 'docs'); log(g, p.name + ' pays 1 Gold for 1 Doc.'); } },
    scholar(g, p, v) { if (v === 'yes') { p.res.docs--; log(g, p.name + ' pays 1 Doc for ' + gain(g, p, 'faith', 2) + ' Faith.', 'good'); } },
    blackmkt(g, p, v) { if (v !== 'no') { p.res[v]--; p.res.faith--; log(g, p.name + ' trades ' + one(v) + ' and 1 Faith for ' + gain(g, p, 'gold', 2) + ' Gold.'); } },
    corrupt(g, p, v) {
      if (v === 'yes') { p.res.gold -= 2; return log(g, p.name + ' pays the official 2 Gold.', 'bad'); }
      p.skip++; log(g, p.name + ' will skip their next turn.', 'bad');
    },
    farming(g, p, v) {
      if (v === 'no') return;
      const to = v === 'food' ? 'oxygen' : 'food';
      p.res[v]--; gain(g, p, to); log(g, p.name + ' swaps ' + one(v) + ' for ' + one(to) + '.');
    },
    donate(g, p, v) { p.res.cloth--; g.players[v].res.cloth++; feel(g, v, p.seat, 0.5); log(g, p.name + ' donates 1 Cloth to ' + g.players[v].name + '.'); },
    stealWho(g, p, v) { ask(g, p, 'steal', 'Which resource do you steal from ' + g.players[v].name + '?', resOpts(owned(g.players[v])), { from: v }); },
    steal(g, p, v, c) { g.players[c.from].res[v]--; p.res[v]++; feel(g, c.from, p.seat, -0.6); secretly(g, [p.seat, c.from], p.name + ' steals 1 card from ' + g.players[c.from].name + '.', p.name + ' steals ' + one(v) + ' from ' + g.players[c.from].name + '.'); },
    gift(g, q, v, c) { nextGift(g, g.players[c.by], c.queue, c.gifts.concat([[q.seat, v]])); },
    taxFrom(g, p, v, c) {
      const from = g.players[v];
      ask(g, p, 'taxTo', 'Tied for least Gold. Who receives 1 Gold?', playerOpts(others(g, from).filter(q => q.res.gold === c.lo)), { from: v });
    },
    taxTo(g, p, v, c) {
      const a = g.players[c.from], b = g.players[v];
      a.res.gold--; b.res.gold++; log(g, 'Gold Tax: ' + a.name + ' gives 1 Gold to ' + b.name + '.');
    },
    eatA(g, p, v) { ask(g, p, 'eatB', 'Choose the second competitor.', playerOpts(others(g, g.players[v])), { a: v }); },
    eatB(g, p, v, c) {
      const a = g.players[c.a], b = g.players[v];
      if (a.res.food === b.res.food) return log(g, a.name + ' and ' + b.name + ' tie on Food, so nothing happens.');
      const [w, l] = a.res.food > b.res.food ? [a, b] : [b, a];
      log(g, w.name + ' out-eats ' + l.name + '.');
      if (l.res.gold) { l.res.gold--; w.res.gold++; log(g, l.name + ' gives 1 Gold to ' + w.name + '.'); }
      if (total(l)) ask(g, l, 'eatPay', 'You lost the Eating Competition. Give which resource to ' + w.name + '?', resOpts(owned(l)), { to: w.seat });
    },
    eatPay(g, l, v, c) { const w = g.players[c.to]; l.res[v]--; w.res[v]++; secretly(g, [l.seat, w.seat], l.name + ' gives 1 card to ' + w.name + '.', l.name + ' gives ' + one(v) + ' to ' + w.name + '.'); }
  };

  /* ---------- what the current player may do ---------- */
  const price = (g, r) => SEASONS[g.season.idx].prices[r];
  const sellPrice = (g, r) => price(g, r) - RULES.bankFee;
  const tradesLeft = g => Math.max(0, RULES.bankTrades - (g.trades || 0));
  // While an open offer is out, the bank and milestones wait, so nobody can say yes to one situation and get another.
  const free = g => g.winner === null && !g.pending && !(g.trade && g.trade.open);
  function bankList(g) {
    if (!free(g) || g.stage !== 'act' || g.blockedRound === g.round || !tradesLeft(g)) return [];
    return (spaceAt(g, cur(g).pos).trade || []).filter(r => !g.supply || g.supply[r]);
  }
  // On a two-arrow space: once per turn, any 1 resource for 1 of the two shown. Swapping and selling to the
  // bank in the same turn is not allowed, or buying cheap and swapping into something dear would print money.
  function swapList(g) {
    const s = spaceAt(g, cur(g).pos);
    if (!free(g) || g.stage !== 'act' || g.blockedRound === g.round || g.swapped || g.sold || !s.trade || s.type === 'market') return [];
    return s.trade.filter(r => stock(g, r));
  }
  const canAfford = (p, cost) => Object.keys(cost).every(r => p.res[r] >= cost[r]);
  // What can pay for a milestone: this player's cards, plus their partner's in teams.
  function together(g, p) {
    const mate = mateOf(g, p), out = {};
    RES.forEach(r => { out[r] = p.res[r] + (mate ? mate.res[r] : 0); });
    return out;
  }
  function atClaimSpot(g, p) { const s = spaceAt(g, p.pos); return !!s.claim || s.char === p.char; }
  function claimable(g) {
    const p = cur(g);
    if (!free(g) || g.debt || g.stage !== 'act' || !atClaimSpot(g, p)) return [];
    return [0, 1].filter(i => !p.done[i] && canAfford({ res: together(g, p) }, milestones(p)[i].cost));
  }

  // Bundles are {cash, res:{gold:1,...}}. Returns a clean copy, or null if malformed.
  function cleanBundle(b) {
    if (!b || typeof b !== 'object') return null;
    const n = x => (x === undefined ? 0 : Number.isInteger(x) && x >= 0 && x < 1e6 ? x : NaN);
    const out = { cash: n(b.cash), res: {} };
    let sum = out.cash;
    RES.forEach(r => { const q = n((b.res || {})[r]); if (q !== 0) out.res[r] = q; sum += q; });
    if (Number.isNaN(sum)) return null;
    out.empty = sum === 0;
    return out;
  }
  const covers = (p, b) => p.cash >= b.cash && canAfford(p, b.res);
  function moveBundle(a, b, x) {
    a.cash -= x.cash; b.cash += x.cash;
    Object.keys(x.res).forEach(r => { a.res[r] -= x.res[r]; b.res[r] += x.res[r]; });
  }

  // Player `me` takes trade t, which its sender has already committed to.
  function strike(g, t, me) {
    const from = g.players[t.from];
    g.trade = null;
    if (!covers(from, t.give) || !covers(me, t.get)) return log(g, 'That trade can no longer be covered.');
    // Each side remembers how the other treated them, at today's bank prices. Helping someone in debt counts extra.
    const edge = (marketValue(g, t.give) - marketValue(g, t.get)) / 400, wasStuck = g.debt && !canPay(g);
    feel(g, me.seat, t.from, edge); feel(g, t.from, me.seat, -edge);
    moveBundle(from, me, t.give); moveBundle(me, from, t.get);
    if (wasStuck && canPay(g)) feel(g, t.from, me.seat, 0.25);
    g.asked = (g.asked || []).filter(s => s !== me.seat);
    log(g, from.name + ' and ' + me.name + ' trade: ' + describe(t.give) + ' for ' + describe(t.get) + '.', 'trade');
  }
  // The seats that still have to answer the current offer.
  const asked = g => (g.pending || !g.trade ? [] : g.trade.open || [g.trade.to]);
  /* An open offer goes to everyone: t.open lists who has not answered and t.yes who would take it. The sender picks
     from those at any time. Once all have answered, a single taker gets it, and with none the offer ends.
     t.to is the seat the game waits for: the next to answer, then the sender. */
  function settleOpen(g, t) {
    if (t.open.length) { t.to = t.open[0]; return; }
    if (t.yes.length === 1) return strike(g, t, g.players[t.yes[0]]);
    if (t.yes.length) { t.to = t.from; return; }
    g.trade = null;
    log(g, 'Nobody takes ' + g.players[t.from].name + '\u2019s offer.');
  }

  /* ---------- the only way to change a game: returns an error string, or null ---------- */
  function apply(g, seat, a) {
    if (!a || typeof a !== 'object') return 'Unknown action.';
    if (g.winner !== null) return 'The game is over.';
    const me = g.players[seat];
    if (!me) return 'You are not in this game.';

    if (a.t === 'choose') {
      const d = g.pending;
      if (!d || d.id !== a.id) return 'That choice is no longer open.';
      if (d.seat !== seat) return 'That choice is not yours.';
      if (!d.options.some(o => o.v === a.v)) return 'That is not one of the options.';
      g.pending = null;
      handlers[d.kind](g, me, a.v, d.ctx);
      return null;
    }
    if (a.t === 'answer') {
      const t = g.trade;
      if (!t || t.id !== a.id) return 'That offer is no longer open.';
      if (!asked(g).includes(seat)) return t.yes && seat !== t.from ? 'You already answered.' : 'That offer is not for you.';
      const from = g.players[t.from];
      if (a.yes) {
        if (!covers(me, t.get)) return 'You cannot cover that trade.';
        if (!t.open) { strike(g, t, me); return null; }
        t.yes.push(seat);
        log(g, me.name + ' would take ' + from.name + '\u2019s offer.');
      } else {
        log(g, me.name + ' declines ' + from.name + '\u2019s offer.');
        g.refused = g.refused || {}; g.refused[t.from + '>' + seat] = g.round; // bots wait before asking again
        if (!t.open) g.trade = null;
      }
      if (t.open) { t.open = t.open.filter(s => s !== seat); settleOpen(g, t); }
      return null;
    }

    if (seat !== g.turn) return 'It is not your turn.';
    if (g.pending) return 'Waiting for ' + g.players[g.pending.seat].name + ' to choose.';

    switch (a.t) {
      case 'roll': {
        if (g.stage !== 'roll') return 'You already rolled.';
        const n = die(6), from = me.pos;
        g.trade = null; g.dice = n; g.stage = 'act';
        log(g, me.name + ' rolls ' + n + '.');
        advance(g, me, n);
        g.move = { id: g.nextId++, seat, from, to: me.pos };
        log(g, me.name + ' lands on ' + spaceAt(g, me.pos).name + '.');
        land(g, me);
        return null;
      }
      case 'bank': {
        if (g.stage !== 'act') return 'Roll first.';
        if (g.blockedRound === g.round) return 'Road Blocked: no bank trading this round.';
        if (!tradesLeft(g)) return 'You have used your ' + RULES.bankTrades + ' bank trades this turn.';
        if (!bankList(g).includes(a.res)) return 'The bank does not trade that here.';
        const cost = a.dir === 'sell' ? sellPrice(g, a.res) : price(g, a.res);
        if (a.dir === 'buy') {
          if (!stock(g, a.res)) return 'The bank has no ' + RESOURCES[a.res] + ' left.';
          if (me.cash < cost) return 'Not enough cash.';
          me.cash -= cost; gain(g, me, a.res);
        } else if (a.dir === 'sell') {
          if (g.swapped) return 'You swapped this turn, so you cannot sell to the bank.';
          if (!me.res[a.res]) return 'You have none to sell.';
          me.cash += cost; me.res[a.res]--; g.sold = true;
        } else return 'Unknown action.';
        g.trades = (g.trades || 0) + 1;
        log(g, me.name + (a.dir === 'buy' ? ' buys ' : ' sells ') + one(a.res) + ' for ' + money(cost) + '.', 'trade');
        return null;
      }
      case 'swap': {
        if (!swapList(g).includes(a.get)) return 'You cannot swap for that now.';
        if (!RES.includes(a.give) || a.give === a.get || !me.res[a.give]) return 'You cannot swap that.';
        me.res[a.give]--; gain(g, me, a.get); g.swapped = true;
        log(g, me.name + ' swaps ' + one(a.give) + ' for ' + one(a.get) + '.', 'trade');
        return null;
      }
      case 'claim': {
        if (!claimable(g).includes(a.i)) return 'You cannot claim that milestone now.';
        const m = milestones(me)[a.i];
        const mate = mateOf(g, me);
        Object.keys(m.cost).forEach(r => { const mine = Math.min(me.res[r], m.cost[r]); me.res[r] -= mine; if (mate) mate.res[r] -= m.cost[r] - mine; });
        me.done[a.i] = true; if (mate) mate.done[a.i] = true;
        log(g, me.name + ' completes ' + m.name + '!', 'win');
        if (me.done.filter(Boolean).length >= (g.goal || 2)) { g.winner = seat; g.trade = null; log(g, me.name + (mate ? ' and ' + mate.name + ' win' : ' wins') + ' Delta Dynasty!', 'win'); }
        return null;
      }
      case 'offer': {
        const all = a.to === 'all', to = all ? null : g.players[a.to], give = cleanBundle(a.give), get = cleanBundle(a.get);
        if (!all && (!to || to === me)) return 'Pick another player.';
        if (!give || !get) return 'That offer is not valid.';
        if (give.empty && get.empty) return 'The offer is empty.';
        if (!covers(me, give)) return 'You do not have that much to give.';
        if (all) {
          const open = afterYou(g, me).slice(1).map(q => q.seat);
          g.trade = { id: g.nextId++, from: seat, to: open[0], open, yes: [], give, get };
          log(g, me.name + ' offers everyone ' + describe(give) + ' for ' + describe(get) + '.', 'trade');
          return null;
        }
        g.offers = (g.offers || 0) + 1; g.asked = (g.asked || []).concat(a.to); // this turn; bots use both to avoid nagging
        g.trade = { id: g.nextId++, from: seat, to: a.to, give, get };
        log(g, me.name + ' offers ' + to.name + ' ' + describe(give) + ' for ' + describe(get) + '.', 'trade');
        return null;
      }
      case 'pick': {
        const t = g.trade;
        if (!t || !t.open || t.id !== a.id) return 'That offer is no longer open.';
        if (!t.yes.includes(a.to)) return 'That player has not said yes.';
        strike(g, t, g.players[a.to]);
        return null;
      }
      case 'cancel':
        if (!g.trade) return 'There is no offer to cancel.';
        g.trade = null;
        return null;
      case 'pay':
        if (!g.debt) return 'You owe nothing.';
        if (!canPay(g)) return 'You do not have it yet.';
        g.trade = null;
        payDebt(g, me);
        return null;
      case 'home':
        if (!g.debt) return 'You owe nothing.';
        if (canPay(g)) return 'You can pay, so you must.';
        g.debt = null; g.trade = null;
        goHome(g, me);
        return null;
      case 'end':
        if (g.stage !== 'act') return 'Roll first.';
        if (g.debt) return 'Pay what you owe or go home first.';
        nextTurn(g);
        return null;
    }
    return 'Unknown action.';
  }

  function describe(b) {
    const parts = Object.keys(b.res).map(r => (b.res[r] === 1 ? one(r) : b.res[r] + ' ' + RESOURCES[r]));
    if (b.cash) parts.unshift(money(b.cash));
    return parts.join(', ') || 'nothing';
  }

  // The seat the game is waiting for.
  const waitingFor = g => (g.pending ? g.pending.seat : g.trade ? g.trade.to : g.turn);
  /* What a screen controlling these seats may see. Other players' cash, cards, stored seeds and choices are left
     out, as are the order of the deck and the bots' goodwill. Hands are shown once someone has won. */
  function viewFor(g, seats) {
    const runs = s => g.winner !== null || seats.includes(s), sees = s => runs(s) || seats.some(x => sameSide(g, x, s)); // partners see each other's cards
    const v = JSON.parse(JSON.stringify(Object.assign({}, g, { deck: g.deck.length, discard: g.discard.length })));
    delete v.goodwill;
    v.bank = {}; v.supply = g.supply || supplyFor(g.players.length);
    // How many of each card are in hands, so everyone can tell what can be traded. Stored seeds are not.
    v.inHands = {};
    RES.forEach(r => { v.bank[r] = stock(g, r); v.inHands[r] = g.players.reduce((s, p) => s + p.res[r], 0); });
    v.players.forEach(p => { if (!sees(p.seat)) { p.cash = null; p.res = null; if (p.seed) p.seed = 'hidden'; } });
    const d = v.pending;
    if (d) { if (runs(d.seat)) delete d.ctx; else v.pending = { id: d.id, seat: d.seat, kind: d.kind }; }
    v.log.forEach(l => { if (l.secret && (g.winner !== null || l.secret.seats.some(sees))) { l.text = l.secret.text; l.own = true; } delete l.secret; });
    return v;
  }

  root.DD = { createGame, PRINTED, bigBoard, unfairness, slotsFor, charOf, milestones, startOf, cannotStart, mateOf, sameSide, together, sizeOf, spaceAt, homeOf, apply, bankList, swapList, tradesLeft, sellPrice, claimable, atClaimSpot, price, waitingFor, asked, owed, canPay, feels, describe, covers, stock, viewFor, setRng, land, cardEffects, log };
  if (typeof module !== 'undefined') module.exports = root.DD;
})(typeof window !== 'undefined' ? window : globalThis);
