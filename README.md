# Delta Dynasty

An online board game for 2 to 4 players about trading, hardship and resilience in Chau Doc. Each player is a villager with their own livelihood. The first to complete both milestones wins.

## Playing

- **Online:** one player creates a room and shares the invite link. The host keeps their tab open, because their browser runs the game.
- **One device:** open "Play on one device" and pass it around.
- **Bots:** the host can add a bot to any open seat in the lobby. On one device, tick Bot next to a character. You can play alone against 1 to 3 bots.

If someone refreshes, they keep their seat. If they close the tab, they can open the link again and take their seat back. The host can play for anyone who is away. If the host closes their tab, they can press "Resume hosting" in the same browser.

## Status

The printed game, with bots added, bank rules reworked so nobody can make endless money, and a few spaces moved so all four characters have about the same chance. Resources are cards in limited supply, and hands are secret.

Bank prices swing hard between seasons, from 200k to 800k. Cloth, oxygen, faith and wood take the same four prices in a different order, and each is cheapest in its own character's season. Prices are in [js/data.js](js/data.js) under `SEASONS`.

### Changes from the printed game

| Position | Printed | Now |
|---|---|---|
| City to Farm crossing | Smuggling Checkpoint | Government Subsidy |
| Farm to Riverside crossing | Bridge Toll | Smuggling Checkpoint |
| Riverside to Pagoda crossing | Temple Fortune | Bridge Toll |
| Pagoda to City crossing | Government Subsidy | Temple Fortune |
| Farm, before Farm Zone | Flooded Farms | Religious Blessing |
| Pagoda, after Pagoda | Religious Blessing | Flooded Farms |
| City, before Weaver Alley Home | Office Closed | School Visit |
| City, after Weaver Alley Home | School Visit | Office Closed |

| Character | Printed | Now |
|---|---|---|
| Fish Farmer starts with | 3 Food, 1 Doc, 1 Wood | 3 Gold, 1 Wood, 1 Doc |
| Cham Teacher starts with | 2 Docs, 2 Gold, 1 Faith | 2 Docs, 2 Food, 1 Faith |
| Shrimp Farmer starts with | 2 Oxygen, 2 Food, 1 Wood | 1 Oxygen, 2 Food, 2 Wood |
| Shrimp Farmer's Filter System | 3 Oxygen, 3 Gold, 2 Wood | 3 Oxygen, 3 Gold, 2 Food |

Win rates in 1,080 four-player bot games: Weaver 26%, Shrimp Farmer 25%, Fish Farmer 21%, Cham Teacher 28%. The order of the spaces matters most: a good space helps whoever's home is just behind it. Check the win rates again after moving any.

### Limited cards and secret hands

| Players | Gold cards | Cards of each other resource |
|---|---|---|
| 2 | 8 | 5 |
| 3 | 10 | 6 |
| 4 | 13 | 8 |

These are in [js/data.js](js/data.js) under `supply`. Cards that are paid go back to the bank. If a pile is empty, nobody can buy or gain that card, and an effect that gives several gives as many as are left. In four-player bot games at least one pile is empty at the end of 38% of turns. Cash is unlimited.

Players see only their own cards and cash. Everyone sees the bank's stock, so it's possible to work out how many of each card other players hold between them. With 2 players that gives the other hand exactly. Only the two players involved see which card was stolen or gifted.

Each guest's hand is sent locked with a key only their browser has. The host's browser runs the game, so it holds every hand, and someone technical could look there.

### Bots

Bots don't see other players' cards or cash. They work out what is missing from the bank and guess who has it.

Bots offer deals that profit both sides, starting from today's bank price. They keep a goodwill score for each player: generous deals raise it, stingy deals and stealing lower it. They take a small loss for someone they like, which uses up that goodwill, or to give someone exactly what they need to pay a debt. They never make a trade that hands someone the win.

## Where the rules needed a decision

| Rule | How it works now |
|---|---|
| Two-arrow spaces | Once per turn, swap any 1 resource for 1 of the two shown. The bank also buys and sells those two there. |
| Markets | The bank buys and sells all seven resources |
| Surplus and Religious Blessing (card) | Dealt in turn order from the player who drew the card, until the bank runs out |
| Bank limits | 3 trades per turn, 1 resource each. The bank buys from you at 100k below the listed price. In one turn you can swap or sell to the bank, not both. |
| Bank trades and milestones | Only after rolling. Player trades work any time in your turn, with one player or as an open offer to everyone. While an open offer is out, the bank, swaps and milestones wait. |
| Money | In thousands of VND, like the price tables: 1,500k to start, 200k rent |
| Salary | 200k VND for passing or landing on your Home Zone |
| Where milestones can be completed | Your own Home Zone, the four Named Zones, or any Action space |
| "If none, pay" | The first resource is taken if you have it, otherwise the second. With neither, you may trade with other players first, then pay. If you still can't, you go home without salary or the home bonus. The same goes for rent and cards. |
| Boat Workshop | 1 Wood gets 1 Cloth and 1 Food. Paying the 1 Gold fine gets nothing. |
| Insurance | Covers Flooded Farms, Polluted Waters, Floating House Drowns and Flash Flood |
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
| `test/engine.test.js` | Tests every space and card, then plays 590 games between bots, checking that each character wins about a quarter with four players, and 1,200 random games. Run `node test/engine.test.js`. |

GitHub Pages can't run a server, so browsers exchange messages through two free public MQTT relays (EMQX and HiveMQ), encrypted with a key made from the room code. The relays come with no uptime guarantee. Anyone with the room code can join, so share it only with your players.
