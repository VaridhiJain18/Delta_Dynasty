// Run with: node test/engine.test.js
const assert = require('assert');
const D = require('../js/data.js');
const DD = require('../js/engine.js');
const Bot = require('../js/bot.js');
const RES = Object.keys(D.RESOURCES);

let seed = 1;
const rand = () => { // mulberry32, so every run is the same
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const reset = () => DD.setRng(rand);
const dice = (...rolls) => DD.setRng(() => (rolls.length ? (rolls.shift() - 1) / 6 + 0.01 : rand()));
const pick = a => a[Math.floor(rand() * a.length)];
const CH = ['weaver', 'shrimp', 'fish', 'teacher'];
// Rule tests use the unshuffled board, where at() finds a space. Whole games get a shuffled one.
const game = (n = 4, board = DD.PRINTED) => { reset(); return DD.createGame(CH.slice(0, n).map(c => ({ name: c, char: c })), 'weaver', { board }); };
const shuffled = n => game(n, null);
const EVERY = D.SPACES.map((_, i) => i); // all spaces, for testing those of the big board
const seats = (mode, n) => { const all = DD.slotsFor(mode).slice(); if (mode === 'teams') return all.slice(0, n); while (all.length > n) all.splice(Math.floor(rand() * all.length), 1); return all; };
const modeGame = (mode, goal, n, list) => { reset(); return DD.createGame((list || seats(mode, n)).map(c => ({ name: c, char: c })), null, { mode, goal }); };
const set = (p, res) => RES.forEach(r => { p.res[r] = res[r] || 0; });
const at = name => D.SPACES.findIndex(s => s.name === name);
const choose = (g, v) => { const e = DD.apply(g, g.pending.seat, { t: 'choose', id: g.pending.id, v }); assert.strictEqual(e, null, e); };
const tests = [];
const SETUPS = [];
[1, 2].forEach(goal => [['villagers', [2, 5, 6, 7, 8]], ['rivals', [2, 5, 6, 7, 8]], ['teams', [4, 6, 8]]].forEach(([mode, ns]) => ns.forEach(n => SETUPS.push([n, mode, goal]))));
const test = (n, f) => tests.push([n, f]);

/* A game where the weaver has `res` and has just landed on `space`. */
function landed(space, res, tweak) {
  const g = game(), p = g.players[0];
  set(p, res); g.stage = 'act'; p.pos = at(space); if (p.pos >= D.SMALL) g.board = EVERY;
  if (tweak) tweak(g, p);
  DD.land(g, p);
  return [g, p];
}
function carded(id, res, tweak) {
  const g = game(), p = g.players[0];
  g.players.forEach(q => set(q, {}));
  set(p, res); g.stage = 'act'; p.pos = 0;
  if (tweak) tweak(g, p);
  DD.cardEffects[id](g, p);
  return [g, p];
}
const HOME = 30;
// Gives up on a debt, which sends the player home.
const giveUp = ([g, p]) => { assert.ok(g.debt && g.debt.seat === 0, 'no debt'); assert.notStrictEqual(DD.apply(g, 0, { t: 'end' }), null); assert.strictEqual(DD.apply(g, 0, { t: 'home' }), null); assert.ok(!g.debt); return p; };

test('board matches the design', () => {
  assert.ok(D.SMALL === 32 && D.SPACES.length === 52);
  assert.strictEqual(Object.keys(D.CARDS).length, 20);
  assert.deepStrictEqual(CH.map(c => DD.homeOf({ board: DD.PRINTED }, c)), [30, 6, 14, 22]);
  D.SEASONS.forEach(s => assert.deepStrictEqual(Object.keys(s.prices).sort(), [...RES].sort()));
  assert.deepStrictEqual(Object.keys(DD.cardEffects).sort(), Object.keys(D.CARDS).sort());
});

test('every game shuffles the board', () => {
  const seen = new Set(), corner = new Set(); seed = 99;
  for (let i = 0; i < 500; i++) {
    const g = shuffled(4), S = Array.from({ length: 32 }, (_, k) => DD.spaceAt(g, k)); seen.add(String(g.board));
    assert.ok(DD.unfairness(g.board) <= D.RULES.fairBoard, 'fair');
    assert.deepStrictEqual([...g.board].sort((a, b) => a - b), DD.PRINTED, 'every space exactly once');
    assert.deepStrictEqual(CH.map(c => DD.homeOf(g, c)).sort((a, b) => a - b), [6, 14, 22, 30]);
    g.players.forEach(p => assert.ok(p.pos === DD.homeOf(g, p.char) && S[p.pos].char === p.char));
    [0, 8, 16, 24].forEach(k => assert.strictEqual(S[k].type, 'action')); [4, 12, 20, 28].forEach(k => assert.strictEqual(S[k].zone, 'black'));
    [5, 13, 21, 29].forEach(k => assert.strictEqual(new Set([0, 1, 2, 3, 4, 5, 6].map(j => S[(k + j) % 32].zone)).size, 1, 'districts stay whole'));
    corner.add(DD.homeOf(g, 'weaver'));
    const p = g.players[0], home = p.pos; p.pos = (home + 31) % 32; dice(1); DD.apply(g, 0, { t: 'roll' }); assert.ok(p.pos === home && p.cash === 1700 && p.res.cloth === 3);
  }
  assert.ok(seen.size === 500 && corner.size === 4);
  assert.deepStrictEqual(Object.keys(D.LUCK).sort(), [...new Set(D.SPACES.slice(0, D.SMALL).filter(s => s.type !== 'action' && s.type !== 'home').map(s => s.name))].sort());
});

test('spaces that take something: resource, then fallback, then home', () => {
  D.SPACES.filter(s => s.type === 'lose').forEach(s => {
    let [, p] = landed(s.name, { [s.res]: 1 });
    assert.strictEqual(p.res[s.res], 0, s.name);
    if (s.reward) assert.ok(p.res.cloth === 1 && p.res.food === 1);
    if (s.alt && s.alt !== 'skip') {
      [, p] = landed(s.name, { [s.alt]: 1 });
      assert.strictEqual(p.res[s.alt], 0, s.name + ' fallback');
      assert.strictEqual(p.pos, at(s.name));
    }
    if (s.alt === 'skip') assert.strictEqual(landed(s.name, {})[1].skip, 1);
    else { p = giveUp(landed(s.name, {})); assert.strictEqual(p.pos, HOME, s.name + ' shortage'); assert.strictEqual(p.cash, 1500); }
  });
});

test('a player who cannot pay may trade first', () => {
  const deal = (g, give, get, to = 1) => { assert.strictEqual(DD.apply(g, 0, { t: 'offer', to, give, get }), null); assert.strictEqual(DD.apply(g, to, { t: 'answer', id: g.trade.id, yes: true }), null); };
  let [g, p] = landed('Bridge Toll', { cloth: 1 }, h => set(h.players[1], { wood: 1 }));
  assert.ok(p.pos === at('Bridge Toll') && DD.owed(g.debt) === '1 Wood or 1 Food');
  assert.ok(DD.apply(g, 0, { t: 'pay' }), 'has nothing yet'); assert.ok(DD.apply(g, 1, { t: 'home' }), 'not their debt');
  deal(g, { res: { cloth: 1 } }, { res: { wood: 1 } });
  assert.ok(DD.apply(g, 0, { t: 'home' }), 'can pay now, so must'); assert.ok(DD.apply(g, 0, { t: 'end' }));
  assert.strictEqual(DD.apply(g, 0, { t: 'pay' }), null);
  assert.ok(p.pos === at('Bridge Toll') && p.res.wood === 0 && !g.debt); assert.strictEqual(DD.apply(g, 0, { t: 'end' }), null);
  [g, p] = landed('Boat Workshop', {}, h => set(h.players[1], { wood: 1 })); deal(g, { cash: 300 }, { res: { wood: 1 } }); DD.apply(g, 0, { t: 'pay' });
  assert.ok(p.res.cloth === 1 && p.res.food === 1 && p.res.wood === 0, 'still gets the reward');
  [g, p] = landed('Farm Zone Home', { food: 1 }, (_, q) => { q.cash = 50; }); deal(g, { res: { food: 1 } }, { cash: 300 }, 2); DD.apply(g, 0, { t: 'pay' });
  assert.ok(p.cash === 150 && g.players[1].cash === 1700, 'rent');
  [g, p] = landed('Farm Zone Home', { food: 1 }, (_, q) => { q.cash = 50; }); DD.apply(g, 0, { t: 'bank', res: 'food', dir: 'sell' }); assert.ok(DD.canPay(g), 'can sell to the bank here');
  [g, p] = carded('donation', { gold: 1 }, h => set(h.players[1], { cloth: 1 })); deal(g, { res: { gold: 1 } }, { res: { cloth: 1 } }); DD.apply(g, 0, { t: 'pay' }); choose(g, 2);
  assert.strictEqual(g.players[2].res.cloth, 1);
  [g, p] = landed('Smuggling Checkpoint', {}); assert.strictEqual(DD.claimable(g).length, 0);
});

test('insurance cancels exactly one disaster', () => {
  const [g, p] = landed('Insurance Agent', { gold: 1, food: 2 });
  choose(g, 'yes');
  assert.ok(p.insured && p.res.gold === 0);
  p.pos = at('Flooded Farms');
  DD.land(g, p); assert.strictEqual(p.res.food, 2);
  DD.land(g, p); assert.strictEqual(p.res.food, 1);
});

test('gain, skip, temple, festive grounds, seed bank, travel', () => {
  assert.strictEqual(landed('School Visit', {})[1].res.docs, 1);
  assert.strictEqual(landed('Tourist Season', {})[1].res.cloth, 1);
  assert.strictEqual(landed('Government Subsidy', {})[1].res.gold, 1);
  assert.strictEqual(landed('Drunken Farmer', {})[1].skip, 1);
  assert.strictEqual(landed('Temple Fortune', { faith: 1 }, () => dice(3))[1].res.faith, 0);
  assert.strictEqual(landed('Temple Fortune', { faith: 1 }, () => dice(4))[1].res.faith, 2);
  assert.strictEqual(giveUp(landed('Temple Fortune', {}, () => dice(1))).pos, HOME);
  let [g, p] = landed('Festive Grounds', { faith: 1 }); choose(g, 'gold');
  assert.ok(p.res.gold === 2 && p.res.faith === 0);
  [g, p] = landed('Seed Bank', { gold: 1 }); choose(g, 'gold');
  assert.ok(p.res.gold === 0 && p.seed === 'gold');
  DD.land(g, p); assert.strictEqual(p.res.gold, 2);
  [g, p] = landed('Religious Blessing', {}); choose(g, at('School Visit'));
  assert.ok(p.pos === at('School Visit') && p.res.docs === 1);
});

test('travel is clockwise and pays salary for passing or reaching home', () => {
  const go = (from, to) => { const [g, p] = landed(from, {}); choose(g, to); return p; };
  assert.strictEqual(go('Religious Blessing', at('Temple Fortune')).cash, 1500, 'stops before home');
  assert.strictEqual(go('Religious Blessing', at('Office Closed')).cash, 1700, 'passes home');
  const p = go('Religious Blessing', HOME); assert.ok(p.cash === 1700 && p.res.cloth === 1, 'lands on home');
  assert.strictEqual(go('Religious Blessing', at('Market')).cash, 1700, 'nearly a full lap');
  let [g, q] = carded('freeride', {}); choose(g, at('Government Subsidy')); assert.strictEqual(q.cash, 1500);
  [g, q] = carded('freeride', {}, (_, x) => { x.pos = 24; }); choose(g, at('Office Closed')); assert.strictEqual(q.cash, 1700);
});

test('home zones: bonus, rent, rent shortage', () => {
  let [g, p] = landed('Weaver Alley Home', {}); assert.strictEqual(p.res.cloth, 1);
  [g, p] = landed('Farm Zone Home', {}); assert.ok(p.cash === 1300 && g.players[1].cash === 1700);
  [g, p] = landed('Farm Zone Home', {}, (_, q) => { q.cash = 100; });
  giveUp([g, p]); assert.ok(p.cash === 100 && p.pos === HOME && g.players[1].cash === 1500);
});

test('cards', () => {
  let g, p, q;
  [g, p] = carded('hostile', { food: 1 }, h => set(h.players[1], { gold: 1, wood: 1 })); q = g.players[1];
  choose(g, 'wood'); assert.strictEqual(g.pending.seat, 1); choose(g, 'yes');
  assert.ok(p.res.wood === 1 && p.res.food === 0 && q.res.food === 1 && q.res.gold === 1);
  [g, p] = carded('hostile', { food: 1 }, h => set(h.players[1], { gold: 1, wood: 1 })); q = g.players[1];
  choose(g, 'wood'); choose(g, 'no'); assert.ok(q.res.gold === 0 && q.res.wood === 1 && p.res.food === 1);
  [g, p] = carded('gambling', { gold: 1 }); dice(2, 2, 1, 5); choose(g, 2); assert.ok(p.res.gold === 0 && g.players[2].res.gold === 1);
  [g, p] = carded('roadblock', {}, (h, x) => { x.pos = 7; }); assert.ok(/Road Blocked/.test(DD.apply(g, 0, { t: 'bank', res: 'gold', dir: 'buy' })));
  g.round++; assert.strictEqual(DD.apply(g, 0, { t: 'bank', res: 'gold', dir: 'buy' }), null);
  [g, p] = carded('flood', { food: 2 }, h => { h.players[1].res.food = 1; h.players[1].insured = true; });
  assert.ok(p.res.food === 1 && g.players[1].res.food === 1 && !g.players[1].insured && g.players[2].res.food === 0);
  assert.strictEqual(carded('raid', { docs: 1 })[1].res.docs, 0);
  assert.strictEqual(giveUp(carded('raid', {})).pos, HOME);
  [g, p] = carded('bribe', { gold: 1 }); choose(g, 'yes'); assert.ok(p.res.docs === 1 && p.res.gold === 0);
  [g, p] = carded('gifts', { gold: 1, food: 1 }, h => { set(h.players[1], { wood: 1, docs: 1 }); set(h.players[3], { faith: 1 }); });
  choose(g, 'gold'); assert.strictEqual(g.pending.seat, 1); choose(g, 'wood');
  assert.ok(g.players[1].res.gold === 1 && g.players[2].res.wood === 1 && p.res.faith === 1 && !g.pending);
  [g, p] = carded('goldtax', { gold: 3 }, h => { h.players[1].res.gold = 1; }); choose(g, 3); assert.ok(p.res.gold === 2 && g.players[3].res.gold === 1);
  [g, p] = carded('goldtax', { gold: 1 }, h => h.players.forEach(x => { x.res.gold = 1; })); choose(g, 1); choose(g, 0); assert.ok(p.res.gold === 2 && g.players[1].res.gold === 0);
  assert.strictEqual(carded('goldtax', {})[0].pending, null);
  assert.strictEqual(carded('bureaucrat', {})[1].res.docs, 1);
  [[2, 0], [3, 1], [4, 1], [5, 2]].forEach(([r, n]) => assert.strictEqual(carded('debris', {}, () => dice(r))[1].res.cloth, n));
  [g, p] = carded('eating', { food: 2 }, h => set(h.players[1], { gold: 1, wood: 1, docs: 1 })); q = g.players[1];
  choose(g, 0); choose(g, 1); assert.strictEqual(g.pending.seat, 1); choose(g, 'docs'); assert.ok(p.res.gold === 1 && p.res.docs === 1 && q.res.wood === 1);
  [g, p] = carded('scholar', { docs: 1 }); choose(g, 'yes'); assert.ok(p.res.faith === 2 && p.res.docs === 0);
  [g, p] = carded('blackmkt', { faith: 1, wood: 1 }); assert.ok(!g.pending.options.some(o => o.v === 'faith')); choose(g, 'wood'); assert.ok(p.res.gold === 2 && p.res.faith === 0 && p.res.wood === 0);
  assert.ok(carded('surplus', {})[0].players.every(x => x.res.food === 1));
  [g, p] = carded('corrupt', { gold: 2 }); choose(g, 'yes'); assert.ok(p.res.gold === 0 && p.skip === 0);
  assert.strictEqual(carded('corrupt', { gold: 1 })[1].skip, 1);
  assert.ok(carded('blessing', {})[0].players.every(x => x.res.faith === 1));
  [g, p] = carded('smuggler', {}, h => set(h.players[2], { gold: 1, wood: 1 })); choose(g, 'gold'); assert.strictEqual(p.res.gold, 1);
  [g, p] = carded('farming', { oxygen: 1 }); choose(g, 'oxygen'); assert.strictEqual(p.res.food, 1);
  [g, p] = carded('freeride', {}); choose(g, at('Government Subsidy')); assert.strictEqual(p.res.gold, 1);
  [g, p] = carded('donation', { cloth: 1 }); choose(g, 3); assert.strictEqual(g.players[3].res.cloth, 1);
  assert.strictEqual(giveUp(carded('donation', {})).pos, HOME);
});

test('salary once per lap, and bank trading only on the shown resources', () => {
  const g = game(), p = g.players[0];
  p.pos = 29; dice(1); assert.strictEqual(DD.apply(g, 0, { t: 'roll' }), null);
  assert.ok(p.pos === HOME && p.cash === 1700 && p.res.cloth === 3);
  assert.strictEqual(DD.apply(g, 0, { t: 'bank', res: 'cloth', dir: 'sell' }), null);
  assert.ok(DD.apply(g, 0, { t: 'bank', res: 'wood', dir: 'buy' }));
  assert.ok(DD.apply(g, 0, { t: 'roll' }));
  assert.ok(DD.apply(g, 1, { t: 'end' }));
});

test('two-arrow swap: any resource for one shown, once per turn', () => {
  const [g, p] = landed('Weaver Alley', { food: 2, gold: 1 });
  const swap = (give, get) => DD.apply(g, 0, { t: 'swap', give, get });
  assert.ok(swap('food', 'wood'), 'not shown'); assert.ok(swap('docs', 'gold'), 'owns none'); assert.ok(swap('gold', 'gold'));
  assert.strictEqual(swap('food', 'gold'), null);
  assert.ok(p.res.food === 1 && p.res.gold === 2); assert.ok(swap('food', 'gold'), 'only once');
  DD.apply(g, 0, { t: 'end' }); assert.ok(!g.swapped && !g.trades && !g.sold);
  const m = landed('Market', { food: 1 })[0]; assert.ok(DD.apply(m, 0, { t: 'swap', give: 'food', get: 'gold' }), 'not at a Market');
  const b = landed('Weaver Alley', { food: 1 })[0]; b.blockedRound = b.round; assert.ok(DD.apply(b, 0, { t: 'swap', give: 'food', get: 'gold' }), 'road blocked');
});

test('a turn allows a swap or bank sales, not both', () => {
  const bank = (g, dir) => DD.apply(g, 0, { t: 'bank', res: 'gold', dir }), swap = g => DD.apply(g, 0, { t: 'swap', give: 'food', get: 'gold' });
  let [g] = landed('Weaver Alley', { food: 2, gold: 2 });
  assert.strictEqual(swap(g), null); assert.ok(/swapped/.test(bank(g, 'sell'))); assert.strictEqual(bank(g, 'buy'), null);
  [g] = landed('Weaver Alley', { food: 2, gold: 2 });
  assert.strictEqual(bank(g, 'sell'), null); assert.ok(swap(g)); assert.strictEqual(DD.swapList(g).length, 0); assert.strictEqual(bank(g, 'sell'), null);
  DD.apply(g, 0, { t: 'end' }); assert.ok(!g.sold);
});

test('prices are volatile, and only the season favours a character', () => {
  RES.forEach(r => { const x = D.SEASONS.map(s => s.prices[r]); assert.ok(Math.max(...x) >= 2 * Math.min(...x) && Math.min(...x) > D.RULES.bankFee, r); });
  const own = CH.map(c => D.CHARACTERS[c].bonus);
  own.forEach((r, i) => {
    assert.deepStrictEqual(D.SEASONS.map(s => s.prices[r]).sort(), D.SEASONS.map(s => s.prices[own[0]]).sort());
    assert.ok(D.SEASONS.every(s => s.char === CH[i] || s.prices[r] > D.SEASONS.find(x => x.char === CH[i]).prices[r]), r + ' is cheapest in its own season');
  });
  Object.values(D.CHARACTERS).forEach((C, i) => { const away = Math.min(...C.milestones.map(m => RES.reduce((s, r) => s + Math.max(0, (m.cost[r] || 0) - (C.quick[r] || 0)), 0))); assert.ok(i < 4 ? away === 4 : away >= 3 && away <= 5, C.name); });
  Object.keys(D.CHARACTERS).forEach(c => assert.strictEqual(Object.values(D.CHARACTERS[c].start).reduce((a, b) => a + b), 5));
});

const everything = g => { const o = {}; RES.forEach(r => { o[r] = DD.stock(g, r) + g.players.reduce((s, p) => s + p.res[r] + (p.seed === r ? 1 : 0), 0); }); return o; };

test('the bank runs out of cards', () => {
  const empty = (r, left) => g => { g.supply[r] = g.players.reduce((s, p) => s + p.res[r], 0) + (left || 0); };
  let [g, p] = landed('Market', { food: 1 }); p.cash = 9000; empty('food')(g);
  assert.ok(/no Food left/.test(DD.apply(g, 0, { t: 'bank', res: 'food', dir: 'buy' }))); assert.strictEqual(p.cash, 9000);
  assert.strictEqual(DD.apply(g, 0, { t: 'bank', res: 'food', dir: 'sell' }), null, 'can still sell'); assert.strictEqual(DD.stock(g, 'food'), 1);
  assert.strictEqual(DD.apply(g, 0, { t: 'bank', res: 'food', dir: 'buy' }), null, 'and buy that one back');
  assert.strictEqual(landed('School Visit', {}, empty('docs'))[1].res.docs, 0);
  p = landed('Boat Workshop', { wood: 1 }, empty('cloth'))[1]; assert.ok(p.res.wood === 0 && p.res.cloth === 0 && p.res.food === 1);
  [g, p] = landed('Festive Grounds', { faith: 1 }, h => { empty('gold')(h); empty('wood', 1)(h); });
  assert.ok(!g.pending.options.some(o => o.v === 'gold')); choose(g, 'wood'); assert.strictEqual(p.res.wood, 1);
  [g, p] = landed('Weaver Alley', { food: 1 }, empty('gold')); assert.deepStrictEqual(DD.swapList(g), ['cloth']);
  [g, p] = landed('Seed Bank', { gold: 1 }); choose(g, 'gold'); g.supply.gold = everything(g).gold - DD.stock(g, 'gold'); DD.land(g, p); assert.strictEqual(p.res.gold, 1, 'own card back');
  g = carded('surplus', {}, empty('food', 2))[0]; assert.deepStrictEqual(g.players.map(x => x.res.food), [1, 1, 0, 0]);
  [g, p] = carded('bribe', { gold: 1 }, empty('docs')); assert.ok(!g.pending && p.res.gold === 1);
  [g, p] = carded('scholar', { docs: 1 }, empty('faith', 1)); choose(g, 'yes'); assert.strictEqual(p.res.faith, 1);
  CH.forEach(c => D.CHARACTERS[c].milestones.forEach(m => RES.forEach(r => assert.ok([2, 3, 4].every(n => D.RULES.supply[n][r === 'gold' ? 0 : 1] >= (m.cost[r] || 0))))));
});

// Everything a screen gets, checked against what it must not contain.
function assertHidden(g, seat) {
  const v = DD.viewFor(g, [seat]), over = g.winner !== null;
  v.players.forEach((p, i) => {
    if (over || DD.sameSide(g, i, seat)) { assert.ok(p.cash === g.players[i].cash && p.res); assert.deepStrictEqual(p.res, g.players[i].res); }
    else assert.ok(p.cash === null && p.res === null && (!p.seed || p.seed === 'hidden'));
  });
  RES.forEach(r => assert.strictEqual(v.bank[r], DD.stock(g, r)));
  assert.ok(typeof v.deck === 'number' && typeof v.discard === 'number' && !v.goodwill && v.log.every(l => !l.secret));
  if (v.pending) assert.deepStrictEqual(Object.keys(v.pending).sort(), over || v.pending.seat === seat ? ['id', 'kind', 'options', 'prompt', 'seat'] : ['id', 'kind', 'seat']);
}

test('other players see that a card was stolen, not which', () => {
  const [g] = carded('smuggler', {}, h => set(h.players[2], { gold: 1, wood: 1 }));
  assertHidden(g, 1); choose(g, 'gold');
  const last = s => DD.viewFor(g, s).log.pop().text;
  assert.ok(/1 Gold/.test(last([0])) && /1 Gold/.test(last([2])) && /1 card/.test(last([1])) && /1 card/.test(last([])));
});

test('bots do not look at hidden cards or cash', () => {
  let n = 0;
  for (let i = 0; i < 12; i++) {
    seed = i * 331 + 7; const g = shuffled(4);
    while (g.winner === null && g.round < 25) {
      const s = DD.waitingFor(g);
      if (!g.pending && !g.debt && !g.trade) { // swap two rivals' hands and change their cash: the bot must act the same
        const c = JSON.parse(JSON.stringify(g)), [a, b] = c.players.filter(p => p.seat !== s);
        [a.res, b.res] = [b.res, a.res]; [a.seed, b.seed] = [b.seed, a.seed]; a.cash += 370; b.cash = 0;
        const at0 = seed, x = Bot.decide(g, s, rand); seed = at0; assert.deepStrictEqual(Bot.decide(c, s, rand), x); n++;
      }
      assert.strictEqual(DD.apply(g, s, Bot.decide(g, s, rand)), null);
    }
  }
  assert.ok(n > 1000);
});

test('bank: three trades per turn, and it buys for less than it sells', () => {
  const [g, p] = landed('Market', {}); p.cash = 9000; g.supply.food = 30;
  const cost = DD.price(g, 'food'), go = dir => DD.apply(g, 0, { t: 'bank', res: 'food', dir });
  assert.strictEqual(go('buy'), null); assert.strictEqual(go('sell'), null);
  assert.strictEqual(p.cash, 9000 - D.RULES.bankFee); assert.strictEqual(go('buy'), null);
  assert.ok(/3 bank trades/.test(go('buy'))); assert.strictEqual(p.cash, 9000 - D.RULES.bankFee - cost);
});

// Tries every possible order of bank trades and swaps, on every trading space, in every season.
// Ending with more cash and at least the same resources would be money from nowhere.
test('no money loop: no turn ends with more cash and nothing given up', () => {
  let most = 0;
  [0, 1, 3].forEach(have => D.SEASONS.forEach((_, idx) => D.SPACES.forEach((s, pos) => {
    if (!s.trade) return;
    const [g0, p0] = landed('Market', {}); g0.season.idx = idx; g0.board = EVERY; p0.pos = pos; p0.cash = 100000; RES.forEach(r => { p0.res[r] = have; g0.supply[r] = 40; });
    const seen = new Set(), walk = g => {
      const p = g.players[0], key = JSON.stringify([p.cash, p.res, g.trades, g.swapped, g.sold]);
      if (seen.has(key)) return;
      seen.add(key); if (RES.every(r => p.res[r] >= have)) most = Math.max(most, p.cash - 100000);
      const moves = [];
      s.trade.forEach(r => { moves.push({ t: 'bank', res: r, dir: 'buy' }, { t: 'bank', res: r, dir: 'sell' }); RES.forEach(x => { if (p.res[x]) moves.push({ t: 'swap', give: x, get: r }); }); });
      moves.forEach(a => { const c = JSON.parse(JSON.stringify(g)); if (!DD.apply(c, 0, a)) walk(c); });
    };
    g0.log = []; walk(g0);
  })));
  assert.strictEqual(most, 0);
});

test('player trades', () => {
  const g = game(), [a, b] = g.players; b.res.oxygen = 2;
  const offer = (give, get) => DD.apply(g, 0, { t: 'offer', to: 1, give, get });
  assert.ok(offer({ cash: 9999 }, {}));
  assert.ok(offer({ cash: -5 }, { cash: 10 }));
  assert.ok(offer({ res: { gold: 0.5 } }, {}));
  assert.ok(offer({ cash: '5' }, {}));
  assert.ok(offer({}, {}));
  assert.ok(DD.apply(g, 1, { t: 'offer', to: 0, give: { cash: 1 }, get: {} }));
  assert.strictEqual(offer({ cash: 100, res: { gold: 1 } }, { res: { oxygen: 2 } }), null);
  assert.ok(DD.apply(g, 2, { t: 'answer', id: g.trade.id, yes: true }));
  assert.strictEqual(DD.apply(g, 1, { t: 'answer', id: g.trade.id, yes: true }), null);
  assert.ok(a.cash === 1400 && b.cash === 1600 && a.res.oxygen === 2 && b.res.gold === 1 && !g.trade);
});

test('open offers', () => {
  const start = () => { const g = game(4); g.stage = 'act'; g.players[0].pos = 7; assert.ok(DD.bankList(g).length); g.players.forEach(p => { p.res.food = 1; }); g.players[0].res.gold = 1; g.players[2].res.food = 0;
    assert.strictEqual(DD.apply(g, 0, { t: 'offer', to: 'all', give: { cash: 100 }, get: { res: { food: 1 } } }), null); return g; };
  const say = (g, s, yes) => DD.apply(g, s, { t: 'answer', id: g.trade ? g.trade.id : 0, yes });
  let g = start(), id = g.trade.id;
  assert.ok(say(g, 0, true), 'not your own'); assert.ok(say(g, 2, true), 'cannot cover'); assert.ok(DD.asked(g).includes(2));
  assert.ok(DD.apply(g, 0, { t: 'pick', id, to: 1 }), 'nobody said yes yet');
  assert.ok(!DD.bankList(g).length && !DD.swapList(g).length && DD.apply(g, 0, { t: 'bank', res: 'food', dir: 'buy' }), 'the bank waits');
  assert.strictEqual(say(g, 3, true), null, 'any order'); assert.ok(say(g, 3, false), 'only once'); assert.strictEqual(DD.waitingFor(g), 1);
  assert.ok(DD.apply(g, 1, { t: 'pick', id, to: 3 }), 'only the sender picks');
  assert.strictEqual(DD.apply(g, 0, { t: 'pick', id, to: 3 }), null, 'no need to wait for the rest');
  assert.ok(!g.trade && g.players[3].cash === 1600 && g.players[0].cash === 1400 && g.players[0].res.food === 2 && g.players[3].res.food === 0);
  assert.ok(DD.apply(g, 1, { t: 'answer', id, yes: true }), 'too late');
  g = start(); say(g, 1, true); say(g, 2, false); say(g, 3, true); assert.ok(g.trade && DD.waitingFor(g) === 0, 'two takers: the sender picks');
  assert.strictEqual(DD.apply(g, 0, { t: 'cancel' }), null); assert.ok(!g.trade && DD.bankList(g).length);
  g = start(); say(g, 1, false); say(g, 2, false); say(g, 3, true); assert.ok(!g.trade && g.players[3].cash === 1600, 'a single taker gets it');
  g = start(); say(g, 1, false); say(g, 2, false); say(g, 3, false); assert.ok(!g.trade && g.players[0].cash === 1500, 'nobody');
  g = start(); [1, 2, 3].forEach(s => { if (DD.asked(g).includes(s)) assert.strictEqual(DD.apply(g, s, Bot.decide(g, s, rand)), null); });
});

test('stored cards do not count as tradable', () => {
  const g = game(4); g.players.forEach(p => { p.res.wood = 0; }); g.players[1].seed = 'wood'; g.players[2].res.docs = 2;
  const v = DD.viewFor(g, [0]);
  assert.ok(v.inHands.wood === 0 && v.bank.wood === v.supply.wood - 1 && v.inHands.docs >= 2 && v.players[1].seed === 'hidden');
});

test('the big board', () => {
  const four = CH, seen = new Set();
  assert.strictEqual(DD.sizeOf(modeGame('villagers', 2, 4, four)), 32); assert.strictEqual(DD.sizeOf(modeGame('rivals', 2, 8)), 32);
  assert.strictEqual(DD.sizeOf(modeGame('villagers', 2, 2, ['weaver', 'seller'])), 40);
  assert.ok(!DD.stock(modeGame('villagers', 2, 4, four), 'fruit') && DD.stock(modeGame('villagers', 2, 5), 'fruit') > 0, 'Fruit is only on the big board');
  for (let i = 0; i < 40; i++) {
    const g = modeGame('villagers', 2, 5 + i % 4), S = g.board.map((_, k) => DD.spaceAt(g, k)); seen.add(String(g.board));
    assert.ok(S.length === 40 && new Set(g.board).size === 40);
    for (let q = 0; q < 40; q += 5) {
      const d = S.slice(q, q + 5);
      assert.ok(d[0].type === 'action' && d[2].type === 'home' && d.some(x => x.type === 'zone') && new Set(d.map(x => x.zone)).size === 1);
    }
    const p = g.players[0]; p.pos = (DD.homeOf(g, p.char) + 39) % 40; g.turn = 0; dice(1); DD.apply(g, 0, { t: 'roll' }); assert.ok(p.pos === DD.homeOf(g, p.char) && p.cash === 1700);
  }
  assert.strictEqual(seen.size, 40);
});

test('rivals share a home and split its rent', () => {
  const g = modeGame('rivals', 2, 0, ['weaver', 'shrimp', 'weaver2']), [a, b, c] = g.players;
  assert.deepStrictEqual(g.players.map(p => p.slot), ['weaver', 'shrimp', 'weaver2']); assert.strictEqual(a.pos, c.pos);
  g.turn = 1; b.pos = a.pos; DD.land(g, b); assert.ok(b.cash === 1300 && a.cash === 1600 && c.cash === 1600);
  g.turn = 0; const had = a.res.cloth; DD.land(g, a); assert.ok(a.res.cloth === had + 1 && a.cash === 1600, 'no rent in your own home');
  g.turn = 1; b.cash = 50; DD.land(g, b); assert.ok(g.debt); b.cash = 200; assert.strictEqual(DD.apply(g, 1, { t: 'pay' }), null); assert.ok(b.cash === 0 && a.cash === 1700 && c.cash === 1700);
  assert.ok(!DD.sameSide(g, 0, 2)); assertHidden(g, 0);
});

test('partners share milestones, cards and the win', () => {
  const g = modeGame('teams', 2, 4), [a, b] = g.players, m = DD.milestones(a);
  assert.ok(a.char === b.char || a.char === g.players[2].char); const mate = DD.mateOf(g, a), foe = g.players.find(p => p.char !== a.char);
  Object.keys(m[0].cost).forEach(r => assert.strictEqual(m[0].cost[r], 2 * D.CHARACTERS[a.char].milestones[0].cost[r]));
  g.players.forEach((_, s) => assertHidden(g, s)); assert.ok(DD.viewFor(g, [a.seat]).players[mate.seat].res && !DD.viewFor(g, [a.seat]).players[foe.seat].res);
  [0, 1].forEach(i => {
    set(a, {}); set(mate, {}); Object.keys(m[i].cost).forEach(r => { a.res[r] = m[i].cost[r] - 1; mate.res[r] = 2; });
    g.turn = a.seat; g.stage = 'act'; a.pos = g.board.indexOf(at('Action'));
    assert.strictEqual(DD.apply(g, a.seat, { t: 'claim', i }), null); assert.ok(a.done[i] && mate.done[i]);
    Object.keys(m[i].cost).forEach(r => assert.ok(a.res[r] === 0 && mate.res[r] === 1, 'own cards first'));
  });
  assert.ok(g.winner === a.seat && DD.sameSide(g, g.winner, mate.seat));
  const no = (list, mode) => DD.cannotStart(list, mode);
  assert.ok(no(['weaver'], 'rivals') && no(['weaver', 'weaver2'], 'teams') && no(['weaver', 'weaver2', 'fish'], 'teams') && no(['weaver', 'weaver2', 'fish', 'teacher2'], 'teams'));
  assert.ok(!no(['weaver', 'weaver2', 'fish', 'fish2'], 'teams') && !no(['weaver', 'weaver2'], 'rivals'));
});

test('the first milestone can win the game', () => {
  const g = modeGame('villagers', 1, 4), p = g.players[0]; g.turn = 0; g.stage = 'act'; set(p, D.CHARACTERS[p.char].milestones[1].cost); p.pos = g.board.indexOf(at('Action'));
  const a = Bot.decide(g, 0, rand); assert.deepStrictEqual(a, { t: 'claim', i: 1 }); DD.apply(g, 0, a); assert.strictEqual(g.winner, 0);
  const h = modeGame('villagers', 1, 0, ['weaver', 'shrimp']), [w, b] = h.players; h.turn = 0; h.stage = 'act'; set(w, { cloth: 3, gold: 2, docs: 2 }); set(b, { gold: 5 });
  DD.apply(h, 0, { t: 'offer', to: 1, give: { cash: 1400 }, get: { res: { gold: 1 } } }); assert.strictEqual(Bot.decide(h, 1, rand).yes, false, 'would hand over the win');
});

test('milestones and winning', () => {
  const g = game(), p = g.players[0];
  set(p, { cloth: 6, gold: 6, docs: 2, faith: 2 });
  assert.ok(DD.apply(g, 0, { t: 'claim', i: 0 }), 'not before rolling');
  g.stage = 'act'; p.pos = 7; assert.ok(DD.apply(g, 0, { t: 'claim', i: 0 }), 'not at a market');
  p.pos = 6; assert.ok(DD.apply(g, 0, { t: 'claim', i: 0 }), 'not at someone else\u2019s home');
  p.pos = 10; assert.strictEqual(DD.apply(g, 0, { t: 'claim', i: 0 }), null);
  assert.ok(DD.apply(g, 0, { t: 'claim', i: 0 }), 'not twice');
  p.pos = 0; assert.strictEqual(DD.apply(g, 0, { t: 'claim', i: 1 }), null);
  assert.ok(g.winner === 0 && total(p) === 0 && DD.apply(g, 0, { t: 'end' }));
});
const total = p => RES.reduce((s, r) => s + p.res[r], 0);

test('seasons last two rounds and skipped turns still count', () => {
  const g = game(), end = () => { g.stage = 'act'; DD.apply(g, g.turn, { t: 'end' }); };
  g.players[1].skip = 1;
  end(); assert.strictEqual(g.turn, 2);
  end(); end(); assert.ok(g.round === 2 && g.season.number === 1);
  end(); end(); end(); end(); assert.ok(g.round === 3 && g.season.number === 2);
});

test('bots answer trades sensibly', () => {
  const g = game(), b = g.players[1];
  const ask = (give, get) => { DD.apply(g, 0, { t: 'offer', to: 1, give, get }); const a = Bot.decide(g, 1, rand); g.trade = null; return a.yes; };
  assert.strictEqual(ask({ cash: 500 }, { res: { wood: 1 } }), true);
  assert.strictEqual(ask({ cash: 1 }, { res: { oxygen: 1 } }), false);
  assert.strictEqual(ask({ cash: 500 }, { res: { docs: 1 } }), false, 'has none to give');
  b.res.gold = 5; const w = g.players[0]; w.done[0] = true; set(w, { cloth: 3, gold: 2, faith: 2 });
  assert.strictEqual(ask({ cash: 1400 }, { res: { gold: 1 } }), false, 'would hand over the win');
});

test('bots show goodwill, but only so much', () => {
  const g = game(); g.stage = 'act'; g.season.idx = 1; g.players[0].pos = at('Bridge Toll');
  const yes = cash => { DD.apply(g, 0, { t: 'offer', to: 1, give: { cash }, get: { res: { food: 1 } } }); const a = Bot.decide(g, 1, rand); g.trade = null; return a.yes; };
  const least = () => { let c = 0; while (!yes(c)) c += 10; return c; };
  set(g.players[1], { food: 5 });
  const normal = least();
  g.goodwill = { '1>0': 2 }; const friend = least();
  g.goodwill = { '1>0': -2 }; const thief = least();
  g.goodwill = {}; set(g.players[0], {}); g.debt = { seat: 0, res: ['wood', 'food'] }; const stuck = least();
  console.log('   least they take for 1 spare Food: ' + [normal, friend, thief, stuck].map(D.money).join(', ') + ' (normal, friend, thief, in debt)');
  assert.ok(friend < normal && normal < thief && stuck < normal && Math.min(friend, stuck) > 0);
  // Generous trades raise goodwill, stingy ones lower it.
  g.debt = null; g.goodwill = {}; g.players[0].cash = 5000;
  const deal = cash => { DD.apply(g, 0, { t: 'offer', to: 1, give: { cash }, get: { res: { food: 1 } } }); DD.apply(g, 1, { t: 'answer', id: g.trade.id, yes: true }); return DD.feels(g, 1, 0); };
  const up = deal(800); assert.ok(up > 0); assert.ok(deal(0) < up);
});

// A person may make any number of offers, so small favours must not add up.
test('nobody can drain a bot with small requests', () => {
  const beg = (g, what) => { let n = 0; [40, 20, 10, 5, 1].forEach(c => { for (let i = 0; i < 300; i++) { DD.apply(g, 0, { t: 'offer', to: 1, give: {}, get: what || { cash: c } }); const a = Bot.decide(g, 1, rand); DD.apply(g, 1, a); if (!a.yes) break; n++; } }); return n; };
  const fresh = () => { const g = game(); g.stage = 'act'; g.players[0].pos = at('Bridge Toll'); set(g.players[0], {}); return g; };
  let g = fresh(); assert.strictEqual(beg(g), 0); assert.strictEqual(g.players[1].cash, 1500);
  g = fresh(); DD.apply(g, 0, { t: 'offer', to: 1, give: { cash: 300 }, get: {} }); DD.apply(g, 1, { t: 'answer', id: g.trade.id, yes: true });
  beg(g); assert.ok(g.players[1].cash >= 1500, 'took back more than was given: ' + g.players[1].cash);
  g = fresh(); g.debt = { seat: 0, res: ['wood', 'food'] }; assert.strictEqual(beg(g), 0, 'cash does not settle this');
  g = fresh(); g.debt = { seat: 0, cash: 200, to: 2 }; g.players[0].cash = 100; beg(g); assert.ok(g.players[1].cash >= 1300, 'helps with rent once: ' + g.players[1].cash);
});

test('bots only offer deals that profit both sides', () => {
  let n = 0, yes = 0, can = 0;
  for (let i = 0; i < 40; i++) {
    seed = i * 977 + 5; const g = shuffled(4);
    while (g.winner === null && g.round < 30) {
      const s = DD.waitingFor(g), a = Bot.decide(g, s, rand);
      if (a.t === 'offer') {
        n++; assert.ok((g.offers || 0) < 3 || g.debt, 'too many offers');
        // They guess what others hold, so an offer can miss. When the other side has the cards, it should usually want the deal.
        const c = JSON.parse(JSON.stringify(g)); c.goodwill = {}; DD.apply(c, s, a);
        if (DD.covers(c.players[a.to], c.trade.get)) { can++; if (Bot.decide(c, a.to, rand).yes) yes++; }
      }
      assert.strictEqual(DD.apply(g, s, a), null);
    }
  }
  console.log('   ' + n + ' offers, ' + can + ' the other side could cover, ' + yes + ' of those wanted');
  assert.ok(n > 200 && yes > can * 0.7);
});

[2, 3, 4].forEach(n => test('computer players finish their games with ' + n, () => {
  const stats = {}, wins = {}, began = Date.now();
  let slowest = 0, offers = 0, turns = 0;
  for (let i = 0; i < 50; i++) {
    seed = i * 104729 + n;
    const g = shuffled(n), all = everything(g);
    let steps = 0;
    while (g.winner === null && g.round < 1000) {
      assert.ok(++steps < 40000, 'stuck');
      const seat = DD.waitingFor(g), before = JSON.stringify(g), t0 = Date.now(), a = Bot.decide(g, seat, rand);
      slowest = Math.max(slowest, Date.now() - t0);
      assert.strictEqual(JSON.stringify(g), before, 'deciding changed the game');
      if (a.t === 'offer') offers++;
      if (a.t === 'end') turns++;
      const e = DD.apply(g, seat, a);
      assert.strictEqual(e, null, e + ' ' + JSON.stringify(a));
      g.players.forEach(q => assert.ok(q.cash >= 0 && RES.every(r => q.res[r] >= 0), 'negative'));
      if (steps % 10 === 0) assert.deepStrictEqual(everything(g), all, 'cards appeared or vanished');
    }
    const s = stats[n] = stats[n] || { un: 0, rounds: [] };
    if (g.winner === null) s.un++; else { s.rounds.push(g.round); const c = g.players[g.winner].char; wins[c] = (wins[c] || 0) + 1; }
  }
  Object.keys(stats).forEach(n => {
    const s = stats[n]; s.rounds.sort((a, b) => a - b);
    console.log('   ' + n + ' bots: ' + s.un + ' unfinished, median ' + s.rounds[s.rounds.length >> 1] + ', longest ' + s.rounds[s.rounds.length - 1] + ' rounds');
  });
  console.log('   wins ' + JSON.stringify(wins));
  console.log('   slowest decision ' + slowest + ' ms, ' + (offers / turns).toFixed(2) + ' offers per turn, ' + (Date.now() - began) + ' ms in all');
  Object.keys(stats).forEach(n => assert.strictEqual(stats[n].un, 0));
}));

SETUPS.forEach(([n, mode, goal]) => test('bots finish ' + n + ' ' + mode + ' to ' + goal, () => {
  const rounds = []; let slowest = 0;
  for (let i = 0; i < 12; i++) {
    seed = i * 104729 + n * 7 + goal; const g = modeGame(mode, goal, n), all = everything(g); let steps = 0;
    while (g.winner === null) {
      assert.ok(++steps < 40000 && g.round < 400, 'stuck');
      const s = DD.waitingFor(g), t0 = Date.now(), a = Bot.decide(g, s, rand); slowest = Math.max(slowest, Date.now() - t0);
      const e = DD.apply(g, s, a); assert.strictEqual(e, null, e + ' ' + JSON.stringify(a));
      g.players.forEach(q => assert.ok(Number.isInteger(q.cash) && q.cash >= 0 && RES.every(r => q.res[r] >= 0), 'negative'));
      if (steps % 10 === 0) assert.deepStrictEqual(everything(g), all, 'cards appeared or vanished');
    }
    rounds.push(g.round);
  }
  console.log('   rounds ' + rounds.sort((a, b) => a - b).join(' ') + ', slowest decision ' + slowest + ' ms');
}));

test('each character wins about a quarter of four-player bot games', () => {
  const wins = {}, games = 400;
  for (let i = 0; i < games; i++) {
    seed = i * 15485863 + 11; reset();
    const g = DD.createGame(CH.map(c => ({ name: c, char: c })), CH[i % 4]);
    while (g.winner === null) { const s = DD.waitingFor(g); assert.strictEqual(DD.apply(g, s, Bot.decide(g, s, rand)), null); }
    const c = g.players[g.winner].char; wins[c] = (wins[c] || 0) + 1;
  }
  console.log('   wins in ' + games + ' games ' + JSON.stringify(wins));
  CH.forEach(c => assert.ok(wins[c] > games * 0.17 && wins[c] < games * 0.33, c));
});

/* Random players. They must never get stuck, go negative, or break a rule. */
[[2], [3], [4], ...SETUPS].forEach(([n, mode, goal]) => test('random games with ' + n + (mode ? ' ' + mode + ' to ' + goal : ''), () => {
  const stats = {};
  for (let i = 0; i < (mode ? 40 : 400); i++) {
    seed = i * 7919 + n;
    let g = mode ? modeGame(mode, goal, n) : shuffled(n), steps = 0; const all = everything(g);
    while (g.winner === null && g.round < 5000) {
      assert.ok(++steps < 200000, 'stuck');
      const seat = DD.waitingFor(g), p = g.players[seat];
      const intruder = (seat + 1) % n;
      let a;
      if (g.pending) a = { t: 'choose', id: g.pending.id, v: pick(g.pending.options).v };
      else if (g.trade && g.trade.from === seat) a = rand() < 0.2 ? { t: 'cancel' } : { t: 'pick', id: g.trade.id, to: pick(g.trade.yes) };
      else if (g.trade) a = { t: 'answer', id: g.trade.id, yes: rand() < 0.5 };
      else if (g.debt) a = { t: DD.canPay(g) ? 'pay' : 'home' };
      else if (g.stage === 'roll') a = rand() < 0.1
        ? { t: 'offer', to: rand() < 0.5 ? 'all' : intruder, give: { cash: Math.min(p.cash, 100) }, get: { res: { [pick(RES)]: 1 } } } : { t: 'roll' };
      else {
        const c = DD.claimable(g), need = {};
        DD.milestones(p).forEach((m, k) => { if (!p.done[k]) RES.forEach(r => { need[r] = (need[r] || 0) + (m.cost[r] || 0); }); });
        const buy = DD.bankList(g).filter(r => p.res[r] < need[r] && DD.stock(g, r) && p.cash >= DD.price(g, r));
        const sell = DD.bankList(g).filter(r => p.res[r] > need[r]);
        a = c.length ? { t: 'claim', i: c[0] } : buy.length ? { t: 'bank', res: pick(buy), dir: 'buy' }
          : sell.length ? { t: 'bank', res: pick(sell), dir: 'sell' } : { t: 'end' };
      }
      if (steps % 50 === 0 && !DD.asked(g).includes(intruder)) assert.ok(DD.apply(g, intruder, a), 'an off-turn action was accepted');
      const e = DD.apply(g, seat, a);
      if (e && a.t === 'answer') { DD.apply(g, seat, { t: 'answer', id: a.id, yes: false }); } else assert.strictEqual(e, null, e);
      g.players.forEach(q => { assert.ok(q.cash >= 0 && RES.every(r => Number.isInteger(q.res[r]) && q.res[r] >= 0), 'negative'); });
      assert.deepStrictEqual(everything(g), all, 'cards appeared or vanished');
      if (steps % 7 === 0 || g.pending) for (let k = 0; k < n; k++) assertHidden(g, k);
      if (steps % 20 === 0) g = JSON.parse(JSON.stringify(g)); // survives save and load
    }
    const s = stats[n] = stats[n] || { games: 0, unfinished: 0, rounds: [] };
    s.games++;
    if (g.winner === null) s.unfinished++; else s.rounds.push(g.round);
  }
  Object.keys(stats).forEach(n => {
    const s = stats[n]; s.rounds.sort((a, b) => a - b);
    console.log('   ' + n + ' players: ' + s.games + ' games, ' + s.unfinished + ' unfinished, median ' + s.rounds[s.rounds.length >> 1] + ' rounds');
    assert.strictEqual(s.unfinished, 0);
  });
}));

/* The room, with a pretend clock and no network. */
const stored = {}; let clockNow = 0, timers = [];
function roomWorld() {
  globalThis.window = globalThis; globalThis.DDBot = Bot; globalThis.DDNet = { randomId: () => Math.random().toString(36).slice(2), newCode: () => 'X' };
  globalThis.localStorage = { getItem: k => stored[k] || null, setItem: (k, v) => { stored[k] = v; }, removeItem: k => { delete stored[k]; } };
  require('../js/room.js');
  clockNow = 1e6; timers = [];
}
// Runs f with fake timers, passing it a function that lets time go by.
function withClock(f) {
  const real = [Date.now, globalThis.setTimeout, globalThis.clearTimeout];
  Date.now = () => clockNow; globalThis.setTimeout = (fn, ms) => { timers.push({ fn, at: clockNow + ms }); return timers[timers.length - 1]; }; globalThis.clearTimeout = t => { timers = timers.filter(x => x !== t); };
  const pass = ms => { const end = clockNow + ms; for (;;) { const t = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; timers = timers.filter(x => x !== t); clockNow = Math.max(clockNow, t.at); t.fn(); } clockNow = end; };
  try { return f(pass); } finally { [Date.now, globalThis.setTimeout, globalThis.clearTimeout] = real; }
}

test('guests rebuild exactly their own view', () => {
  roomWorld(); let n = 0, most = 0;
  SETUPS.filter(([, , goal]) => goal === 2).forEach(([k, mode, goal]) => {
    seed = k * 77; const g = modeGame(mode, goal, k);
    while (g.winner === null && n < 1e5) {
      if (rand() < 0.05) g.players.forEach((_, s) => {
        const pub = JSON.stringify(DD.viewFor(g, [])), mine = JSON.stringify(DDRoom.secretsOf(DD.viewFor(g, [s])));
        most = Math.max(most, pub.length + mine.length * (k - 1)); n++;
        assert.deepStrictEqual(DDRoom.reveal(JSON.parse(pub), JSON.parse(mine)), DD.viewFor(g, [s]));
      });
      const s = DD.waitingFor(g); DD.apply(g, s, Bot.decide(g, s, rand));
    }
  });
  console.log('   ' + n + ' views, biggest message about ' + Math.round(most / 1024) + ' KB'); assert.ok(n > 500 && most < 90000);
});

test('settings and the turn timer', () => {
  roomWorld(); reset(); seed = 5;
  withClock(pass => {
    let view, error = null;
    const start = (list, options) => { timers = []; const r = DDRoom.createHost({ me: 'me', local: true, options, onView: v => { view = v; }, onError: e => { error = e; }, onStatus() {} }); r.setLocalPlayers(list); return r; };
    let r = start([{ name: 'A', char: 'weaver' }, { char: 'seller', bot: true }], {});
    r.send({ t: 'option', key: 'mode', value: 'rivals' }); assert.deepStrictEqual(view.players.map(p => p.char), ['weaver', 'shrimp'], 'the seller is not in this mode'); assert.strictEqual(view.players[1].name, Bot.NAMES.shrimp);
    r.send({ t: 'option', key: 'timer', value: 7 }); assert.ok(error); error = null;
    r.send({ t: 'option', key: 'mode', value: 'teams' }); r.send({ t: 'start' }); assert.ok(/team/.test(error) && !view.game); error = null;
    r.send({ t: 'option', key: 'mode', value: 'villagers' }); r.send({ t: 'option', key: 'timer', value: 15 }); r.send({ t: 'start' });
    assert.ok(view.game && view.clock.left === 15000 && !view.clock.hold && view.clock.seats[0] === 0);
    r.send({ t: 'option', key: 'timer', value: 0 }); assert.ok(error, 'not during a game'); error = null;
    // One person who never does anything: every turn ends by itself, so the game goes on.
    pass(14000); assert.ok(view.game.turn === 0 && view.game.stage === 'roll'); pass(1500); assert.ok(view.game.round > 1 || view.game.turn === 1);
    pass(400000); assert.ok(view.game.winner !== null || view.game.round > 8, 'round ' + view.game.round);
    // Two people on one device: the clock waits until the cards are shown, and stops while the other answers.
    r = start([{ name: 'A', char: 'weaver' }, { name: 'B', char: 'fish' }], { timer: 20 }); r.send({ t: 'start' });
    pass(60000); assert.ok(view.clock.hold && view.game.stage === 'roll'); r.send({ t: 'reveal' }); pass(12000);
    r.send({ t: 'act', char: 'weaver', a: { t: 'offer', to: 1, give: { cash: 10 }, get: { cash: 5 } } });
    assert.ok(view.clock.hold && view.clock.seats[0] === 1 && view.clock.left === 20000); r.send({ t: 'reveal' }); pass(20100);
    assert.ok(!view.game.trade && view.game.turn === 0 && view.clock.left === 8000, 'declined, and 8 seconds are left'); r.send({ t: 'reveal' }); pass(9000 + 6 * 190);
    assert.ok(view.game.turn === 1 || view.clock.seats[0] === 1, 'turn over');
    // Offers near the end of a turn give back 5 seconds once, not every time.
    r = start([{ name: 'A', char: 'weaver' }, { name: 'B', char: 'fish' }], { timer: 15 }); r.send({ t: 'start' }); r.send({ t: 'reveal' }); pass(13000);
    [5000, 3000].forEach(left => {
      r.send({ t: 'act', char: 'weaver', a: { t: 'offer', to: 1, give: { cash: 10 }, get: { cash: 5 } } }); r.send({ t: 'reveal' });
      r.send({ t: 'act', char: 'fish', a: { t: 'answer', id: view.game.trade.id, yes: false } }); assert.strictEqual(view.clock.left, left); r.send({ t: 'reveal' }); pass(2000);
    });
    r = start([{ name: 'A', char: 'weaver' }, { name: 'B', char: 'fish' }], {}); r.send({ t: 'start' }); pass(1e7); assert.ok(!view.clock && view.game.stage === 'roll', 'unlimited');
  });
});

// An optional argument runs only the tests whose name contains it.
let failed = 0;
tests.filter(([n]) => n.includes(process.argv[2] || '')).forEach(([n, f]) => { try { f(); console.log('ok   ' + n); } catch (e) { failed++; console.log('FAIL ' + n + '\n' + e.stack); } });
console.log(failed ? failed + ' failed' : 'all passed');
process.exitCode = failed ? 1 : 0;
