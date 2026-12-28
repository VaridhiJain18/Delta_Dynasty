/* Delta Dynasty: all the numbers, spaces, cards and characters.
   To rebalance the game, this is the file to edit. */
(function (root) {
  // All money is in thousands of VND: 1500 means 1,500k.
  const money = n => n.toLocaleString('en-US') + 'k VND';

  const RULES = {
    startCash: 1500,
    salary: 200,          // passing or landing on your own Home Zone
    rent: 200,            // paid when landing on another player's Home Zone
    roundsPerSeason: 2,
    seedBankMultiplier: 2,
    fairBoard: 0.15,      // how fair a shuffled board must be: lower is fairer but takes longer to find
    bankTrades: 3,        // units you may buy or sell per turn
    bankFee: 100,         // the bank buys from you at this much below the listed price
    // Cards in the whole game, by number of players: [Gold, each other resource]. Every milestone needs 3 Gold.
    supply: { 2: [8, 5], 3: [10, 6], 4: [13, 8] }
  };

  const RESOURCES = {
    gold: 'Gold', food: 'Food', oxygen: 'Oxygen', faith: 'Faith',
    docs: 'Docs', cloth: 'Cloth', wood: 'Wood'
  };

  /* Bank prices in thousands of VND. They swing hard on purpose: that is the reason to trade.
     Cloth, oxygen, faith and wood each take the same four prices (200, 300, 400, 800) in a different order
     and are cheapest in their own character's season, so only the season favours anyone.
     Keep that if you change them. The bank buys at bankFee less. */
  const SEASONS = [
    { id: 'festive', name: 'Festive Season', char: 'weaver',
      prices: { gold: 800, docs: 600, food: 200, cloth: 200, oxygen: 800, wood: 300, faith: 400 } },
    { id: 'harvest', name: 'Harvest Season', char: 'shrimp',
      prices: { gold: 400, docs: 300, food: 400, cloth: 300, oxygen: 200, wood: 400, faith: 800 } },
    { id: 'pilgrim', name: 'Pilgrim Season', char: 'teacher',
      prices: { gold: 500, docs: 500, food: 300, cloth: 400, oxygen: 300, wood: 800, faith: 200 } },
    { id: 'fishing', name: 'Fishing Season', char: 'fish',
      prices: { gold: 300, docs: 200, food: 600, cloth: 800, oxygen: 400, wood: 200, faith: 300 } }
  ];

  // Listed in turn order.
  const CHARACTERS = {
    weaver: {
      name: 'Brocade Weaver', zone: 'city', bonus: 'cloth',
      story: 'You are a Cambodian War refugee now living in Chau Doc. You have built life from craft. You weave and sell clothes, scarves and fabrics to tourists.',
      start: { cloth: 2, gold: 2, food: 1 },
      milestones: [
        { name: 'Upgrade House', cost: { cloth: 3, gold: 3, docs: 2 } },
        { name: 'Dye Workshop', cost: { cloth: 3, gold: 3, faith: 2 } }]
    },
    shrimp: {
      name: 'Shrimp Farmer', zone: 'farm', bonus: 'oxygen',
      story: 'You run both traditional and industrial shrimp farms. You struggle with salinity, climate change and erosion. You constantly monitor dyke systems and water levels.',
      start: { oxygen: 1, food: 2, wood: 2 },
      milestones: [
        { name: 'Farm Expansion', cost: { oxygen: 3, gold: 3, docs: 2 } },
        { name: 'Filter System', cost: { oxygen: 3, gold: 3, food: 2 } }]
    },
    fish: {
      name: 'Fish Farmer', zone: 'river', bonus: 'wood',
      story: 'You fled Cambodia during the Civil War. Now you\u2019re a fish farmer in Chau Doc, battling rising tides and bureaucratic barriers. You depend on the Mekong River for your life.',
      start: { gold: 3, wood: 1, docs: 1 },
      milestones: [
        { name: 'Boat Permit', cost: { wood: 3, gold: 3, docs: 2 } },
        { name: 'Floating Dock', cost: { wood: 3, gold: 3, faith: 2 } }]
    },
    teacher: {
      name: 'Cham Teacher', zone: 'pagoda', bonus: 'faith',
      story: 'You dedicate most of your time to teaching Cham children English and religion. Having grown up enduring starvation during the war, you are a self-taught, passionate advocate for the preservation of Cham culture through education.',
      start: { docs: 2, food: 2, faith: 1 },
      milestones: [
        { name: 'Village School', cost: { faith: 3, gold: 3, food: 2 } },
        { name: 'Language Library', cost: { faith: 3, gold: 3, wood: 2 } }]
    }
  };

  /* 32 spaces, clockwise from the top-left corner. Pawns move clockwise. This is the starting layout: every game
     shuffles it by district (see shuffledBoard in engine.js), so keep each home, corner and black crossing where it is.
     trade: resources the bank buys/sells here.  claim: milestones can be claimed here.
     disaster: Insurance can cancel it.
     Check the win rates in the tests after changing any. */
  const ALL = Object.keys(RESOURCES);
  const SPACES = [
    { name: 'Action', zone: 'city', type: 'action', claim: true, text: 'Draw an Action Card.' },
    { name: 'Insurance Agent', zone: 'city', type: 'insurance', text: 'Pay 1 Gold to ignore your next disaster event.', icons: ['gold'] },
    { name: 'Weaver Alley', zone: 'city', type: 'zone', claim: true, trade: ['gold', 'cloth'], text: 'Swap any 1 resource for 1 Gold or 1 Cloth, once per turn. The bank also trades both.' },
    { name: 'Pick-pocket', zone: 'city', type: 'lose', res: 'gold', text: 'Oops! Lose 1 Gold.', icons: ['gold'] },
    { name: 'Government Subsidy', zone: 'black', type: 'gain', res: 'gold', text: 'Get 1 Gold.', icons: ['gold'] },
    { name: 'Seed Bank', zone: 'farm', type: 'seedbank', text: 'Store any 1 resource. Retrieve double when you next land here.' },
    { name: 'Farm Zone Home', zone: 'farm', type: 'home', char: 'shrimp', trade: ['food', 'oxygen'], text: 'Shrimp Farmer\u2019s home. Swap any 1 resource for 1 Food or 1 Oxygen, once per turn. The bank also trades both.' },
    { name: 'Market', zone: 'farm', type: 'market', trade: ALL, text: 'Trade any resource with the bank.' },

    { name: 'Action', zone: 'farm', type: 'action', claim: true, text: 'Draw an Action Card.' },
    { name: 'Religious Blessing', zone: 'farm', type: 'travel', text: 'Travel to any spot on the board!' },
    { name: 'Farm Zone', zone: 'farm', type: 'zone', claim: true, trade: ['food', 'oxygen'], text: 'Swap any 1 resource for 1 Food or 1 Oxygen, once per turn. The bank also trades both.' },
    { name: 'Drunken Farmer', zone: 'farm', type: 'skip', text: 'Skip your next turn helping him home.' },
    { name: 'Smuggling Checkpoint', zone: 'black', type: 'lose', res: 'docs', alt: 'gold', text: 'Pay 1 Doc. If not, pay a fine of 1 Gold.', icons: ['docs', 'gold'] },
    { name: 'Polluted Waters', zone: 'river', type: 'lose', res: 'docs', alt: 'oxygen', disaster: true, text: 'Lose 1 Doc. If none, pay 1 Oxygen.', icons: ['docs', 'oxygen'] },
    { name: 'Fishing Zone Home', zone: 'river', type: 'home', char: 'fish', trade: ['gold', 'wood'], text: 'Fish Farmer\u2019s home. Swap any 1 resource for 1 Gold or 1 Wood, once per turn. The bank also trades both.' },
    { name: 'Boat Workshop', zone: 'river', type: 'lose', res: 'wood', alt: 'gold', reward: { cloth: 1, food: 1 }, text: 'Pay 1 Wood, get 1 Cloth and 1 Food. If none, pay 1 Gold.', icons: ['wood', 'cloth', 'food'] },

    { name: 'Action', zone: 'river', type: 'action', claim: true, text: 'Draw an Action Card.' },
    { name: 'Floating House Drowns', zone: 'river', type: 'lose', res: 'wood', alt: 'gold', disaster: true, text: 'Lose 1 Wood. If none, pay a fine of 1 Gold.', icons: ['wood', 'gold'] },
    { name: 'Fishing Zone', zone: 'river', type: 'zone', claim: true, trade: ['gold', 'wood'], text: 'Swap any 1 resource for 1 Gold or 1 Wood, once per turn. The bank also trades both.' },
    { name: 'Tourist Season', zone: 'river', type: 'gain', res: 'cloth', text: 'Gain 1 Cloth.', icons: ['cloth'] },
    { name: 'Bridge Toll', zone: 'black', type: 'lose', res: 'wood', alt: 'food', text: 'Pay 1 Wood. If none, pay a fine of 1 Food.', icons: ['wood', 'food'] },
    { name: 'Festive Grounds', zone: 'pagoda', type: 'festive', text: 'Spend 1 Faith to get 2 of any one resource.', icons: ['faith'] },
    { name: 'Pagoda Home', zone: 'pagoda', type: 'home', char: 'teacher', trade: ['docs', 'faith'], text: 'Cham Teacher\u2019s home. Swap any 1 resource for 1 Doc or 1 Faith, once per turn. The bank also trades both.' },
    { name: 'Market', zone: 'pagoda', type: 'market', trade: ALL, text: 'Trade any resource with the bank.' },

    { name: 'Action', zone: 'pagoda', type: 'action', claim: true, text: 'Draw an Action Card.' },
    { name: 'Charity Kitchen', zone: 'pagoda', type: 'lose', res: 'food', alt: 'cloth', text: 'Donate 1 Food. If none, give 1 Cloth.', icons: ['food', 'cloth'] },
    { name: 'Pagoda', zone: 'pagoda', type: 'zone', claim: true, trade: ['docs', 'faith'], text: 'Swap any 1 resource for 1 Doc or 1 Faith, once per turn. The bank also trades both.' },
    { name: 'Flooded Farms', zone: 'pagoda', type: 'lose', res: 'food', alt: 'oxygen', disaster: true, text: 'Lose 1 Food. If none, pay a fine of 1 Oxygen.', icons: ['food', 'oxygen'] },
    { name: 'Temple Fortune', zone: 'black', type: 'temple', text: 'Roll the dice. 1\u20133 Bad Omen: lose 1 Faith. 4\u20136 Blessing: gain 1 Faith.', icons: ['faith'] },
    { name: 'School Visit', zone: 'city', type: 'gain', res: 'docs', text: 'Gain 1 Doc.', icons: ['docs'] },
    { name: 'Weaver Alley Home', zone: 'city', type: 'home', char: 'weaver', trade: ['gold', 'cloth'], text: 'Brocade Weaver\u2019s home. Swap any 1 resource for 1 Gold or 1 Cloth, once per turn. The bank also trades both.' },
    { name: 'Office Closed', zone: 'city', type: 'lose', res: 'docs', alt: 'skip', text: 'Lose 1 Doc. If none, skip your next turn.', icons: ['docs'] }
  ];

  /* How much each space helps a character who is likely to land on it soon after leaving home. It hurts them if it is
     just behind their home. Learned from 7,100 games between bots on 4,300 random boards, together with a small head
     start for each character. A shuffled board is only used if everyone's total is within fairBoard of the others. */
  const LUCK = {
    'Religious Blessing': 0.66, 'Tourist Season': 0.16, 'Government Subsidy': 0.16, 'Festive Grounds': 0.15, 'School Visit': 0.14,
    'Temple Fortune': 0.11, 'Pagoda': 0.07, 'Market': 0.05, 'Fishing Zone': 0.04, 'Farm Zone': 0.02, 'Weaver Alley': -0.02,
    'Charity Kitchen': -0.07, 'Seed Bank': -0.08, 'Insurance Agent': -0.08, 'Flooded Farms': -0.08, 'Boat Workshop': -0.09,
    'Polluted Waters': -0.10, 'Drunken Farmer': -0.11, 'Bridge Toll': -0.12, 'Office Closed': -0.14, 'Smuggling Checkpoint': -0.14,
    'Pick-pocket': -0.25, 'Floating House Drowns': -0.27
  };
  const HEAD_START = { weaver: 0.02, shrimp: -0.26, fish: 0.18, teacher: 0.06 };

  // One copy of each card in the deck.
  const CARDS = {
    hostile:    { name: 'Hostile Takeover', text: 'Swap 1 resource with a player. They may refuse by paying 1 Gold to bank.' },
    gambling:   { name: 'Gambling Night', text: 'Pick a player, both roll dice once. Higher steals 1 Gold from loser.' },
    roadblock:  { name: 'Road Blocked', text: 'No trading at Market zones this round!' },
    flood:      { name: 'Flash Flood', text: 'All players lose 1 Food.' },
    raid:       { name: 'Permit Raid', text: 'Lose 1 Doc.' },
    bribe:      { name: 'Bribe a Local Official', text: 'Pay 1 Gold and get 1 Doc.' },
    gifts:      { name: 'Festive Season', text: 'All players gift 1 resource to their left.' },
    goldtax:    { name: 'Gold Tax', text: 'Player with most Gold gives 1 to player with least. If tie, picker chooses.' },
    bureaucrat: { name: 'Helpful Bureaucrat', text: 'Gain +1 Doc.' },
    debris:     { name: 'River Debris', text: '1\u20132: Nothing. 3\u20134: +1 bonus resource. 5\u20136: +2 bonus resource.' },
    eating:     { name: 'Eating Competition', text: 'Choose 2 players. The one with less Food gives 1 Gold and 1 resource to the one with more Food.' },
    scholar:    { name: 'School Scholarship', text: 'Pay 1 Doc and gain +2 Faith.' },
    blackmkt:   { name: 'Black Market', text: 'Trade any 1 resource for +2 Gold, \u22121 Faith.' },
    surplus:    { name: 'Harvest Surplus', text: 'All players gain +1 Food.' },
    corrupt:    { name: 'Corrupt Official', text: 'Pay 2 Gold or skip next turn.' },
    blessing:   { name: 'Religious Blessing', text: '+1 Faith to all players.' },
    smuggler:   { name: 'Smuggler\u2019s Favour', text: 'Steal 1 resource of your choice from any player.' },
    farming:    { name: 'Farming Technique', text: 'Swap 1 Food for 1 Oxygen, or vice versa.' },
    freeride:   { name: 'Free Ride', text: 'Move to any spot on the board.' },
    donation:   { name: 'Donation Drive', text: 'Donate 1 Cloth to player of your choice.' }
  };

  root.DDData = { RULES, RESOURCES, SEASONS, money, CHARACTERS, SPACES, LUCK, HEAD_START, CARDS };
  if (typeof module !== 'undefined') module.exports = root.DDData;
})(typeof window !== 'undefined' ? window : globalThis);
