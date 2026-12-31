Sucker! - Game Design Specification v2

Vision

Sucker! is a head-to-head asynchronous mobile dice game inspired by classic five-dice scorecard games.

The game introduces a second resource system called Sucker Tokens, forcing players to balance:

- Scoring points
- Managing tokens
- Attacking opponents
- Defending themselves
- Sacrificing categories for tactical advantages

The goal is to create a game that feels familiar while adding meaningful player interaction and strategic decision-making.

⸻

Game Format

Players

- Exactly 2 players
- Asynchronous play
- One active turn at a time
- Push notifications for turn events

Dice

- 5 six-sided dice
- Up to 4 rolls per turn
- Players may hold and release dice between rolls

Objective

Finish with the highest score after all scorecard categories have been filled or scratched. A Rage Quit or an inactivity forfeit ends the game early and the other player wins, whatever the score.

⸻

Scorecard

The scorecard follows traditional Yahtzee-style categories.

Upper Section

- Ones
- Twos
- Threes
- Fours
- Fives
- Sixes
- A base upper-section total of 63 or more awards a 35-point section bonus.
- Extra 50-point Sucker bonuses do not count toward the 63-point upper-section total.

Lower Section

- Three of a Kind
- Four of a Kind
- Full House
- Small Straight
- Large Straight
- Chance
- Sucker

⸻

Sucker

Definition

A Sucker occurs when all five dice show the same value.

Examples:

- 1-1-1-1-1
- 6-6-6-6-6

Rewards

When a player rolls a Sucker:

- Scores the Sucker category normally
- Triggers Sucker animation
- Triggers optional taunt message

Suckers do NOT award tokens.

Extra Sucker bonuses

- After scoring 50 points in the Sucker category, each later five-of-a-kind scored in another category adds 50 points to that category’s normal score.
- If the Sucker category is empty, scored as zero, or scratched, no extra Sucker bonus is awarded. Scratching Sucker forfeits extra Sucker bonuses.
- Scratching another category never awards a Sucker bonus, even when the dice are five-of-a-kind.

⸻

Sucker Tokens

Starting Balance

Each player begins every game with:

10 Sucker Tokens

Tokens do not carry between games.

Visibility

Token balances are always visible to both players.

Example:

Eric: 6 Tokens

Mom: 3 Tokens

Purpose

Tokens are a limited strategic resource.

Players must decide whether to spend tokens:

- Improving their own rolls
- Attacking opponents

⸻

Token Economy

Extra Roll

Cost: 1 Token

Description

Purchase one additional roll after all standard rolls have been used.

Example

Normal Turn:

Roll 1

Roll 2

Roll 3

Roll 4

Player spends 1 token

Roll 5

Additional rolls may be chained as long as the player has tokens available.

⸻

Mulligan

Cost: 2 Tokens

Description

Discard the entire turn and replay it from the beginning.

Rules

- Original turn is completely removed
- All previous rolls are discarded
- Player starts a fresh turn
- Receives 4 standard rolls again
- Available at any point during the player's active turn, including before the first roll
- May be used repeatedly while the player can pay 2 tokens each time
- Purchased Extra Rolls are discarded without refund

⸻

Sucker Punch

Cost: 3 Tokens

Description

Attempt to force the opponent to replay their most recently completed turn.

Rules

- Can only target the opponent’s immediately previous turn
- The target turn may have scored or scratched any category
- Cannot target older turns
- The chance die is rolled in a dedicated dialog over the game board, not in the normal dice tray or slots
- The attacking player rolls one die to set the hit chance:
  - 1 = 10%
  - 2 = 20%
  - 3 = 30%
  - 4 = 45%
  - 5 = 60%
  - 6 = 75%
- If the punch lands:
  - Original score is removed
  - Opponent must replay the turn
  - Both players see the Punch Landed result image
- If the punch is blocked:
  - Original score remains intact
  - Attacking player keeps the turn and plays normally
  - Both players see the Punch Blocked result image

Timing

Must be used before the attacking player starts their next turn.

Unused opportunities expire.

Counterpunch

When any Sucker Punch misses, the target earns one opportunity to punch back at a discount before starting their next turn.

- The original attacker first plays their normal turn.
- The counterpunch can target only that immediately following submitted turn, in any category, including a zero score or scratch.
- Consecutive misses reduce the next punch's cost: 3 tokens, then 2, then 1. Further missed punches keep the cost at 1 token.
- Uses the same chance die and hit odds as a regular Sucker Punch. A hit removes the score and forces a replay; a miss leaves the score intact. Both outcomes spend the displayed token cost.
- Starting the next turn, passing the response, or throwing a punch consumes the opportunity. It cannot be saved for a later turn.
- Every missed counterpunch gives the other player the next discount. A hit or an unused opportunity ends the chain; the next regular punch costs 3 tokens.
- Revenge discounts do not advance this consecutive-miss chain. A missed Revenge Punch outside a counterpunch opportunity grants the usual 2-token counterpunch.
- The game ends immediately when both scorecards are filled. Any unused counterpunch expires; it does not delay declaring the winner.

Revenge Punch

Every punch that lands on a player makes their next punch 1 token cheaper, to a minimum cost of 1 token.

- One hit received saves 1 token: the next punch costs 2 tokens. Two or more hits received before punching back save 2 tokens: the next punch costs 1 token.
- Hits from any punch count, including Counterpunch and Revenge Punch. Misses do not add a revenge discount.
- The discount survives forced replays, normal turns, passing a response, and saving/reloading the game. It stays until the player attempts a punch or the game ends.
- Throwing any punch consumes the entire banked discount, whether it hits or misses. Opening the punch dialog or rolling the chance die does not consume it.
- If a counterpunch discount also applies, use the cheaper price. Discounts never add together. Both opportunities are consumed by the attempt; ties use the Counterpunch label.
- Revenge uses the normal hit odds and response timing. It can only target the opponent's immediately previous submitted turn, before starting the responding player's turn.
- Game completion immediately expires unused revenge discounts and does not open another response window.

⸻

Scratching Categories

Definition

Instead of scoring a category, a player may permanently scratch it.

Sucker Deal is available at any point during the player's active turn, including before any roll on their very first turn. Either player may choose any unfilled category, regardless of its potential score or strategic value.

The category becomes unavailable for the remainder of the game.

Reward

Scratching a category awards:

+1 Sucker Token

Example

Player has no realistic chance of achieving Large Straight.

Instead of continuing to pursue it:

- Scratch Large Straight
- Gain 1 Sucker Token

Design Intent

Scratching becomes a strategic decision instead of a pure penalty.

Players may sacrifice future scoring opportunities to gain tactical flexibility.

Choosing when and what to sacrifice is part of the skill of the game. Do not require a roll, add a confirmation, or block a legal Sucker Deal to protect the player from a poor decision.

⸻

Turn Flow

Standard Turn

1. Begin turn
2. Roll dice
3. Hold/release dice as desired
4. Continue rolling up to 4 times
5. Optionally purchase extra rolls
6. Select score category OR scratch category
7. Optionally use Mulligan
8. Submit turn

⸻

Opponent Response Flow

After a turn is submitted:

1. Opponent receives notification
2. Opponent may:
   - Accept result
   - Use Sucker Punch against the submitted turn
3. If Sucker Punch lands:
   - Submitted score is removed
   - Target may send one canned reply before rolling
   - Target replays the turn
4. If Sucker Punch is blocked:
   - Submitted score remains
   - Attacker starts their normal turn
5. Turn becomes finalized

⸻

Jab

- Jab sends the waiting opponent a turn reminder.
- Available after it has been their turn for 1 hour, with an 8-hour cooldown per sender and recipient across all their games. A Jab to one opponent does not affect other opponents, and hiding or finishing a game does not reset the cooldown.
- Hide Jab during the wait period, cooldown, your own turn, and completed or inviting games.
- Always reserve the Jab button's space so availability changes do not move the game card contents. During an operation, keep eligible Jab buttons visible but disabled until the operation finishes.
- After sending, show “Jab sent.” and hide Jab on every game with that opponent until it is available again.

⸻

Rage Quit

Rage Quit is surrender, made loud. Quitting must never help the quitter.

- Available from the game menu in any active multiplayer game, on either player's turn and during response windows. Not available before an invite is accepted, in computer games, or after the game ends.
- One button, labeled “Rage Quit.” Tapping it does not quit. Each tap answers with a random insult instead (“Crybaby.”, “Bawk bawk bawk.”), and nothing says how many taps it takes. Every tap buzzes, and the shake escalates with each one.
- It takes real rage: 10 taps in a row, each within 0.4 seconds of the last (1.5 seconds with a screen reader on iOS or Android). Slow down and the streak quietly resets, and the next tap answers with a taunt instead of an insult (“Too slow.”, “That's not rage.”). The text only changes when they tap. Closing the dialog cancels, and reopening it starts over.
- The game ends immediately. The player who stayed wins, regardless of score. Unused counterpunches and revenge discounts expire, as with any game end.
- Both players watch the table blow up once (“KABOOM!”): the board trembles harder and harder, then a flash blows the scorecard apart, the dice tray falls away, and the dice plus one Sucker Token per unspent token burst outward. Hoarding tokens makes the mess bigger.
- The quitter sees “You rage quit.” The rematch button is locked for 5 seconds (“Breathe… 5”), then reads “Quit quitting.”
- The winner sees “Victory by Tantrum!” and may send the quitter one insult, picked from six dealt to fit the game they left (“Need a tissue?”, “You were WINNING.”). It shows on both game-over screens and arrives as a push. It also puts the game back in the quitter's games list, with the insult on the row, until they open it. The quitter cannot say anything.
- Public shame: a salt shaker (🧂) appears next to the quitter's name in every lobby view, visible to all signed-in players. Each rage quit adds a shaker for 24 hours from that quit, up to three (🧂🧂🧂), so quitting again the same day piles it on. Rage-quit counts appear in head-to-head and player stats, and recent game history labels the game a rage quit.
- Defeats: quitting earns its own shame. Lifetime: Crybaby (1 rage quit), Table Flipper (5), Serial Quitter (10), Salt Mine (25). In any 24 hours, the same window as the salt: Hothead (2), Meltdown (3), Scorched Earth (5). For the game quit: Big Bang (10 or more tokens unspent), Flipped a Winner (quit while ahead), Cold Feet (quit before finishing your first turn), and Can't Take a Punch (quit after a landed punch, before replaying the turn). A rage quit earns no other per-game feats or defeats.
- Stats: a rage quit counts as a game played, a win for the opponent, and a loss for the quitter. Its partial scores and plays never count toward averages, highs, category rates, or score-based achievements.

⸻

Inactivity Forfeit

Async games cannot be stalled forever.

- If it is your turn (including a response window) and you do not finish it within 30 days of it becoming yours, you forfeit. Only the turn passing restarts the clock; rolls, punches, and other mid-turn actions do not.
- Push warnings go to the player whose turn it is at 7 days left and at 1 day left, once each per turn.
- Once 7 days or fewer remain, the lobby row for your turn says “Forfeits in N days” (“Forfeits today” on the last day). No confirmations or modals.
- Removing (hiding) a started game does not stop the clock: hidden games still get warnings and still forfeit. The Remove dialog says so.
- The forfeit ends the game: the opponent wins regardless of score. Both players get a push (“Bob ran out of time — you win.” / “You ran out of time against Alice.”), and the game-over screen and game history say who ran out of time.
- Stats match a rage quit: a game played, a win and a loss, and a rating change, but partial scores and plays never count toward averages, highs, rates, or per-game feats. It is not a rage quit: no salt shaker, no rage-quit counts, no rage-quit defeats, no insult reply.
- Does not apply to unaccepted invites or computer games.

⸻

Notifications

Examples:

Turn Events

- Your turn.
- Opponent completed their turn.
- Opponent rolled a SUCKER!
- Opponent tried to Sucker Punch you, but you blocked it.

Attack Events

- You were Sucker Punched!
- Sucker Punch successful.
- Sucker Punch blocked.

Game Events

- Opponent scratched Large Straight.
- Opponent purchased an extra roll.
- Game complete.
- Opponent flipped the table! (Rage Quit. They rage quit, so you win.)
- Opponent saw you rage quit. (Their insult.)
- Your turn is waiting. (Inactivity warning at 7 days and 1 day left.)
- Opponent ran out of time. (Inactivity forfeit, sent to both players.)
- Opponent's last word. / Opponent fired back. (Their parting shot after a played-out game.)

⸻

Games List

- A finished game stays in your games list, sorted with the games waiting on your turn, until you open it and see the final result. Then it moves to Completed Games.
- This lasts up to 7 days after the game last changed: it ended, or a last word or Rage Quit reply arrived. Older unseen results go straight to Completed Games.
- Seeing a result on one device clears it on your other devices the next time they refresh.
- A last word from the opponent puts the game back in your list, however long ago the game ended, under the same 7-day limit. If you blocked them, their last word (or Rage Quit reply) shows in the recap but doesn't bring the game back or notify you.

⸻

Game Over: Last Words And Game Recap

Details live in docs/end-game-recap.md.

- After a played-out multiplayer game, each player may send one canned last word, picked from four random lines that fit how the game went for them. Reopening the sheet deals another four. There is no free text and no undo. Forfeited games (rage quit or timeout) get no last words; Rage Quit keeps its single reply.
- The Game Over panel shows the result and margin, rating changes, highlight feats, and both last words. Recap opens the Tale of the Tape, in tabs: the final scorecard; punches, moments, and token spending; feats and defeats; and the game's trash talk.
- When the opponent's turn cost tokens, the turn reveal adds one factual line about it ("Spent 4 tokens on 2 Extra Rolls and a Mulligan.", "Burned 3 tokens for nothing."). It never guesses what the player was going for.
- Any finished multiplayer game opens the same Tale of the Tape page from Completed Games, a leaderboard score, or a player's recent games. Finished games are visible to every signed-in player; games in progress are not.

⸻

Strategy Goals

The game intentionally supports multiple viable playstyles.

Score Maximizer

- Conserves tokens
- Focuses on scorecard efficiency
- Rarely scratches categories

Tactical Player

- Scratches categories
- Uses frequent extra rolls
- Builds toward Sucker Punch opportunities

Defensive Player

- Maintains token reserves
- Chooses carefully when to accept or risk a Sucker Punch attempt
- Minimizes risk

⸻

Core Design Principles

1. Easy to learn in under one minute.
2. Familiar to players of classic dice scorecard games.
3. Every token spent should feel meaningful.
4. Every scratch should feel like a strategic choice.
5. Sucker Punches should be memorable moments, not constant occurrences.
6. Points win games.
7. Tokens create opportunities.
8. Players should frequently face tradeoffs between scoring and tactical flexibility.

One thing I’d specifically playtest is whether Scratch = 1 token or Scratch = 2 tokens. My gut says start with 1 token. It’s easier to increase later than to discover everyone is scratching categories constantly because 2 tokens is too generous.
