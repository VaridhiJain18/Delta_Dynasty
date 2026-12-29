/* Computer players. decide() looks at a game and returns one action for a seat, in the same form a
   person's click would send. Bots follow every rule and never look at the order of the deck, or at anyone's
   cash or cards: they guess those from what is missing from the bank, as a person can. */
(function (root) {
  const D = root.DDData || require('./data.js');
  const DD = root.DD || require('./engine.js');
  const { RESOURCES, SEASONS, CHARACTERS, SPACES } = D;
  const RES = Object.keys(RESOURCES);
  const NAMES = { weaver: 'Mai (bot)', shrimp: 'Tuan (bot)', fish: 'Hai (bot)', teacher: 'Amina (bot)', rice: 'Lan (bot)', trader: 'Vuthy (bot)', goldsmith: 'Kim (bot)', seller: 'Be (bot)',
    weaver2: 'Sophea (bot)', shrimp2: 'Phuc (bot)', fish2: 'Dao (bot)', teacher2: 'Yusof (bot)' };

  // How bots value things. Everything scales with the average bank price.
  const NEEDED = 1.4, SPARE = 0.8;  // times the average price: a resource they still need, or don't
  const BARGAIN = 0.85;             // times the average price: cheap enough to buy and resell later
  const FAIR = 1.1;                 // worth paying for something needed
  // What the bank must pay, times the average price, before they sell: a spare, a spare when short of cash, something needed.
  const GOOD = 0.9, THRIFTY = 0.7, PEAK = 1.5;
  // Trading with players. They price things between the average and today's bank price.
  const OFFER_CHANCE = 0.8, MAX_OFFERS = 3; // per turn, when some deal helps both sides
  const TODAY = 0.35;               // weight of today's price
  const CASH_GUESS = 700;           // what they assume other players have
  const HOME_COST = 1.2;            // times the typical price: being sent home from just short of a full lap

  const average = {};
  RES.forEach(r => { average[r] = SEASONS.reduce((s, x) => s + x.prices[r], 0) / SEASONS.length; });
  const COMMON = RES.filter(r => r !== 'fruit'), typical = COMMON.reduce((s, r) => s + average[r], 0) / COMMON.length;
  const MILESTONE = 3.5 * typical, SKIPPED_TURN = 1.7 * typical, INSURED = 1.2 * typical;
  // In teams, mateHas is the partner's hand, which counts towards the same milestones.
  const has = (p, r) => p.res[r] + (p.mateHas ? p.mateHas[r] : 0);
  const left = p => (p.goal || 2) - p.done.filter(Boolean).length; // milestones still needed to win
  const open = p => DD.milestones(p).filter((m, i) => !p.done[i]);
  const gap = (p, m) => RES.reduce((s, r) => s + Math.max(0, (m.cost[r] || 0) - has(p, r)) * average[r], 0);
  // The milestones to work on: when only one more is needed, just the closest.
  const undone = p => { const o = open(p); return left(p) < 1 ? [] : o.length > left(p) ? [gap(p, o[1]) < gap(p, o[0]) ? o[1] : o[0]] : o; };
  const need = (p, r) => Math.max(0, undone(p).reduce((s, m) => s + (m.cost[r] || 0), 0) - (p.mateHas ? p.mateHas[r] : 0));

  function worth(p, value) {
    value = value || average;
    let v = p.cash - p.skip * SKIPPED_TURN + (p.insured ? INSURED : 0) + (p.seed ? average[p.seed] * 0.9 : 0);
    RES.forEach(r => {
      const n = Math.min(p.res[r], need(p, r));
      v += value[r] * (n * NEEDED + (p.res[r] - n) * SPARE);
    });
    DD.milestones(p).forEach((m, i) => {
      if (p.done[i]) v += MILESTONE + RES.reduce((s, r) => s + (m.cost[r] || 0) * average[r] * NEEDED, 0);
    });
    return v;
  }
  const homeCost = (g, p) => HOME_COST * typical * ((p.pos - DD.homeOf(g, p.char) + DD.sizeOf(g)) % DD.sizeOf(g)) / DD.sizeOf(g);
  // My position, minus a little for how well the others are doing. A partner's position counts for me too.
  function score(g, seat) {
    if (g.winner !== null) return DD.sameSide(g, g.winner, seat) ? 1e6 : -1e6;
    const rest = g.players.filter(p => !DD.sameSide(g, p.seat, seat)), mate = DD.mateOf(g, g.players[seat]);
    return worth(g.players[seat]) - (g.debt && g.debt.seat === seat ? homeCost(g, g.players[seat]) : 0) - 0.3 * rest.reduce((s, p) => s + worth(p), 0) / rest.length + (mate ? 0.6 * worth(mate) : 0);
  }

  /* The game as this bot can know it. Everyone knows how many of each card are in hands. Those not in its own
     belong to the other players, and it guesses each is with whoever needs it most, starting with anyone one milestone from winning. */
  function imagine(g, seat) {
    const c = JSON.parse(JSON.stringify(g)), d = c.pending, x = (d && d.ctx) || {}, t = c.trade, debt = c.debt;
    const rest = c.players.filter(p => p.seat !== seat), looking = d && (d.kind === 'steal' ? x.from : d.kind === 'hostileTake' ? x.to : -1);
    const pool = {}, sure = {}, mate = DD.mateOf(c, c.players[seat]);
    RES.forEach(r => { pool[r] = 0; });
    rest.forEach(p => {
      // Stored cards cannot be traded or used, so they are out of the game here: in nobody's hand and not in the bank.
      if (p.seed) { if (c.supply) c.supply[p.seed]--; p.seed = null; }
      const real = p.res, known = sure[p.seat] = {};
      RES.forEach(r => { pool[r] += real[r]; });
      if (p.seat === looking || p === mate) RES.forEach(r => { known[r] = real[r]; }); // their hand is on the table for this choice
      if (debt && debt.seat === p.seat && debt.res) debt.res.forEach(r => { known[r] = real[r]; }); // they showed they lack it
      if (p !== mate && !(debt && debt.seat === p.seat && debt.cash)) p.cash = CASH_GUESS; // rent they can't pay shows their cash
      p.res = {}; RES.forEach(r => { p.res[r] = known[r] || 0; });
    });
    const has = (s, r, n) => { const p = c.players[s]; if (s !== seat && !(r in sure[s])) p.res[r] = Math.max(p.res[r], n); };
    if (t && t.from !== seat) { const p = c.players[t.from]; p.cash = Math.max(p.cash, t.give.cash); Object.keys(t.give.res).forEach(r => has(t.from, r, t.give.res[r])); }
    if (d) {
      if (d.kind === 'taxFrom') d.options.forEach(o => has(o.v, 'gold', 1));
      if (d.kind === 'taxTo') has(x.from, 'gold', 1);
      if (d.kind === 'hostileReply') has(x.by, x.give, 1);
      if (d.kind === 'hostileGive') has(x.to, x.take, 1);
      if (d.kind === 'gift') { x.queue = []; x.gifts = []; } // the others' gifts are secret
    }
    RES.forEach(r => {
      const open = rest.filter(p => !(r in sure[p.seat])), held = p => RES.reduce((s, k) => s + p.res[k], 0);
      const lacks = p => { const n = need(p, r) - p.res[r]; return n > 0 && left(p) === 1 ? n + 9 : n; };
      for (let n = pool[r] - rest.reduce((s, p) => s + p.res[r], 0); n > 0 && open.length; n--) {
        open.sort((a, b) => lacks(b) - lacks(a) || held(a) - held(b) || a.seat - b.seat);
        open[0].res[r]++;
      }
    });
    if (mate) c.players.forEach(p => { p.mateHas = Object.assign({}, DD.mateOf(c, p).res); });
    return c;
  }

  /* ---------- questions: try each option on a copy of the game ---------- */
  // The copy's deck holds one harmless card, so bots cannot peek at the real one.
  const copy = g => JSON.parse(JSON.stringify(Object.assign({}, g, { log: [], deck: ['roadblock'], discard: [] })));

  function bestOption(g, depth, rand) {
    const d = g.pending, samples = d.kind === 'gamble' || d.kind === 'travel' ? 6 : 1; // these can involve dice
    let best = null, top = -Infinity;
    d.options.forEach(o => {
      let s = rand() * 0.01; // breaks ties
      for (let i = 0; i < samples; i++) {
        const c = copy(g);
        DD.apply(c, d.seat, { t: 'choose', id: d.id, v: o.v });
        playOut(c, d.seat, depth - 1, rand);
        s += score(c, d.seat) / samples;
      }
      if (s > top) { top = s; best = o.v; }
    });
    return best;
  }
  // Follow-up questions, then the bank and milestones if it is still this player's turn.
  function playOut(g, seat, depth, rand) {
    while (g.pending && depth > 0) {
      DD.apply(g, g.pending.seat, { t: 'choose', id: g.pending.id, v: bestOption(g, depth, rand) });
      depth--;
    }
    for (let a; g.turn === seat && (a = business(g, g.players[seat]));) if (DD.apply(g, seat, a)) return;
  }

  /* ---------- milestones and the bank ---------- */
  // The one-for-one swap that helps most, if any does.
  function bestSwap(g, p) {
    let best = null, top = worth(p) + 1;
    DD.swapList(g).forEach(get => RES.forEach(give => {
      if (give === get || !p.res[give]) return;
      const q = Object.assign({}, p, { res: Object.assign({}, p.res) });
      q.res[give]--; q.res[get]++;
      const w = worth(q);
      if (w > top) { top = w; best = { give, get, gain: w - worth(p) }; }
    }));
    return best;
  }

  // In debt: pay if possible, or sell a spare to the bank to cover the rent when that beats going home.
  function settle(g, p) {
    if (DD.canPay(g)) return { t: 'pay' };
    if (!g.debt.cash || g.swapped) return null;
    const loss = r => average[r] * SPARE - DD.sellPrice(g, r) + g.debt.cash;
    const r = DD.bankList(g).filter(x => p.res[x] > need(p, x) && p.cash + DD.sellPrice(g, x) >= g.debt.cash && loss(x) < homeCost(g, p)).sort((a, b) => loss(a) - loss(b))[0];
    return r ? { t: 'bank', res: r, dir: 'sell' } : null;
  }

  function business(g, p) {
    if (g.debt) return settle(g, p);
    const claims = DD.claimable(g);
    if (claims.length) return { t: 'claim', i: claims[0] };
    const bank = DD.bankList(g);
    const goals = undone(p).sort((a, b) => gap(p, a) - gap(p, b));
    const nearly = goals.length && gap(p, goals[0]) <= 2 * typical;
    // What the bank pays, after its fee: spares go when that is good, or fair if short of cash. Needed ones only at a peak.
    const short = p.cash < RES.reduce((s, r) => s + Math.max(0, need(p, r) - p.res[r]) * average[r], 0);
    const pays = r => DD.sellPrice(g, r) / average[r];
    const sell = g.swapped ? null : bank.filter(r => p.res[r] > 0 && (p.res[r] > need(p, r) ? pays(r) > (short ? THRIFTY : GOOD) : pays(r) >= PEAK && !nearly))
      .sort((a, b) => pays(b) - pays(a))[0];
    // A turn allows a swap or sales, not both, so take whichever gains more.
    const swap = bestSwap(g, p);
    if (swap) {
      const gain = sell ? DD.sellPrice(g, sell) - average[sell] * (p.res[sell] > need(p, sell) ? SPARE : NEEDED) : 0;
      if (swap.gain >= gain * Math.min(p.res[sell] || 0, DD.tradesLeft(g))) return { t: 'swap', give: swap.give, get: swap.get };
      return { t: 'bank', res: sell, dir: 'sell' };
    }
    if (!bank.length) return null;
    // Fill the milestone closest to done first, then anything else still needed.
    const wanted = r => p.res[r] < need(p, r) && DD.stock(g, r) > 0;
    const first = goals.length ? bank.filter(r => has(p, r) < (goals[0].cost[r] || 0) && DD.stock(g, r)) : [];
    const rate = r => DD.price(g, r) / average[r];
    // Wait out expensive seasons, unless this purchase leaves the milestone nearly paid for.
    const buy = first.concat(bank.filter(wanted)).find(r => p.cash >= DD.price(g, r) && (rate(r) <= FAIR || (nearly && first.includes(r))));
    if (buy) return { t: 'bank', res: buy, dir: 'buy' };
    if (sell) return { t: 'bank', res: sell, dir: 'sell' };
    // Put what is left into bargains for a later season. They never sell this low, so this always ends.
    const bargain = bank.filter(r => rate(r) <= BARGAIN && DD.stock(g, r) && p.cash >= DD.price(g, r)).sort((a, b) => rate(a) - rate(b))[0];
    return bargain ? { t: 'bank', res: bargain, dir: 'buy' } : null;
  }

  /* ---------- trading with players ---------- */
  const after = (p, plus, minus) => {
    const q = Object.assign({}, p, { res: Object.assign({}, p.res) });
    q.cash += plus.cash - minus.cash;
    RES.forEach(r => { q.res[r] += (plus.res[r] || 0) - (minus.res[r] || 0); });
    return q;
  };
  const today = g => { const v = {}; RES.forEach(r => { v[r] = average[r] * (1 - TODAY) + DD.price(g, r) * TODAY; }); return v; };
  // What a position is worth in a trade, counting a debt this player still has to pay.
  function position(g, p, value) {
    const d = g.debt;
    if (!d || d.seat !== p.seat) return worth(p, value);
    if (d.cash) return worth(p, value) - (p.cash >= d.cash ? d.cash : homeCost(g, p));
    const r = d.res.find(x => p.res[x] > 0);
    if (!r) return worth(p, value) - homeCost(g, p);
    return worth(after(p, { cash: 0, res: (r === d.res[0] && d.reward) || {} }, { cash: 0, res: { [r]: 1 } }), value);
  }
  const ready = p => (left(p) === 1 ? open(p).some(m => !gap(p, m)) : RES.every(r => p.res[r] >= need(p, r)));
  const winsWith = (before, p) => ready(p) && !ready(before);
  // Would this player, as far as the bot can tell, have all they need, with something they need coming from this deal?
  const helpsWin = (p, then, got) => ready(then) && Object.keys(got).some(r => need(p, r) > 0);

  // Bots take any deal that profits them. They take a small loss for someone they like, which uses up that
  // goodwill, or to give someone in debt exactly what they need to pay.
  function wantsTrade(g, seat) {
    const t = g.trade, me = g.players[seat], from = g.players[t.from], value = today(g);
    const mine = after(me, t.give, t.get), theirs = after(from, t.get, t.give);
    if (mine.cash < 0 || RES.some(r => mine.res[r] < 0)) return false;
    if (DD.sameSide(g, seat, t.from)) return true; // partners help each other
    if (helpsWin(from, theirs, t.get.res)) return false; // would hand them the win
    const mood = DD.feels(g, seat, t.from), d = g.debt;
    const rescue = d && d.seat === t.from && !DD.canPay(g) && mood > -1 && (d.cash ? theirs.cash >= d.cash && theirs.cash - d.cash < 50 : d.res.some(r => theirs.res[r] > 0));
    const favour = typical * (0.08 * mood + (rescue ? 0.3 : 0));
    return position(g, mine, value) - position(g, me, value) > -favour;
  }

  // The best one-for-one, buying or selling deal that profits both sides. The price starts at today's bank
  // prices and moves only as far as needed; players they like get a bigger share.
  function makeOffer(g, p, rand) {
    const stuck = g.debt && !DD.canPay(g), value = today(g), asked = g.asked || [];
    if (!stuck && ((g.offers || 0) >= MAX_OFFERS || rand() > OFFER_CHANCE)) return null;
    const none = { cash: 0, res: {} }, before = position(g, p, value);
    let best = null, top = 0;
    g.players.forEach(q => {
      const no = (g.refused || {})[p.seat + '>' + q.seat];
      if (DD.sameSide(g, q.seat, p.seat) || asked.includes(q.seat) || (!stuck && no && g.round - no < 2)) return;
      const mood = DD.feels(g, p.seat, q.seat), theirBefore = position(g, q, value);
      RES.concat(null).forEach(get => RES.concat(null).forEach(give => {
        if (get === give || (get && !q.res[get]) || (give && !p.res[give])) return;
        const a = { cash: 0, res: give ? { [give]: 1 } : {} }, b = get ? { cash: 0, res: { [get]: 1 } } : none;
        const mine = after(p, b, a), theirs = after(q, a, b);
        if (helpsWin(q, theirs, a.res) || winsWith(p, mine)) return; // nobody should agree to those
        const gain = position(g, mine, value) - before, their = position(g, theirs, value) - theirBefore, both = gain + their;
        if (both < 0.1 * typical) return;
        const fair = (get ? DD.price(g, get) : 0) - (give ? DD.price(g, give) : 0);
        const low = -their + both * Math.max(0.1, 0.2 + 0.1 * mood), high = gain - both * 0.2;
        let cash = Math.round(Math.max(low, Math.min(high, fair)) / 10) * 10; // positive: I pay it
        cash = Math.max(-q.cash, Math.min(p.cash, cash));
        if (gain - cash <= 0 || their + cash <= 0) return;
        const s = gain - cash + 0.1 * mood * (their + cash) + rand();
        if (s > top) { top = s; best = { t: 'offer', to: q.seat, give: { cash: Math.max(0, cash), res: a.res }, get: { cash: Math.max(0, -cash), res: b.res } }; }
      }));
    });
    return best;
  }
  // Only call this when the game is waiting for `seat`.
  function decide(g, seat, rand) {
    rand = rand || Math.random;
    g = imagine(g, seat);
    if (g.pending) return { t: 'choose', id: g.pending.id, v: bestOption(g, g.pending.kind === 'travel' ? 2 : 4, rand) };
    if (g.trade) return { t: 'answer', id: g.trade.id, yes: wantsTrade(g, seat) };
    if (g.stage === 'roll') return { t: 'roll' };
    const p = g.players[seat];
    return business(g, p) || makeOffer(g, p, rand) || { t: g.debt ? 'home' : 'end' };
  }
  // A move that is always legal, in case decide() ever fails.
  function fallback(g) {
    if (g.trade && !DD.asked(g).length) return { t: 'cancel' }; // several said yes to an open offer and nobody picked
    if (g.pending) return { t: 'choose', id: g.pending.id, v: g.pending.options[0].v };
    if (g.trade) return { t: 'answer', id: g.trade.id, yes: false };
    if (g.debt) return { t: DD.canPay(g) ? 'pay' : 'home' };
    return { t: g.stage === 'roll' ? 'roll' : 'end' };
  }

  root.DDBot = { decide, fallback, NAMES };
  if (typeof module !== 'undefined') module.exports = root.DDBot;
})(typeof window !== 'undefined' ? window : globalThis);
