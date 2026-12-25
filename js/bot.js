/* Computer players. decide() looks at a game and returns one action for a seat, in the same form a
   person's click would send. Bots follow every rule and never look at the order of the deck. */
(function (root) {
  const D = root.DDData || require('./data.js');
  const DD = root.DD || require('./engine.js');
  const { RESOURCES, SEASONS, CHARACTERS } = D;
  const RES = Object.keys(RESOURCES);
  const NAMES = { weaver: 'Mai (bot)', shrimp: 'Tuan (bot)', fish: 'Hai (bot)', teacher: 'Amina (bot)' };

  // How bots value things. Everything scales with the average bank price.
  const NEEDED = 1.4, SPARE = 0.8;  // times the average price: a resource they still need, or don't
  const BARGAIN = 0.85;             // times the average price: cheap enough to buy and resell later
  const FAIR = 1.1;                 // worth paying for something needed
  // What the bank must pay, times the average price, before they sell: a spare, a spare when short of cash, something needed.
  const GOOD = 0.9, THRIFTY = 0.7, PEAK = 1.5;
  const OFFER_CHANCE = 0.35;        // per turn, when another player has something they need

  const average = {};
  RES.forEach(r => { average[r] = SEASONS.reduce((s, x) => s + x.prices[r], 0) / SEASONS.length; });
  const typical = RES.reduce((s, r) => s + average[r], 0) / RES.length;
  const MILESTONE = 3.5 * typical, SKIPPED_TURN = 1.7 * typical, INSURED = 1.2 * typical;
  const undone = p => CHARACTERS[p.char].milestones.filter((m, i) => !p.done[i]);
  const need = (p, r) => undone(p).reduce((s, m) => s + (m.cost[r] || 0), 0);

  function worth(p) {
    let v = p.cash - p.skip * SKIPPED_TURN + (p.insured ? INSURED : 0) + (p.seed ? average[p.seed] * 0.9 : 0);
    RES.forEach(r => {
      const n = Math.min(p.res[r], need(p, r));
      v += average[r] * (n * NEEDED + (p.res[r] - n) * SPARE);
    });
    CHARACTERS[p.char].milestones.forEach((m, i) => {
      if (p.done[i]) v += MILESTONE + RES.reduce((s, r) => s + (m.cost[r] || 0) * average[r] * NEEDED, 0);
    });
    return v;
  }
  // My position, minus a little for how well the others are doing.
  function score(g, seat) {
    if (g.winner !== null) return g.winner === seat ? 1e6 : -1e6;
    const rest = g.players.filter(p => p.seat !== seat);
    return worth(g.players[seat]) - 0.3 * rest.reduce((s, p) => s + worth(p), 0) / rest.length;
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

  function business(g, p) {
    const claims = DD.claimable(g);
    if (claims.length) return { t: 'claim', i: claims[0] };
    const bank = DD.bankList(g);
    const gap = m => RES.reduce((s, r) => s + Math.max(0, (m.cost[r] || 0) - p.res[r]) * average[r], 0);
    const goals = undone(p).sort((a, b) => gap(a) - gap(b));
    const nearly = goals.length && gap(goals[0]) <= 2 * typical;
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
    const wanted = r => p.res[r] < need(p, r);
    const first = goals.length ? bank.filter(r => p.res[r] < (goals[0].cost[r] || 0)) : [];
    const rate = r => DD.price(g, r) / average[r];
    // Wait out expensive seasons, unless this purchase leaves the milestone nearly paid for.
    const buy = first.concat(bank.filter(wanted)).find(r => p.cash >= DD.price(g, r) && (rate(r) <= FAIR || (nearly && first.includes(r))));
    if (buy) return { t: 'bank', res: buy, dir: 'buy' };
    if (sell) return { t: 'bank', res: sell, dir: 'sell' };
    // Put what is left into bargains for a later season. They never sell this low, so this always ends.
    const bargain = bank.filter(r => rate(r) <= BARGAIN && p.cash >= DD.price(g, r)).sort((a, b) => rate(a) - rate(b))[0];
    return bargain ? { t: 'bank', res: bargain, dir: 'buy' } : null;
  }

  /* ---------- trading with players ---------- */
  function wantsTrade(g, seat) {
    const t = g.trade, me = g.players[seat], from = g.players[t.from];
    const after = (p, plus, minus) => {
      const q = JSON.parse(JSON.stringify(p));
      q.cash += plus.cash - minus.cash;
      RES.forEach(r => { q.res[r] += (plus.res[r] || 0) - (minus.res[r] || 0); });
      return q;
    };
    const mine = after(me, t.give, t.get), theirs = after(from, t.get, t.give);
    if (mine.cash < 0 || RES.some(r => mine.res[r] < 0)) return false;
    const ready = p => RES.every(r => p.res[r] >= need(p, r));
    if (ready(theirs) && !ready(from)) return false; // would hand them the win
    return worth(mine) > worth(me);
  }
  function makeOffer(g, p, rand) {
    if (g.offers || rand() > OFFER_CHANCE) return null;
    const deals = [];
    RES.filter(r => p.res[r] < need(p, r)).forEach(r => {
      const cash = Math.round(average[r] * 1.15 / 50) * 50;
      if (p.cash >= cash) g.players.forEach(q => { if (q !== p && q.res[r] > need(q, r)) deals.push({ t: 'offer', to: q.seat, give: { cash }, get: { res: { [r]: 1 } } }); });
    });
    return deals.length ? deals[Math.floor(rand() * deals.length)] : null;
  }

  // Only call this when the game is waiting for `seat`.
  function decide(g, seat, rand) {
    rand = rand || Math.random;
    if (g.pending) return { t: 'choose', id: g.pending.id, v: bestOption(g, g.pending.kind === 'travel' ? 2 : 4, rand) };
    if (g.trade) return { t: 'answer', id: g.trade.id, yes: wantsTrade(g, seat) };
    if (g.stage === 'roll') return { t: 'roll' };
    const p = g.players[seat];
    return business(g, p) || makeOffer(g, p, rand) || { t: 'end' };
  }
  // A move that is always legal, in case decide() ever fails.
  function fallback(g) {
    if (g.pending) return { t: 'choose', id: g.pending.id, v: g.pending.options[0].v };
    if (g.trade) return { t: 'answer', id: g.trade.id, yes: false };
    return { t: g.stage === 'roll' ? 'roll' : 'end' };
  }

  root.DDBot = { decide, fallback, NAMES };
  if (typeof module !== 'undefined') module.exports = root.DDBot;
})(typeof window !== 'undefined' ? window : globalThis);
