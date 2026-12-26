/* Delta Dynasty rules engine. No DOM and no network: a plain JSON state plus apply().
   Every question the game asks a player is one "pending" decision with a list of options,
   answered with {t:'choose', id, v}. */
(function (root) {
  const D = root.DDData || require('./data.js');
  const { RULES, RESOURCES, SEASONS, CHARACTERS, SPACES, CARDS, money } = D;
  const RES = Object.keys(RESOURCES);
  const CHAR_ORDER = Object.keys(CHARACTERS);

  let rng = Math.random;
  const setRng = f => { rng = f; };
  const die = n => 1 + Math.floor(rng() * n);
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- setup ---------- */
  // picks: [{name, char}], first: char of the player who starts (the youngest)
  function createGame(picks, first) {
    const players = CHAR_ORDER.filter(c => picks.some(p => p.char === c)).map((c, i) => {
      const res = {};
      RES.forEach(r => { res[r] = CHARACTERS[c].start[r] || 0; });
      return { seat: i, char: c, name: picks.find(p => p.char === c).name, pos: CHARACTERS[c].home,
        cash: RULES.startCash, res, done: [false, false], skip: 0, insured: false, seed: null };
    });
    const start = Math.max(0, players.findIndex(p => p.char === first));
    const g = { players, starter: start, turn: start, round: 1, stage: 'roll', dice: null, season: null,
      deck: shuffle(Object.keys(CARDS)), discard: [], card: null, pending: null, nextId: 1,
      trade: null, blockedRound: 0, move: null, winner: null, log: [] };
    log(g, players[start].name + ' goes first.');
    rollSeason(g);
    return g;
  }

  /* ---------- helpers ---------- */
  function log(g, text, kind) {
    g.log.push({ n: g.nextId++, text, kind: kind || '' });
    if (g.log.length > 80) g.log.shift();
  }
  const cur = g => g.players[g.turn];
  const others = (g, p) => g.players.filter(q => q !== p);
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
    log(g, p.name + ' owes ' + owed(g.debt) + ' and may trade for it.', 'bad');
  }
  const owed = d => (d.cash ? money(d.cash) + ' rent' : d.res.map(one).join(' or '));
  const canPay = g => { const d = g.debt, p = g.players[d.seat]; return d.cash ? p.cash >= d.cash : d.res.some(r => p.res[r] > 0); };
  function payDebt(g, p) {
    const d = g.debt;
    g.debt = null;
    if (d.cash) {
      p.cash -= d.cash; g.players[d.to].cash += d.cash;
      return log(g, p.name + ' pays ' + g.players[d.to].name + ' ' + money(d.cash) + ' rent.', 'bad');
    }
    if (d.donate) return cardEffects.donation(g, p);
    const r = d.res.find(x => p.res[x] > 0);
    p.res[r]--;
    const reward = r === d.res[0] && d.reward;
    if (reward) Object.keys(reward).forEach(x => { p.res[x] += reward[x]; });
    log(g, p.name + ' pays ' + one(r) + (reward ? ' and gets ' + Object.keys(reward).map(one).join(' and ') : '') + '.', reward ? 'good' : 'bad');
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
    p.pos = CHARACTERS[p.char].home;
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
    for (let i = 0; i < steps; i++) {
      p.pos = (p.pos + 1) % SPACES.length;
      if (p.pos === CHARACTERS[p.char].home) { p.cash += RULES.salary; log(g, p.name + ' reaches home and collects ' + money(RULES.salary) + '.', 'good'); }
    }
  }

  function travelTo(g, p, to) {
    log(g, p.name + ' travels to ' + SPACES[to].name + '.');
    advance(g, p, (to - p.pos + SPACES.length) % SPACES.length);
    land(g, p);
  }

  /* ---------- landing on a space ---------- */
  function land(g, p) {
    const s = SPACES[p.pos];
    switch (s.type) {
      case 'action': return drawCard(g, p);
      case 'home': {
        if (s.char === p.char) {
          const b = CHARACTERS[p.char].bonus;
          p.res[b]++;
          return log(g, p.name + ' is home: +' + one(b) + '.', 'good');
        }
        const owner = g.players.find(q => q.char === s.char);
        if (!owner) return;
        if (p.cash < RULES.rent) return owe(g, p, { cash: RULES.rent, to: owner.seat });
        p.cash -= RULES.rent; owner.cash += RULES.rent;
        return log(g, p.name + ' pays ' + owner.name + ' ' + money(RULES.rent) + ' rent.', 'bad');
      }
      case 'gain':
        p.res[s.res]++;
        return log(g, s.name + ': ' + p.name + ' gains ' + one(s.res) + '.', 'good');
      case 'skip':
        p.skip++;
        return log(g, s.name + ': ' + p.name + ' will skip their next turn.', 'bad');
      case 'lose':
        if (s.disaster && insuredAgainst(g, p, s.name)) return;
        if (p.res[s.res] > 0) {
          p.res[s.res]--;
          let msg = s.name + ': ' + p.name + ' pays ' + one(s.res);
          if (s.reward) {
            Object.keys(s.reward).forEach(r => { p.res[r] += s.reward[r]; });
            msg += ' and gets ' + Object.keys(s.reward).map(one).join(' and ');
          }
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
        if (r >= 4) { p.res.faith++; return log(g, 'Temple Fortune: rolled ' + r + ', a Blessing. ' + p.name + ' gains 1 Faith.', 'good'); }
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
          const n = RULES.seedBankMultiplier;
          p.res[p.seed] += n;
          log(g, p.name + ' retrieves ' + n + ' ' + RESOURCES[p.seed] + ' from the Seed Bank.', 'good');
          p.seed = null;
        }
        if (!total(p)) return;
        return ask(g, p, 'seed', 'Store 1 resource in the Seed Bank? You get double when you next land here.',
          resOpts(owned(p)).concat({ v: 'no', label: 'Store nothing' }));
      case 'festive':
        if (!p.res.faith) return log(g, p.name + ' has no Faith to spend at the Festive Grounds.');
        return ask(g, p, 'festive', 'Spend 1 Faith to get 2 of one resource?',
          resOpts(RES).concat({ v: 'no', label: 'No thanks' }));
      case 'travel':
        return askTravel(g, p);
    }
  }

  function askTravel(g, p) {
    ask(g, p, 'travel', 'Travel to any spot on the board.',
      SPACES.map((s, i) => ({ v: i, label: s.name, space: i })).filter(o => o.v !== p.pos));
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
      ask(g, p, 'bribe', 'Pay 1 Gold and get 1 Doc?', YES_NO('Pay 1 Gold'));
    },
    gifts(g, p) { nextGift(g, p, afterYou(g, p).filter(total).map(q => q.seat), []); },
    goldtax(g, p) {
      const n = g.players.map(q => q.res.gold), hi = Math.max(...n), lo = Math.min(...n);
      if (!hi) return log(g, 'Nobody has any Gold.');
      ask(g, p, 'taxFrom', 'Tied for most Gold. Who gives 1 Gold?', playerOpts(g.players.filter(q => q.res.gold === hi)), { lo });
    },
    bureaucrat(g, p) { p.res.docs++; log(g, p.name + ' gains 1 Doc.', 'good'); },
    debris(g, p) {
      const r = die(6), n = r < 3 ? 0 : r < 5 ? 1 : 2, b = CHARACTERS[p.char].bonus;
      p.res[b] += n;
      log(g, 'Rolled ' + r + ': ' + (n ? p.name + ' gains ' + n + ' ' + RESOURCES[b] + '.' : 'nothing.'), n ? 'good' : '');
    },
    eating(g, p) { ask(g, p, 'eatA', 'Choose the first competitor.', playerOpts(g.players)); },
    scholar(g, p) {
      if (!p.res.docs) return log(g, p.name + ' has no Doc for the scholarship.');
      ask(g, p, 'scholar', 'Pay 1 Doc and gain 2 Faith?', YES_NO('Pay 1 Doc'));
    },
    blackmkt(g, p) {
      const can = p.res.faith ? RES.filter(r => p.res[r] > (r === 'faith' ? 1 : 0)) : [];
      if (!can.length) return log(g, p.name + ' cannot afford the Black Market.');
      ask(g, p, 'blackmkt', 'Trade 1 resource and 1 Faith for 2 Gold?', resOpts(can).concat({ v: 'no', label: 'No thanks' }));
    },
    surplus(g) { g.players.forEach(q => q.res.food++); log(g, 'Everyone gains 1 Food.', 'good'); },
    corrupt(g, p) {
      if (p.res.gold < 2) return handlers.corrupt(g, p, 'no');
      ask(g, p, 'corrupt', 'Pay 2 Gold or skip your next turn?', YES_NO('Pay 2 Gold', 'Skip next turn'));
    },
    blessing(g) { g.players.forEach(q => q.res.faith++); log(g, 'Everyone gains 1 Faith.', 'good'); },
    smuggler(g, p) { ask(g, p, 'stealWho', 'Steal 1 resource from which player?', playerOpts(others(g, p).filter(total))); },
    farming(g, p) {
      const o = [];
      if (p.res.food) o.push({ v: 'food', label: 'Food \u2192 Oxygen' });
      if (p.res.oxygen) o.push({ v: 'oxygen', label: 'Oxygen \u2192 Food' });
      if (!o.length) return log(g, p.name + ' has no Food or Oxygen to swap.');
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
      log(g, a.name + ' gifts ' + one(r) + ' to ' + b.name + '.');
    });
  }

  const handlers = {
    insure(g, p, v) { if (v === 'yes') { p.res.gold--; p.insured = true; log(g, p.name + ' buys insurance.', 'good'); } },
    seed(g, p, v) { if (v !== 'no') { p.res[v]--; p.seed = v; log(g, p.name + ' stores ' + one(v) + ' in the Seed Bank.'); } },
    festive(g, p, v) { if (v !== 'no') { p.res.faith--; p.res[v] += 2; log(g, p.name + ' spends 1 Faith and gets 2 ' + RESOURCES[v] + '.', 'good'); } },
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
    bribe(g, p, v) { if (v === 'yes') { p.res.gold--; p.res.docs++; log(g, p.name + ' pays 1 Gold for 1 Doc.'); } },
    scholar(g, p, v) { if (v === 'yes') { p.res.docs--; p.res.faith += 2; log(g, p.name + ' pays 1 Doc for 2 Faith.', 'good'); } },
    blackmkt(g, p, v) { if (v !== 'no') { p.res[v]--; p.res.faith--; p.res.gold += 2; log(g, p.name + ' trades ' + one(v) + ' and 1 Faith for 2 Gold.'); } },
    corrupt(g, p, v) {
      if (v === 'yes') { p.res.gold -= 2; return log(g, p.name + ' pays the official 2 Gold.', 'bad'); }
      p.skip++; log(g, p.name + ' will skip their next turn.', 'bad');
    },
    farming(g, p, v) {
      if (v === 'no') return;
      const to = v === 'food' ? 'oxygen' : 'food';
      p.res[v]--; p.res[to]++; log(g, p.name + ' swaps ' + one(v) + ' for ' + one(to) + '.');
    },
    donate(g, p, v) { p.res.cloth--; g.players[v].res.cloth++; feel(g, v, p.seat, 0.5); log(g, p.name + ' donates 1 Cloth to ' + g.players[v].name + '.'); },
    stealWho(g, p, v) { ask(g, p, 'steal', 'Which resource do you steal from ' + g.players[v].name + '?', resOpts(owned(g.players[v])), { from: v }); },
    steal(g, p, v, c) { g.players[c.from].res[v]--; p.res[v]++; feel(g, c.from, p.seat, -0.6); log(g, p.name + ' steals ' + one(v) + ' from ' + g.players[c.from].name + '.'); },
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
    eatPay(g, l, v, c) { const w = g.players[c.to]; l.res[v]--; w.res[v]++; log(g, l.name + ' gives ' + one(v) + ' to ' + w.name + '.'); }
  };

  /* ---------- what the current player may do ---------- */
  const price = (g, r) => SEASONS[g.season.idx].prices[r];
  const sellPrice = (g, r) => price(g, r) - RULES.bankFee;
  const tradesLeft = g => Math.max(0, RULES.bankTrades - (g.trades || 0));
  const free = g => g.winner === null && !g.pending;
  function bankList(g) {
    if (!free(g) || g.stage !== 'act' || g.blockedRound === g.round || !tradesLeft(g)) return [];
    return SPACES[cur(g).pos].trade || [];
  }
  // On a two-arrow space: once per turn, any 1 resource for 1 of the two shown. Swapping and selling to the
  // bank in the same turn is not allowed, or buying cheap and swapping into something dear would print money.
  function swapList(g) {
    const s = SPACES[cur(g).pos];
    if (!free(g) || g.stage !== 'act' || g.blockedRound === g.round || g.swapped || g.sold || !s.trade || s.type === 'market') return [];
    return s.trade;
  }
  const canAfford = (p, cost) => Object.keys(cost).every(r => p.res[r] >= cost[r]);
  function atClaimSpot(p) { return !!SPACES[p.pos].claim || p.pos === CHARACTERS[p.char].home; }
  function claimable(g) {
    const p = cur(g);
    if (!free(g) || g.debt || g.stage !== 'act' || !atClaimSpot(p)) return [];
    return [0, 1].filter(i => !p.done[i] && canAfford(p, CHARACTERS[p.char].milestones[i].cost));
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
      if (t.to !== seat) return 'That offer is not for you.';
      const from = g.players[t.from];
      if (a.yes) {
        if (!covers(me, t.get)) return 'You cannot cover that trade.';
        if (!covers(from, t.give)) { g.trade = null; log(g, from.name + ' can no longer cover the trade.'); return null; }
        // Each side remembers how the other treated them, at today's bank prices. Helping someone in debt counts extra.
        const edge = (marketValue(g, t.give) - marketValue(g, t.get)) / 400, wasStuck = g.debt && !canPay(g);
        feel(g, seat, t.from, edge); feel(g, t.from, seat, -edge);
        moveBundle(from, me, t.give); moveBundle(me, from, t.get);
        if (wasStuck && canPay(g)) feel(g, t.from, seat, 0.25);
        g.asked = (g.asked || []).filter(s => s !== seat);
        log(g, from.name + ' and ' + me.name + ' trade: ' + describe(t.give) + ' for ' + describe(t.get) + '.', 'trade');
      } else {
        log(g, me.name + ' declines ' + from.name + '\u2019s offer.');
        g.refused = g.refused || {}; g.refused[t.from + '>' + seat] = g.round; // bots wait before asking again
      }
      g.trade = null;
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
        log(g, me.name + ' lands on ' + SPACES[me.pos].name + '.');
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
          if (me.cash < cost) return 'Not enough cash.';
          me.cash -= cost; me.res[a.res]++;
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
        me.res[a.give]--; me.res[a.get]++; g.swapped = true;
        log(g, me.name + ' swaps ' + one(a.give) + ' for ' + one(a.get) + '.', 'trade');
        return null;
      }
      case 'claim': {
        if (!claimable(g).includes(a.i)) return 'You cannot claim that milestone now.';
        const m = CHARACTERS[me.char].milestones[a.i];
        Object.keys(m.cost).forEach(r => { me.res[r] -= m.cost[r]; });
        me.done[a.i] = true;
        log(g, me.name + ' completes ' + m.name + '!', 'win');
        if (me.done[0] && me.done[1]) { g.winner = seat; g.trade = null; log(g, me.name + ' wins Delta Dynasty!', 'win'); }
        return null;
      }
      case 'offer': {
        const to = g.players[a.to], give = cleanBundle(a.give), get = cleanBundle(a.get);
        if (!to || to === me) return 'Pick another player.';
        if (!give || !get) return 'That offer is not valid.';
        if (give.empty && get.empty) return 'The offer is empty.';
        if (!covers(me, give)) return 'You do not have that much to give.';
        g.offers = (g.offers || 0) + 1; g.asked = (g.asked || []).concat(a.to); // this turn; bots use both to avoid nagging
        g.trade = { id: g.nextId++, from: seat, to: a.to, give, get };
        log(g, me.name + ' offers ' + to.name + ' ' + describe(give) + ' for ' + describe(get) + '.', 'trade');
        return null;
      }
      case 'cancel':
        if (!g.trade) return 'There is no offer to cancel.';
        g.trade = null;
        return null;
      case 'pay':
        if (!g.debt) return 'You owe nothing.';
        if (!canPay(g)) return 'You do not have it yet.';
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
  // What clients may see: everything except the order of the deck.
  const publicView = g => Object.assign({}, g, { deck: g.deck.length, discard: g.discard.length });

  root.DD = { createGame, apply, bankList, swapList, tradesLeft, sellPrice, claimable, atClaimSpot, price, waitingFor, owed, canPay, feels, describe, publicView, setRng, land, cardEffects, log };
  if (typeof module !== 'undefined') module.exports = root.DD;
})(typeof window !== 'undefined' ? window : globalThis);
