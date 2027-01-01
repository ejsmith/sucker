# End-Game Recap And Parting Shots

When a multiplayer game ends, the Game Over panel shows both players what
happened and gives each of them a canned last word. Computer games and
forfeits keep the plain Game Over panel.

## Screens

- **Game Over panel.** The title says the result and margin ("You won by 4!",
  "You lost by 4."). Each score card shows the rating change, and the winner's
  card is gold. The recap parts are there from the moment the panel opens, so
  its buttons never change under a finger, but they load only once the server
  has finished the game, so the final move's own feats and rating are in it.
  Then:
  - Highlights: up to three feats or defeats as a badge, the feat name, and
    the owner with the description. Feats that tell the story of the result
    (Blowout, Buzzer Beater, Comeback Kid…) lead and quick trivia (Blitz)
    trails; otherwise yours come before theirs and feats before defeats. The
    opponent gets a slot whenever they earned anything. "+N more in the recap"
    opens the recap page. A failed load can be retried by tapping it.
  - Last words: both players' lines as speech bubbles, in the order said. A
    button to say yours ("Fire back" once they have spoken) until you have;
    once you have, a note that you'll hear if they answer.
  - Rematch and Recap. Rage-quit, timed-out, and computer games keep Rematch
    and Stats.
- **Trash-talk sheet.** A bottom sheet with the other player's line on top, if
  they have spoken, or the result if they haven't, and four dealt lines as
  radio options, a new four each time it opens. Send stays
  disabled until a line is picked, since there is no undo. Cancel, the
  backdrop, Android back, or Escape on the web closes it, and a failed send
  says so in the sheet.
- **Recap page ("Tale of the Tape").** One page for any finished multiplayer
  game, the same from every way in: Recap on the Game Over panel, Completed
  Games, a This Week or All Time leaderboard score ("See game ›"), or a
  player's Recent games.
  - On top: the result ("You won by 142!", "Bob won by 9.", "Bob rage quit.")
    and date, then both players with avatar, salt, final score (the winner's in
    gold), and rating change. Tapping a player opens their profile; back
    returns to the game on the same tab. Tapping the player whose profile you
    came from shows that profile without loading a copy. You are "You" when you
    played.
  - Tabs, so it isn't one long scroll. **Scorecard**: the game screen's own
    category tiles with both players' boxes, the better score in each row in
    gold, a +50 badge on Sucker bonuses, the upper bonus (or progress toward
    63), and the totals, in rows sized to fit the phone. **Stats**: mirrored
    bars for Punches, Moments, and Tokens, and a Head-to-head stats button on
    games you played. Rows where neither player did anything are left out.
    **Feats**: every feat and defeat by owner. **Trash Talk**: below.
  - It opens on Scorecard; "+N more in the recap" on the Game Over panel opens
    Feats. A busy game's tab may still scroll. There is no scroll bar; while
    more is below, a fade and a "More ↓" button sit at the bottom.
  - Opened from Completed Games, it adds Rematch and, on a game you can still
    speak on, "Last word" (or "Fire back"), which opens the game screen.
  - A game seen earlier in the session shows at once while a fresh copy loads;
    a failed load offers Try again.
  - Your side is on the left when you played. Otherwise the subject's side is:
    the leaderboard player, or the profile you came from.
- **Games list and Completed Games.** Every row of a finished game shows both
  players' last words, in the order said (`💬 You: "Scoreboard, Sucker."`, `💬 Them: "I demand a recount."`). A
  game a last word brought back to the games list shows them in place of its
  hint. Players often rematch before the other side has spoken, so this is
  where a late line, and the way to answer it, is found; the rematch itself
  never shows lines from another game.
- **Trash Talk.** Everything said, oldest first, as speech bubbles (the left
  side's on the right, like messages): each taunt with its round and what it
  answered ("Round 7 · after 25 on Full house", "after landing a Sucker
  Punch", "after getting Sucker Punched"), then a Rage Quit and its reply or a timeout, then both last words.
  A round is a player's nth box, so a punched or mulliganed turn and its replay
  share one.

## Rules

- **Canned lines only.** Same approach as taunts and Rage Quit replies, so there
  is still no moderation surface (see `community-leaderboards.md`). Lines live in
  `shared/partingShotLines.ts`; see Canned Lines below.
- **One last word each.** A player sends one line, and that's it. A game holds at
  most two lines, in the order sent.
- **A random hand.** Opening the sheet deals four lines that fit how this game
  went for this player. Reopening it deals another four, except while a line is
  on its way. If the opponent speaks while the sheet is open, it deals again,
  with an answer to them first.
- **Rage Quit keeps its own rule.** The quitter never gets the last word, and
  the single Rage Quit reply stays as is. Rage-quit games show no recap on the
  Game Over panel.
- **Timeouts get nothing.** A game forfeited by inactivity has no final
  scores or game feats, so its Game Over panel shows no recap and it takes no
  parting shots. Both kinds of forfeit still open as a Game Recap page later.
- **No time limit.** A player can speak any time: from the game while it is in
  their list, or later from Completed Games. Unless the recipient blocked the
  sender, a shot puts the game back in their list, however old the game: unseen results last 7 days
  from the game's latest change, and the shot is one.
- Each line clears the recipient's `result_seen_at`, so the game returns to
  their list, and sends them a push. A recipient who hid the game still gets
  the push but can't open the game from it.
- **Blocked players can't reach back.** A shot or Rage Quit reply from someone
  the recipient blocked is kept and shows in the recap, but it sends no push and never brings
  the game back to the recipient's list. A result still waiting there stays.
  The sender isn't told.

## Canned Lines

Taunts, last words, and Rage Quit replies all work the same way.

- **Catalogs.** `shared/taunts.ts`, `shared/partingShotLines.ts`, and
  `shared/rageQuit.ts` hold the lines in groups. Each group lists the facts
  that must all be true before its lines are offered, such as `won` with
  `by-one`, or `punch-missed` with `missed-at-60-or-more`.
- **Facts.** `src/game/lineFacts.ts` works out what is true right now: the
  result and margin, feats, tokens, the turn just played, the punch just
  thrown, the standings, and what the opponent said. Facts from the recap
  (feats, punches, ratings) only count once it has loaded.
- **Dealing.** `src/game/dealLines.ts` deals four last words, six taunts, or six
  replies at random. Up to half are about this moment and the rest are general.
  Lines this device was offered lately come last, so hands rarely repeat.
- **Answering a punch.** A player whose turn was just punched can send one reply
  before rolling the replay, on top of any taunt they already sent about that
  turn. The speech bubble offers it ("FIRE BACK") whether or not the puncher said
  anything, and the hand holds only replies to a punch: what it erased, its odds,
  the standings, whether they can hit back. The puncher sees the reply until they
  next roll, even if the replay has been played by then. After the replay, the
  taunt picker can compare it with the erased turn.
- **The server is lenient on purpose.** It checks only that a last word fits the
  player's result, a taunt fits the kind of play, and a reply exists. The app
  picks by the finer facts, so growing the lists can't break an older app.
- **Adding a line.** It must be true every time its facts are, sound like the
  right player on its own, and be teasing, never cruel. If it needs more to be
  true, add a fact. `tests/cannedLines.test.cjs` checks length, repeats, and
  that hands stay full.
- **Never remove a line id or change its meaning.** Old games still show it, and
  older apps may still send it. Add `'retired'` to its group's facts to stop
  offering it.

## Recap

| Section | Content                                                                             | Source                                 |
| ------- | ----------------------------------------------------------------------------------- | -------------------------------------- |
| Rating  | Each player's rating before and after                                               | `get_game_recap`                       |
| Feats   | Feats and defeats each player earned this game, including milestones it unlocked    | `get_game_recap` (from `player_feats`) |
| Punches | Thrown, landed, counterpunches landed, biggest score deleted                        | `turn_actions`, `turns`                |
| Moments | Best turn, Suckers scored, Sucker Deals, lead changes, biggest lead                 | `turns`, `turn_actions`, final state   |
| Tokens  | Spent on Extra Rolls, Mulligans, and Punches; paid-turn points; left over; splurges | `turn_actions`, `turns`, final state   |

`get_game_recap(target_game_id)` returns a finished game whole, as JSON: the
final state, both players with profile, rating change, and feats, every turn,
and the stat and taunt actions. Finished games are open to any signed-in
player, like the scores on the boards and in profile histories; unfinished
games are not open to anyone, players included. A game one player hid from
their own lists stays open too, as it already is through the other player's
profile history. Tables stay closed to direct reads by others. Punches, Moments, and Tokens are built in the app by
`shared/gameRecap.ts`, and the trash talk by `src/game/trashTalk.ts`. The Game
Over panel itself never scrolls; the numbers live on the recap page.

Suckers scored counts a 50 in the Sucker box and each extra +50 bonus, from the
final scorecard. A Sucker played in another box before the Sucker box was
filled, rerolled, or punched away does not count.

`get_leaderboard` returns a `game_id` on the score boards: the first game in
which the player reached their best score, under the same rules as the board
(no forfeits; this week only on This Week). Removing a game from your list
only tidies the list: the boards still link to it.

## Turn Spend

Every turn records what it cost: `turns.extra_rolls` and `turns.mulligans`
(null on turns from before this, and on a turn that had already bought Extra
Rolls when this shipped). `turns.scratched` marks a Sucker Deal, before or
after rolling; the migration fills it in for older turns from their scratch
actions. `state.turnSpend` counts purchases during the
turn and clears when it is scored. Each Mulligan's action keeps its price as
`tokenCost`; ones without it cost 3, the price before it dropped to 2. Mulliganing a scored turn carries its spend
into the replay, so the mulliganed row is skipped; a punched turn's spend
bought nothing. While any of a player's turns lacks a spend record, the recap
leaves out their paid-turn points and priciest turn rather than show part of
the story. The Punches row counts punches only, not the retired Sucker Blocker.

- **Turn reveal.** Under "<name> played <score> on <box>", a second line when
  the turn cost tokens. It states facts, never what the player was going for:
  "Burned 5 tokens for nothing." (scored 0), "Burned 3 tokens, then took a
  Sucker Deal." (before or after rolling; it names the Deal, which paid a
  token back), "Spent 5 tokens and rolled a Sucker!", or "Spent 4 tokens on 2
  Extra Rolls and a Mulligan."
- **Tale of the Tape.** Token rows count tokens, with what they paid for under
  them ("2 used", "3 thrown"). **Paid-turn points** are points from turns that
  cost tokens, with what those turns cost; a punched turn's tokens count but
  its points don't. One line per player tells their priciest turn, e.g. "Test
  Player 2 burned 5 tokens for a 0 on Sucker." or "...for 25 on Full house,
  then got punched." A tie goes to the turn whose score stood.
- **Lead changes and biggest lead** are measured at the end of each round, when
  both players have filled the same number of boxes. They replay the game as it
  happened: a score later punched away or Mulliganed counts until it is erased,
  so a lead that was punched away is still a lead change. Comeback Kid and
  Choke Artist measure differently, after every turn and with only the scores
  that stood, so the biggest lead shown can differ from the margin they name.

## Implementation

- Migration `20261207120000_add_end_game_recap.sql`: the `parting_shot` action
  type, `get_game_recap`, the turn spend columns, and `get_leaderboard`'s
  `game_id`. **Deploy it before the `game-action` function**: the function
  writes the new turn columns on every scored turn, so the other order stalls
  every multiplayer game. The old function ignores the new columns, so
  migration-first is safe. Turns scored between the two deploys get
  `scratched = false` and no Wrong Box, so once the function is out, repeat the
  two backfills as described in `docs/multiplayer.md`.
- `src/ui/GameRecapPage.tsx` is the recap page. `GameRecapPage` loads a game by
  id; `GameOverRecap` lays the same page over the Game Over panel with the live
  game. `src/ui/FinalScorecard.tsx` is its scorecard, with the category tiles
  from `src/ui/CategoryTile.tsx` that the game screen uses.
- `src/game/turnSpend.ts` writes the spend lines for the turn reveal and recap.
- `game-action` `parting_shot { gameId, lineId }` appends to
  `state.partingShots` through `commit_game_move`, whose version check keeps
  one line per player race-safe across devices, as with Rage Quit replies.
- `shared/partingShots.ts` is mirrored into `supabase/functions/_shared`;
  `tests/partingShots.test.cjs` keeps the copies in step. The line catalogs
  import nothing, so the function shares those files as they are.
- **Deploy `game-action` before a client that offers new lines.** The function
  turns down ids it doesn't know.
- `src/ui/GameRecap.tsx` has the Game Over panel's parts and the recap tabs'
  contents; `src/multiplayer/gameRecap.ts` loads them, through `useGameRecap`, which Game Over and the Game Recap page
  share, with a small in-session cache. `src/game/recapHighlights.ts` picks
  the Game Over highlights. During the game's own Game Over, parting
  shots come from the live game, so new ones appear without a reload.

## Possible Follow-Ups

- A "Feat unlocked" toast on the move that earns an instant feat.
