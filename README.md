# Delta Dynasty

An online board game for 2 to 4 players about trading, hardship and resilience in Chau Doc. Each player is a villager with their own livelihood. The first to complete both milestones wins.

## Playing

- **Online:** one player creates a room and shares the invite link. The host keeps their tab open, because their browser runs the game.
- **One device:** open "Play on one device" and pass it around.
- **Bots:** the host can add a bot to any open seat in the lobby. On one device, tick Bot next to a character. You can play alone against 1 to 3 bots.

If someone refreshes, they keep their seat. If they close the tab, they can open the link again and take their seat back. The host can play for anyone who is away. If the host closes their tab, they can press "Resume hosting" in the same browser.

## Status

This is version 1: the printed game as designed, with bots added and the bank rules reworked so nobody can make endless money.

Bank prices are based on the four original season tables, with smaller swings. They are in [js/data.js](js/data.js) under `SEASONS`.

## Where the rules needed a decision

| Rule | How it works now |
|---|---|
| Two-arrow spaces | Once per turn, swap any 1 resource for 1 of the two shown. The bank also buys and sells those two there. |
| Markets | The bank buys and sells all seven resources |
| Bank limits | 3 trades per turn, 1 resource each. The bank buys from you at 100k below the listed price. |
| Bank trades and milestones | Only after rolling. Player trades work any time in your turn. |
| Money | In thousands of VND, like the price tables: 1,500k to start, 200k rent |
| Salary | 200k VND for passing or landing on your Home Zone |
| Where milestones can be completed | Your own Home Zone, the four Named Zones, or any Action space |
| "If none, pay" | The first resource is taken if you have it, otherwise the second. With neither, you go home without salary or the home bonus. |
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
| `js/data.js` | Prices, amounts, spaces, cards and characters. Rebalance here. |
| `js/engine.js` | The rules |
| `js/bot.js` | The computer players. Uses the bank's average prices to decide what things are worth. |
| `js/room.js` | Lobby, host and guests |
| `js/net.js` | Messages between browsers |
| `js/ui.js`, `styles.css` | Screens and board |
| `test/engine.test.js` | Tests every space and card, then plays 150 games between bots and 1,200 random games. Run `node test/engine.test.js`. |

GitHub Pages can't run a server, so browsers exchange messages through two free public MQTT relays (EMQX and HiveMQ), encrypted with a key made from the room code. The relays come with no uptime guarantee. Anyone with the room code can join, so share it only with your players.
