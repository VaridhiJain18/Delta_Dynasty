# Delta Dynasty

An online board game for 2 to 8 players about trading, hardship and resilience in Chau Doc. Each player is a villager with their own livelihood. The first to complete their milestones wins.

## Playing

- **Online:** one player creates a room and shares the invite link. The host keeps their tab open, because their browser runs the game.
- **One device:** open "Play on one device" and pass it around.
- **Bots:** the host can add a bot to any open seat in the lobby. On one device, tick Bot next to a character. You can play alone against 1 to 7 bots.

If someone refreshes, they keep their seat. If they close the tab, they can open the link again and take their seat back. The host can play for anyone who is away. If the host closes their tab, they can press "Resume hosting" in the same browser.

### Settings before each game

The host picks these in the lobby. On one device they are above the names. Your last choice is remembered.

| Setting | Options |
|---|---|
| Players | **Different villagers** (2 to 8), **Two rivals per character** (2 to 8) or **Teams of two** (4, 6 or 8) |
| To win, complete | Both milestones, or just the first one |
| Turn timer | Unlimited, 15, 20 or 30 seconds |

- **Different villagers:** games with only the four original villagers use the original board. More than four players, or any new villager, means the big board of 40 spaces with eight districts, and an eighth card, Fruit.
- **Rivals:** two players can share a character. They split the rent their home earns, but each needs their own milestones.
- **Teams:** partners share a character and milestones, and see each other's cards and cash. Milestones cost double and are paid from both hands. If one wins, both win.
- **Timer:** it covers a whole turn. It stops while others answer an offer or a question, and they each get the same time to answer. When a turn runs out the game rolls if needed, makes any choices and ends the turn. When time to answer runs out, an offer is declined. On one device the clock starts when the cards are shown.

## Status

The printed game, with bots added, bank rules reworked so nobody can make endless money, and a board that is shuffled for every game. Resources are cards in limited supply, and hands are secret.

Bank prices swing hard between seasons, from 200k to 800k. Cloth, oxygen, faith and wood take the same four prices in a different order, and each is cheapest in its own character's season. Prices are in [js/data.js](js/data.js) under `SEASONS`.

### The board

Every game has its own board. This section is about the original board of 32 spaces; the big one follows. The four districts swap places, the spaces inside each district are shuffled, and so are the four black crossings. Homes stay 8 spaces apart and the corners stay Action spaces.

A good space helps whoever is likely to land on it soon after leaving home. So `LUCK` in [js/data.js](js/data.js) scores each space, and boards that favour a character too much are thrown out. About 1 shuffle in 350 passes, which leaves hundreds of millions of layouts. In 2,880 four-player bot games on 48 new boards, Weaver won 24%, Shrimp Farmer 24%, Fish Farmer 26% and Cham Teacher 26%. On a single board, chances are usually within about 3 points of 25%. If you change what a space does, its score may need changing too.

### The big board and the new villagers

Each of the eight districts has 5 spaces: an Action space, a home, its named zone and two others. The original districts have more than two others, so some are left out of each game. The new villagers' names, stories and numbers are a first version, written for this online game, and are easy to change in [js/data.js](js/data.js).

| Villager | Starts with | Home bonus | Milestones |
|---|---|---|---|
| Rice Farmer | 2 Food, 1 Wood, 1 Oxygen, 1 Cloth | Food | Strong Dykes: 3 Food, 3 Gold, 2 Wood<br>Rice Mill: 3 Food, 3 Gold, 2 Oxygen |
| Border Trader | 2 Docs, 1 Gold, 1 Cloth, 1 Oxygen | Docs | Trading Licence: 3 Docs, 3 Gold, 2 Oxygen<br>Warehouse: 3 Docs, 3 Gold, 2 Cloth |
| Goldsmith | 2 Gold, 1 Faith, 1 Doc, 1 Food | Gold | Wedding Orders: 4 Gold, 2 Faith, 2 Cloth<br>Family Workshop: 4 Gold, 2 Faith, 2 Docs |
| Market Seller | 2 Fruit, 2 Gold, 1 Wood | Fruit | Bigger Boat: 3 Fruit, 3 Gold, 2 Wood<br>Fruit Orchard: 3 Fruit, 3 Gold, 2 Food |

`LUCK_BIG` scores the big board's spaces, and each board is improved with swaps until it favours nobody too much.

### Games to the first milestone

These last only about 3 to 5 rounds, so the opening hand matters a lot. Everyone gets a different hand for them, `quick` in [js/data.js](js/data.js): 1 of their bonus card, 2 Gold and 1 of each other card their milestones need. Goldsmith gets a little less and Market Seller a little more.

### Balance

How often each character won in bot games:

| Game | To win | Games | Fair share | Lowest | Highest |
|---|---|---|---|---|---|
| Original 4 villagers | First | 600 | 25% | Cham Teacher 23% | Weaver 27% |
| 5 villagers, any mix | First | 480 | 20% | Market Seller 15% | Weaver 25% |
| 8 villagers | First | 480 | 12.5% | Shrimp Farmer 9% | Rice Farmer 16% |
| 8 rivals | First | 240 | 12.5% | Cham Teacher 9% | Weaver 17% |
| 8 in teams | First | 240 | 25% per team | Shrimp Farmer 22% | Weaver 28% |
| 5 villagers, any mix | Both | 360 | 20% | Weaver 12% | Cham Teacher 25% |
| 8 villagers | Both | 360 | 12.5% | Fish Farmer 9% | Rice Farmer 15% |
| 8 rivals | Both | 240 | 12.5% | Weaver 11% | Fish Farmer 16% |
| 8 in teams | Both | 240 | 25% per team | Cham Teacher 21% | Fish Farmer 30% |

With this few games, several points of each gap are chance. The original four to both milestones are covered under "The board". Other sizes have not been measured for balance, only checked that they always finish.

### Changes from the printed game

| Character | Printed | Now |
|---|---|---|
| Fish Farmer starts with | 3 Food, 1 Doc, 1 Wood | 3 Gold, 1 Wood, 1 Doc |
| Cham Teacher starts with | 2 Docs, 2 Gold, 1 Faith | 2 Docs, 2 Food, 1 Faith |
| Shrimp Farmer starts with | 2 Oxygen, 2 Food, 1 Wood | 1 Oxygen, 2 Food, 2 Wood |
| Shrimp Farmer's Filter System | 3 Oxygen, 3 Gold, 2 Wood | 3 Oxygen, 3 Gold, 2 Food |

### Limited cards and secret hands

| Players | Gold cards | Cards of each other resource |
|---|---|---|
| 2 | 8 | 5 |
| 3 | 10 | 6 |
| 4 | 13 | 8 |
| 5 | 16 | 9 |
| 6 | 19 | 11 |
| 7 | 22 | 12 |
| 8 | 25 | 14 |

These are in [js/data.js](js/data.js) under `supply`. Cards that are paid go back to the bank. If a pile is empty, nobody can buy or gain that card, and an effect that gives several gives as many as are left. In four-player bot games at least one pile is empty at the end of 38% of turns. Cash is unlimited.

Players see only their own cards and cash. Everyone sees the bank's stock, so it's possible to work out how many of each card other players hold between them. With 2 players that gives the other hand exactly. Only the two players involved see which card was stolen or gifted.

Each guest's hand is sent locked with a key only their browser has. The host's browser runs the game, so it holds every hand, and someone technical could look there.

### Bots

Bots don't see other players' cards or cash. They work out what is missing from the bank and guess who has it.

Bots offer deals that profit both sides, starting from today's bank price. They keep a goodwill score for each player: generous deals raise it, stingy deals and stealing lower it. They take a small loss for someone they like, which uses up that goodwill, or to give someone exactly what they need to pay a debt. They never make a trade that hands an opponent the win. In a team, a bot counts its partner's cards and accepts any trade its partner offers.

## Where the rules needed a decision

| Rule | How it works now |
|---|---|
| Two-arrow spaces | Once per turn, swap any 1 resource for 1 of the two shown. The bank also buys and sells those two there. |
| Markets | The bank buys and sells every resource in the game |
| Surplus and Religious Blessing (card) | Dealt in turn order from the player who drew the card, until the bank runs out |
| Bank limits | 3 trades per turn, 1 resource each. The bank buys from you at 100k below the listed price. In one turn you can swap or sell to the bank, not both. |
| Bank trades and milestones | Only after rolling. Player trades work any time in your turn, with one player or as an open offer to everyone. While an open offer is out, the bank, swaps and milestones wait. |
| Money | In thousands of VND, like the price tables: 1,500k to start, 200k rent |
| Salary | 200k VND for passing or landing on your Home Zone |
| Where milestones can be completed | Your own Home Zone, any Named Zone, or any Action space |
| "If none, pay" | The first resource is taken if you have it, otherwise the second. With neither, you may trade with other players first, then pay. If you still can't, you go home without salary or the home bonus. The same goes for rent and cards. |
| Boat Workshop | 1 Wood gets 1 Cloth and 1 Food. Paying the 1 Gold fine gets nothing. |
| Insurance | Covers Flooded Farms, Polluted Waters, Floating House Drowns, Broken Dyke, Workshop Fire and Flash Flood |
| Seed Bank | Holds 1 resource. You get 2 back when you next land there. |
| Free Ride and Religious Blessing (space) | You travel clockwise and resolve the space you reach. You collect salary if you pass or reach your Home Zone. |
| Road Blocked | Stops all bank trading and swaps until the current round ends |
| Bribe, Scholarship, Black Market, Farming Technique | Optional |
| Flash Flood | Players with no Food lose nothing |
| Gambling Night ties | Roll again |
| Eating Competition ties | Nothing happens |
| "To their left" | The next player in turn order |
| Action deck | One copy of each of the 20 cards, reshuffled when it runs out |
| Seasons | A new season every 2 rounds until someone wins |

## Code

Plain HTML, CSS and JavaScript with no build step. When you change a script or the styles, raise the `?v=` number in `index.html` so browsers don't mix old and new files.

| File | Contents |
|---|---|
| `js/data.js` | Prices, amounts, card supply, spaces, cards and characters. Rebalance here. |
| `js/engine.js` | The rules |
| `js/bot.js` | The computer players. Prices, trading and goodwill settings are at the top. |
| `js/room.js` | Lobby, host and guests |
| `js/net.js` | Messages between browsers |
| `js/ui.js`, `styles.css` | Screens and board |
| `test/engine.test.js` | Tests every space and card, then plays about 900 games between bots and 2,200 random games across every mode and size. With four players it checks that each character wins about a quarter. Run `node test/engine.test.js`. |

GitHub Pages can't run a server, so browsers exchange messages through two free public MQTT relays (EMQX and HiveMQ), encrypted with a key made from the room code. The relays come with no uptime guarantee. Anyone with the room code can join, so share it only with your players.
