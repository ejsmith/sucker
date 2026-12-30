import {
  createEmptyScorecard,
  extraSuckerBonusPoints,
  isSuckerRoll,
  maxRollsPerTurn,
  scoreCategory,
  startingSuckerTokens,
  suckerTokenCosts,
  toScoreCategory,
  totalScore,
  upperSectionBaseScore,
  type Dice,
  type Player,
  type ScoreCategory,
} from './game.ts';
import {
  comebackPointMargin,
  getEffectiveStatTurns,
  mulliganTokenCost,
  punchTokenCost,
  type buildCompletedPlayerStats,
  type SuckerStatAction,
  type SuckerStatTurn,
} from './stats.ts';

export type GameFeatKey =
  | 'one_inch_punch'
  | 'iron_chin'
  | 'revenge_is_sweet'
  | 'counter_culture'
  | 'flurry'
  | 'rope_a_dope'
  | 'thanks_i_needed_that'
  | 'penny_pincher'
  | 'high_roller'
  | 'deal_with_the_devil'
  | 'natural'
  | 'bought_it'
  | 'worth_every_penny'
  | 'do_over'
  | 'sucker_supreme'
  | 'four_score'
  | 'high_five'
  | 'six_pack'
  | 'lucky_seven'
  | 'crazy_eights'
  | 'back_to_back'
  | 'three_peat'
  | 'on_a_roll'
  | 'five_alarm_fire'
  | 'cant_stop'
  | 'seventh_heaven'
  | 'unstoppable'
  | 'cloud_nine'
  | 'perfect_ten'
  | 'anything_you_can_do'
  | 'lightning_strikes_twice'
  | 'straight_out_the_gate'
  | 'four_on_the_floor'
  | 'daylight_robbery'
  | 'upper_crust'
  | 'comeback_kid'
  | 'wire_to_wire'
  | 'buzzer_beater'
  | 'walk_off'
  | 'last_gasp'
  | 'photo_finish'
  | 'dead_heat'
  | 'blowout'
  | 'club_400'
  | 'club_500'
  | 'glass_jaw'
  | 'choke_artist'
  | 'walked_off'
  | 'heartbreaker'
  | 'blown_out'
  | 'double_digits'
  | 'whiff_city'
  | 'cant_miss_missed'
  | 'boomerang'
  | 'backfire'
  | 'sucker_punched'
  | 'died_rich'
  | 'money_pit'
  | 'sucker_born_every_minute'
  | 'all_in_all_gone'
  | 'bought_a_goose_egg'
  | 'buyers_remorse'
  | 'shouldve_kept_it'
  | 'so_close'
  | 'scratch_fever'
  | 'wrong_box'
  | 'big_bang'
  | 'flipped_a_winner'
  | 'cold_feet'
  | 'cant_take_a_punch';

// Per-game feats the database awards when a game completes, because they need
// ratings or the game's timing. A Rage Quit awards none of them.
export type DatabaseGameFeatKey = 'giant_killer' | 'banana_peel' | 'blitz' | 'the_long_game';

// Milestones are awarded once by the database when a game completes, because
// they depend on a player's whole multiplayer history.
export type MilestoneFeatKey =
  | 'globetrotter_10'
  | 'globetrotter_25'
  | 'globetrotter_100'
  | 'welcome_wagon'
  | 'nemesis'
  | 'got_your_number'
  | 'centurion'
  | 'hot_streak'
  | 'on_fire'
  | 'sucker_collector'
  | 'ice_cold'
  | 'deep_freeze'
  | 'pigeon'
  | 'welcome_mat'
  | 'crybaby'
  | 'table_flipper'
  | 'serial_quitter'
  | 'salt_mine'
  | 'hothead'
  | 'meltdown'
  | 'scorched_earth'
  | 'glutton_for_punishment';

// Turns in a row with a Sucker across all of a player's games, in the order
// they were submitted. game-action awards one on the turn that reaches it, so
// every streak earns each tier it reaches once.
export type SuckerSpreeFeatKey =
  | 'sucker_spree_3'
  | 'sucker_spree_4'
  | 'sucker_spree_5'
  | 'sucker_spree_6'
  | 'sucker_spree_7'
  | 'sucker_spree_8'
  | 'sucker_spree_9'
  | 'sucker_spree_10';

export type FeatKey = GameFeatKey | DatabaseGameFeatKey | MilestoneFeatKey | SuckerSpreeFeatKey;

export type FeatDefinition = {
  description: string;
  kind: 'game' | 'milestone';
  name: string;
  tone: 'feat' | 'defeat';
};

function feat(name: string, description: string, kind: FeatDefinition['kind'] = 'game'): FeatDefinition {
  return { description, kind, name, tone: 'feat' };
}

function defeat(name: string, description: string, kind: FeatDefinition['kind'] = 'game'): FeatDefinition {
  return { description, kind, name, tone: 'defeat' };
}

// Streak feats say whether the turns must come from one game or may span all
// of a player's games, since both families exist.
function suckerStreak(name: string, turns: number): FeatDefinition {
  return feat(name, `Roll a Sucker on ${turns} of your turns in a row in one game.`);
}

function suckerSpree(name: string, turns: number): FeatDefinition {
  return feat(name, `Roll a Sucker on ${turns} of your turns in a row, counting all your games.`, 'milestone');
}

const closeGameMargin = 5;
// Nearly everyone spends all 10 starting tokens, so a big spend also takes
// tokens earned by scratching.
const bigSpendTokens = 12;
const bigLeftoverTokens = 10;
// Wider than the 75-point Blowout wins stat, which almost half of games reach.
const blowoutFeatMargin = 150;
const longShotPunchDie = 3;
const firstRollStraights = 2;
const suckerChaseExtraRolls = 3;
const goodMoneyTokens = 3;
const doOverPoints = 20;

export const featCatalog: Record<FeatKey, FeatDefinition> = {
  one_inch_punch: feat('One-Inch Punch', 'Land a Sucker Punch on a 1 (10% chance).'),
  iron_chin: feat('Iron Chin', 'Win after taking 2 or more landed punches.'),
  revenge_is_sweet: feat('Revenge Is Sweet', 'Land a punch at the revenge discount.'),
  counter_culture: feat('Counter Culture', 'Land a counterpunch that cost 1 token.'),
  flurry: feat('Flurry', 'Land 3 or more Sucker Punches in one game.'),
  rope_a_dope: feat('Rope-a-Dope', 'Win after your opponent missed 3 or more punches at you.'),
  thanks_i_needed_that: feat('Thanks, I Needed That', 'Get punched, then outscore the erased turn on the replay.'),
  penny_pincher: feat('Penny Pincher', 'Win without spending a token.'),
  high_roller: feat('High Roller', `Spend ${bigSpendTokens} or more tokens and win.`),
  deal_with_the_devil: feat('Deal With the Devil', 'Win with a zero in the Sucker box.'),
  natural: feat('Natural', 'Roll five of a kind on the first roll of a turn.'),
  bought_it: feat('Bought It', 'Roll five of a kind on an Extra Roll bought with your last token.'),
  worth_every_penny: feat('Worth Every Penny', 'Buy 3 or more Extra Rolls chasing a Sucker in one turn, and land it.'),
  do_over: feat('Do-Over', `Mulligan a submitted turn and score ${doOverPoints} or more points higher on the redo.`),
  sucker_supreme: feat('Sucker Supreme', 'Score 2 extra Sucker bonuses in one game.'),
  four_score: feat('Four Score', 'Roll 4 Suckers in one game.'),
  high_five: feat('High Five', 'Roll 5 Suckers in one game.'),
  six_pack: feat('Six Pack', 'Roll 6 Suckers in one game.'),
  lucky_seven: feat('Lucky Seven', 'Roll 7 Suckers in one game.'),
  crazy_eights: feat('Crazy Eights', 'Roll 8 Suckers in one game.'),
  back_to_back: suckerStreak('Back-to-Back', 2),
  three_peat: suckerStreak('Three-Peat', 3),
  on_a_roll: suckerStreak('On a Roll', 4),
  five_alarm_fire: suckerStreak('Five-Alarm Fire', 5),
  cant_stop: suckerStreak("Can't Stop", 6),
  seventh_heaven: suckerStreak('Seventh Heaven', 7),
  unstoppable: suckerStreak('Unstoppable', 8),
  cloud_nine: suckerStreak('Cloud Nine', 9),
  perfect_ten: suckerStreak('Perfect Ten', 10),
  anything_you_can_do: feat('Anything You Can Do', 'Roll a Sucker on the turn right after your opponent rolled one.'),
  lightning_strikes_twice: feat(
    'Lightning Strikes Twice',
    'Have a Sucker you scored punched away, then roll another on the replay.',
  ),
  straight_out_the_gate: feat(
    'Straight Out the Gate',
    'Roll a large straight on the first roll of a turn, twice in one game.',
  ),
  four_on_the_floor: feat('Four on the Floor', 'Roll four of a kind on the first roll of a turn.'),
  daylight_robbery: feat('Daylight Robbery', 'Land a punch at 30% odds or worse on a turn that scored a Sucker.'),
  upper_crust: feat('Upper Crust', 'Score at least three of every number in the upper section.'),
  comeback_kid: feat('Comeback Kid', `Win after trailing by ${comebackPointMargin} or more.`),
  wire_to_wire: feat('Wire to Wire', 'Lead after every turn from your first one, and win.'),
  buzzer_beater: feat('Buzzer Beater', 'Take the lead on your final turn and win.'),
  walk_off: feat('Walk-Off', "Trail going into the game's last turn, then take it and win."),
  last_gasp: feat('Last Gasp', 'Win a Walk-Off on the last roll you had.'),
  photo_finish: feat('Photo Finish', `Win by ${closeGameMargin} points or less.`),
  dead_heat: feat('Dead Heat', 'Finish a game tied.'),
  blowout: feat('Blowout', `Win by ${blowoutFeatMargin} or more.`),
  club_400: feat('400 Club', 'Score 400 or more in one game.'),
  club_500: feat('500 Club', 'Score 500 or more in one game.'),
  giant_killer: feat('Giant Killer', 'Beat someone rated 200 or more above you.'),
  blitz: feat('Blitz', 'Finish a game within an hour of its first roll.'),
  the_long_game: feat('The Long Game', 'Finish a game 30 or more days after its first roll.'),
  globetrotter_10: feat('Globetrotter', 'Beat 10 different opponents.', 'milestone'),
  globetrotter_25: feat('Globetrotter II', 'Beat 25 different opponents.', 'milestone'),
  globetrotter_100: feat('Globetrotter III', 'Beat 100 different opponents.', 'milestone'),
  welcome_wagon: feat(
    'Welcome Wagon',
    'Finish a game against someone in their first game, after 5 of your own.',
    'milestone',
  ),
  nemesis: feat('Nemesis', 'Complete 10 games against the same opponent.', 'milestone'),
  got_your_number: feat('Got Your Number', 'Beat the same opponent 5 games in a row.', 'milestone'),
  centurion: feat('Centurion', 'Complete 100 games.', 'milestone'),
  hot_streak: feat('Hot Streak', 'Win 5 games in a row.', 'milestone'),
  on_fire: feat('On Fire', 'Win 10 games in a row.', 'milestone'),
  sucker_collector: feat(
    'Sucker Collector',
    'Roll a Sucker of every number, 1 through 6, across your games.',
    'milestone',
  ),
  sucker_spree_3: suckerSpree('Hot Hand', 3),
  sucker_spree_4: suckerSpree('Heater', 4),
  sucker_spree_5: suckerSpree('Red Hot', 5),
  sucker_spree_6: suckerSpree('White Hot', 6),
  sucker_spree_7: suckerSpree('Blue Flame', 7),
  sucker_spree_8: suckerSpree('Wildfire', 8),
  sucker_spree_9: suckerSpree('Inferno', 9),
  sucker_spree_10: suckerSpree('Supernova', 10),
  glass_jaw: defeat('Glass Jaw', 'Lose after taking 2 or more landed punches.'),
  choke_artist: defeat('Choke Artist', `Lose after leading by ${comebackPointMargin} or more.`),
  walked_off: defeat('Walked Off', "Lead going into your opponent's last turn, then lose on it."),
  heartbreaker: defeat('Heartbreaker', `Lose by ${closeGameMargin} points or less.`),
  blown_out: defeat('Blown Out', `Lose by ${blowoutFeatMargin} or more.`),
  double_digits: defeat('Double Digits', 'Finish a game with under 100 points.'),
  banana_peel: defeat('Banana Peel', 'Lose to someone rated 200 or more below you.'),
  whiff_city: defeat('Whiff City', 'Miss 3 or more Sucker Punches in one game.'),
  cant_miss_missed: defeat("Can't Miss, Missed", 'Miss a Sucker Punch at 75% odds.'),
  boomerang: defeat('Boomerang', 'Miss a punch, then get hit by the counterpunch it handed them.'),
  backfire: defeat('Backfire', 'Land a punch, then watch the replay outscore the turn you erased.'),
  sucker_punched: defeat('Sucker Punched', 'Have a Sucker you scored punched away at 30% odds or worse.'),
  died_rich: defeat('Died Rich', 'Lose with 10 or more tokens unspent.'),
  money_pit: defeat('Money Pit', `Spend ${bigSpendTokens} or more tokens and still lose.`),
  sucker_born_every_minute: defeat(
    'Sucker Born Every Minute',
    'Buy 3 or more Extra Rolls chasing a Sucker in one turn, and miss.',
  ),
  all_in_all_gone: defeat('All In, All Gone', 'Spend every token chasing a Sucker in one turn, and miss.'),
  bought_a_goose_egg: defeat(
    'Bought a Goose Egg',
    'Spend 3 or more tokens in one turn and still walk away with a zero.',
  ),
  buyers_remorse: defeat("Buyer's Remorse", 'Sucker Deal your Sucker box, then roll five of a kind later that game.'),
  shouldve_kept_it: defeat("Should've Kept It", 'Mulligan a submitted turn and score less on the redo.'),
  so_close: defeat('So Close', 'Finish the upper section 1 to 3 points short of the bonus.'),
  scratch_fever: defeat('Scratch Fever', 'Scratch 6 or more categories in one game.'),
  wrong_box: defeat('Wrong Box', 'Play a Sucker in another box while your Sucker box is still empty.'),
  ice_cold: defeat('Ice Cold', 'Lose 5 games in a row.', 'milestone'),
  deep_freeze: defeat('Deep Freeze', 'Lose 10 games in a row.', 'milestone'),
  pigeon: defeat('Pigeon', 'Lose 5 games in a row to the same opponent.', 'milestone'),
  welcome_mat: defeat('Welcome Mat', 'Lose to someone in their first game, after 5 of your own.', 'milestone'),
  crybaby: defeat('Crybaby', 'Rage quit a game.', 'milestone'),
  table_flipper: defeat('Table Flipper', 'Rage quit 5 games.', 'milestone'),
  serial_quitter: defeat('Serial Quitter', 'Rage quit 10 games.', 'milestone'),
  salt_mine: defeat('Salt Mine', 'Rage quit 25 games.', 'milestone'),
  hothead: defeat('Hothead', 'Rage quit 2 games in 24 hours.', 'milestone'),
  meltdown: defeat('Meltdown', 'Rage quit 3 games in 24 hours.', 'milestone'),
  scorched_earth: defeat('Scorched Earth', 'Rage quit 5 games in 24 hours.', 'milestone'),
  big_bang: defeat('Big Bang', 'Rage quit with 10 or more tokens unspent.'),
  flipped_a_winner: defeat('Flipped a Winner', 'Rage quit while ahead.'),
  cold_feet: defeat('Cold Feet', 'Rage quit before finishing your first turn.'),
  cant_take_a_punch: defeat("Can't Take a Punch", 'Rage quit after taking a punch, before replaying your turn.'),
  glutton_for_punishment: defeat('Glutton for Punishment', 'Lose 100 games and keep playing.', 'milestone'),
};

export const featKeys = Object.keys(featCatalog) as FeatKey[];

export function isFeatKey(value: string): value is FeatKey {
  return Object.prototype.hasOwnProperty.call(featCatalog, value);
}

type UpperCategory = Extract<ScoreCategory, 'ones' | 'twos' | 'threes' | 'fours' | 'fives' | 'sixes'>;

const upperCategoryFaces: [UpperCategory, number][] = [
  ['ones', 1],
  ['twos', 2],
  ['threes', 3],
  ['fours', 4],
  ['fives', 5],
  ['sixes', 6],
];

const upperBonusThreshold = 63;

// Each tier is its own feat, so a 6-Sucker game earns every tier from 4 to 6.
// Fewer than 4 happens in half of all games, so it earns nothing.
const suckerCountFeats: [number, GameFeatKey][] = [
  [4, 'four_score'],
  [5, 'high_five'],
  [6, 'six_pack'],
  [7, 'lucky_seven'],
  [8, 'crazy_eights'],
];

// Turns in a row with a Sucker, counting the one being played. Each tier is its
// own feat, so a 4-turn run earns Back-to-Back, Three-Peat, and On a Roll.
const suckerStreakFeats: [number, GameFeatKey][] = [
  [2, 'back_to_back'],
  [3, 'three_peat'],
  [4, 'on_a_roll'],
  [5, 'five_alarm_fire'],
  [6, 'cant_stop'],
  [7, 'seventh_heaven'],
  [8, 'unstoppable'],
  [9, 'cloud_nine'],
  [10, 'perfect_ten'],
];

export const suckerSpreeFeats: [number, SuckerSpreeFeatKey][] = [
  [3, 'sucker_spree_3'],
  [4, 'sucker_spree_4'],
  [5, 'sucker_spree_5'],
  [6, 'sucker_spree_6'],
  [7, 'sucker_spree_7'],
  [8, 'sucker_spree_8'],
  [9, 'sucker_spree_9'],
  [10, 'sucker_spree_10'],
];

// How many earlier turns to read: enough for the top tier's streak. A longer
// streak counts as the top tier.
export const suckerSpreeLookback = suckerSpreeFeats[suckerSpreeFeats.length - 1][0] - 1;

export type SuckerSpreeAward = { featKey: SuckerSpreeFeatKey; earned_at: string; game_id: string };

// The Sucker Spree tiers a newly submitted Sucker turn earns. earlierTurns says
// whether each of the player's earlier kept turns rolled a Sucker, newest first,
// up to the lookback. streakBrokenAt is when their latest kept turn without a
// Sucker was submitted, so the Spree feats earned after it belong to this
// streak, however long it has run. A streak earns every tier it has reached and
// not yet earned, except one already in this game. A turn erased after later
// turns were played can join two streaks or lengthen one, so this catches up on
// tiers rather than only checking the newest.
export function suckerSpreeFeatsFor({
  awarded,
  earlierTurns,
  gameId,
  streakBrokenAt,
}: {
  awarded: SuckerSpreeAward[];
  earlierTurns: boolean[];
  gameId: string;
  streakBrokenAt: string | null;
}): SuckerSpreeFeatKey[] {
  let streak = 1;
  while (streak <= suckerSpreeLookback && earlierTurns[streak - 1]) streak += 1;
  const brokenAt = streakBrokenAt === null ? -Infinity : Date.parse(streakBrokenAt);
  const earned = new Set(
    awarded
      .filter((award) => award.game_id === gameId || Date.parse(award.earned_at) > brokenAt)
      .map((award) => award.featKey),
  );
  return suckerSpreeFeats.flatMap(([turns, key]) => (turns <= streak && !earned.has(key) ? [key] : []));
}

// Whether the player rolled a Sucker since their last submission or Mulligan,
// the same turn check Back-to-Back uses.
export function rolledSuckerThisTurn(actions: SuckerStatAction[], playerId: string) {
  let rolled = false;
  for (const action of actions) {
    if (action.actor_id !== playerId) continue;
    if (action.action_type === 'roll') {
      const dice = rolledDice(action.payload);
      if (dice && isSuckerRoll(dice)) rolled = true;
    } else if (
      action.action_type === 'score_category' ||
      action.action_type === 'scratch_category' ||
      action.action_type === 'mulligan'
    ) {
      rolled = false;
    }
  }
  return rolled;
}

// Feats settled the moment they happen, whatever the final score. The
// game-action function awards these mid-game; the rest wait for completion.
// Each one only ever turns on as more actions are replayed, so a later move
// cannot take one back.
export const instantFeatKeys: ReadonlySet<GameFeatKey> = new Set<GameFeatKey>([
  'one_inch_punch',
  'revenge_is_sweet',
  'counter_culture',
  'flurry',
  'thanks_i_needed_that',
  'backfire',
  'do_over',
  'shouldve_kept_it',
  'natural',
  'bought_it',
  'worth_every_penny',
  'whiff_city',
  'cant_miss_missed',
  'boomerang',
  'sucker_punched',
  'four_score',
  'high_five',
  'six_pack',
  'lucky_seven',
  'crazy_eights',
  'back_to_back',
  'three_peat',
  'on_a_roll',
  'five_alarm_fire',
  'cant_stop',
  'seventh_heaven',
  'unstoppable',
  'cloud_nine',
  'perfect_ten',
  'anything_you_can_do',
  'lightning_strikes_twice',
  'straight_out_the_gate',
  'four_on_the_floor',
  'daylight_robbery',
  'sucker_born_every_minute',
  'all_in_all_gone',
  'bought_a_goose_egg',
  'buyers_remorse',
  'scratch_fever',
  'wrong_box',
]);

// Every instant feat needs a punch, a turn ending, five of a kind, or a large
// straight or four of a kind on the first roll, so other moves can skip
// replaying the game. rollNumber is the roll's number since the turn started
// or was Mulliganed.
export function mayEarnInstantFeat(action: SuckerStatAction, rollNumber: number) {
  if (action.action_type !== 'roll') return action.action_type !== 'extra_roll';
  const dice = rolledDice(action.payload);
  if (!dice) return false;
  return isSuckerRoll(dice) || (rollNumber === 1 && (isLargeStraight(dice) || isFourOfAKind(dice)));
}

export function buildInstantPlayerFeats({
  actions,
  opponentId,
  playerId,
}: {
  actions: SuckerStatAction[];
  opponentId: string;
  playerId: string;
}): GameFeatKey[] {
  const feats = new Set([
    ...scanPunches(actions, playerId, opponentId),
    ...scanPlayerTurns(actions, playerId).feats,
    ...scanTurnHistory(actions, playerId, opponentId),
  ]);
  return featKeys.filter(
    (key): key is GameFeatKey => instantFeatKeys.has(key as GameFeatKey) && feats.has(key as GameFeatKey),
  );
}

export function buildCompletedPlayerFeats({
  actions,
  opponent,
  player,
  result,
  turns,
  winnerId,
}: {
  actions: SuckerStatAction[];
  opponent: Player;
  player: Player;
  result: ReturnType<typeof buildCompletedPlayerStats>;
  turns: SuckerStatTurn[];
  winnerId: string | null;
}): GameFeatKey[] {
  const feats = new Set<GameFeatKey>();
  const won = winnerId === player.id;
  const lost = winnerId === opponent.id;
  const margin = totalScore(player.scorecard) - totalScore(opponent.scorecard);

  scanPunches(actions, player.id, opponent.id).forEach((key) => feats.add(key));
  scanTurnHistory(actions, player.id, opponent.id).forEach((key) => feats.add(key));
  const play = scanPlayerTurns(actions, player.id, finalTurnScore(turns, player.id));
  play.feats.forEach((key) => feats.add(key));

  if ((player.suckerBonusCategories ?? []).length >= 2) feats.add('sucker_supreme');
  if (
    upperCategoryFaces.every(([category, face]) => {
      const score = player.scorecard[category] ?? 0;
      const baseScore = score >= extraSuckerBonusPoints ? score - extraSuckerBonusPoints : score;
      return baseScore >= face * 3;
    })
  ) {
    feats.add('upper_crust');
  }
  const upperBase = upperSectionBaseScore(player.scorecard);
  if (upperBase < upperBonusThreshold && upperBase >= upperBonusThreshold - 3) feats.add('so_close');
  const finalScore = totalScore(player.scorecard);
  if (finalScore >= 400) feats.add('club_400');
  if (finalScore >= 500) feats.add('club_500');
  if (finalScore < 100) feats.add('double_digits');
  if (winnerId === null) feats.add('dead_heat');

  const timeline = scoreTimeline(turns, player.id, opponent.id);
  const finalTurn = timeline.at(-1);

  if (won) {
    if (result.forced_rerolls >= 2) feats.add('iron_chin');
    if (result.sucker_tokens_spent === 0) feats.add('penny_pincher');
    if (result.sucker_tokens_spent >= bigSpendTokens) feats.add('high_roller');
    if (player.scorecard.sucker === 0) feats.add('deal_with_the_devil');
    if (result.comeback_win) feats.add('comeback_kid');
    if (result.buzzer_beater_win) feats.add('buzzer_beater');
    if (margin >= blowoutFeatMargin) feats.add('blowout');
    if (margin <= closeGameMargin) feats.add('photo_finish');
    if (result.sucker_punches_received - result.forced_rerolls >= 3) feats.add('rope_a_dope');
    const firstTurn = timeline.findIndex((entry) => entry.playerId === player.id);
    if (firstTurn >= 0 && timeline.slice(firstTurn).every((entry) => entry.leadAfter > 0)) feats.add('wire_to_wire');
    if (finalTurn?.playerId === player.id && finalTurn.leadBefore < 0) {
      feats.add('walk_off');
      if (play.finalTurnUsedLastRoll) feats.add('last_gasp');
    }
  }

  if (lost) {
    if (result.forced_rerolls >= 2) feats.add('glass_jaw');
    if (timeline.some((entry) => entry.leadAfter >= comebackPointMargin)) feats.add('choke_artist');
    if (finalTurn?.playerId === opponent.id && finalTurn.leadBefore > 0) feats.add('walked_off');
    if (-margin <= closeGameMargin) feats.add('heartbreaker');
    if (-margin >= blowoutFeatMargin) feats.add('blown_out');
    if (result.sucker_tokens_leftover >= bigLeftoverTokens) feats.add('died_rich');
    if (result.sucker_tokens_spent >= bigSpendTokens) feats.add('money_pit');
  }

  return featKeys.filter((key): key is GameFeatKey => feats.has(key as GameFeatKey));
}

// Defeats a Rage Quit hands the quitter, judged on the game as they left it.
// A quit earns no other per-game feats.
export function buildRageQuitDefeats({
  actions,
  opponent,
  player,
}: {
  actions: SuckerStatAction[];
  opponent: Player;
  player: Player;
}): GameFeatKey[] {
  const feats = new Set<GameFeatKey>();
  if (player.suckerTokens >= bigLeftoverTokens) feats.add('big_bang');
  if (totalScore(player.scorecard) > totalScore(opponent.scorecard)) feats.add('flipped_a_winner');

  // A Sucker Deal is a scratch, so it finishes a turn too.
  let finishedTurn = false;
  let awaitingReplay = false;
  for (const action of actions) {
    if (action.actor_id === player.id) {
      if (action.action_type === 'score_category' || action.action_type === 'scratch_category') {
        finishedTurn = true;
        awaitingReplay = false;
      }
    } else if (action.action_type === 'sucker_punch' && payloadValue(action.payload, 'landed') !== false) {
      awaitingReplay = true;
    }
  }
  if (!finishedTurn) feats.add('cold_feet');
  if (awaitingReplay) feats.add('cant_take_a_punch');

  return featKeys.filter((key): key is GameFeatKey => feats.has(key as GameFeatKey));
}

function scanPunches(actions: SuckerStatAction[], playerId: string, opponentId: string) {
  const feats = new Set<GameFeatKey>();
  let hits = 0;
  let misses = 0;
  let missAwaitingCounter = false;

  for (const action of actions) {
    if (action.action_type !== 'sucker_punch') continue;
    const landed = payloadValue(action.payload, 'landed') !== false;
    const isCounterPunch = payloadValue(action.payload, 'isCounterPunch') === true;

    if (action.actor_id === playerId) {
      if (landed) {
        hits += 1;
        if (payloadValue(action.payload, 'chanceDie') === 1) feats.add('one_inch_punch');
        if (payloadValue(action.payload, 'isRevengePunch') === true) feats.add('revenge_is_sweet');
        if (isCounterPunch && payloadValue(action.payload, 'tokenCost') === 1) feats.add('counter_culture');
      } else {
        misses += 1;
        missAwaitingCounter = true;
        if (payloadValue(action.payload, 'chanceDie') === 6) feats.add('cant_miss_missed');
      }
    } else if (action.actor_id === opponentId && isCounterPunch) {
      if (missAwaitingCounter && landed) feats.add('boomerang');
      missAwaitingCounter = false;
    }
  }

  if (hits >= 3) feats.add('flurry');
  if (misses >= 3) feats.add('whiff_city');
  return feats;
}

// Replays both players' turns. A Sucker counts once per run of rolls, and a run
// starts over at each submission and Mulligan, so rolling again with all five
// held does not count twice. A landed punch or a Mulligan of a submitted turn
// erases that turn; its replay is a new run, judged against the erased score.
// The Sucker box counts as filled while a kept turn holds it.
function scanTurnHistory(actions: SuckerStatAction[], playerId: string, opponentId: string) {
  const feats = new Set<GameFeatKey>();
  const newSide = () => ({
    dice: null as Dice | null,
    erased: null as { by: 'punch' | 'mulligan'; score: number | null; scoredSucker: boolean } | null,
    rolls: 0,
    runSucker: false,
    turnSucker: false,
    turns: [] as { category: unknown; score: number | null; scoredSucker: boolean; sucker: boolean }[],
  });
  const player = newSide();
  const opponent = newSide();
  let suckers = 0;
  let straights = 0;

  for (const action of actions) {
    const side = action.actor_id === playerId ? player : action.actor_id === opponentId ? opponent : null;
    if (!side) continue;

    switch (action.action_type) {
      case 'roll': {
        side.rolls += 1;
        side.dice = rolledDice(action.payload);
        if (!side.dice) break;
        const sucker = isSuckerRoll(side.dice);
        if (side === player) {
          if (side.rolls === 1 && isLargeStraight(side.dice)) {
            straights += 1;
            if (straights >= firstRollStraights) feats.add('straight_out_the_gate');
          }
          if (side.rolls === 1 && isFourOfAKind(side.dice)) feats.add('four_on_the_floor');
          if (sucker && !side.runSucker) {
            suckers += 1;
            for (const [count, key] of suckerCountFeats) if (suckers >= count) feats.add(key);
          }
          if (sucker) {
            let streak = 1;
            while (player.turns.at(-streak)?.sucker) streak += 1;
            for (const [count, key] of suckerStreakFeats) if (streak >= count) feats.add(key);
          }
          if (sucker && opponent.turns.at(-1)?.sucker) feats.add('anything_you_can_do');
          if (sucker && player.erased?.by === 'punch' && player.erased.scoredSucker) {
            feats.add('lightning_strikes_twice');
          }
        }
        if (sucker) {
          side.runSucker = true;
          side.turnSucker = true;
        }
        break;
      }
      case 'mulligan': {
        // A Mulligan in the response window discards the turn just submitted.
        const discarded = payloadValue(action.payload, 'turnId') ? side.turns.pop() : undefined;
        if (discarded) side.erased = { ...discarded, by: 'mulligan' };
        // Its rolls are discarded too. The Sucker count keeps them; turn checks do not.
        side.dice = null;
        side.rolls = 0;
        side.runSucker = false;
        side.turnSucker = false;
        break;
      }
      case 'score_category':
      case 'scratch_category': {
        const submitted = payloadValue(action.payload, 'score');
        const category = payloadValue(action.payload, 'category');
        // A Sucker scored or dealt away anywhere else, with 50 there for the taking.
        if (
          side === player &&
          side.dice !== null &&
          isSuckerRoll(side.dice) &&
          typeof category === 'string' &&
          category !== 'sucker' &&
          !side.turns.some((turn) => turn.category === 'sucker')
        ) {
          feats.add('wrong_box');
        }
        const score = typeof submitted === 'number' ? submitted : action.action_type === 'scratch_category' ? 0 : null;
        const erasedScore = side.erased?.score;
        if (typeof erasedScore === 'number' && score !== null) {
          const gain = score - erasedScore;
          if (side.erased?.by === 'mulligan') {
            if (side === player && gain >= doOverPoints) feats.add('do_over');
            if (side === player && gain < 0) feats.add('shouldve_kept_it');
          } else if (gain > 0) {
            feats.add(side === player ? 'thanks_i_needed_that' : 'backfire');
          }
        }
        side.turns.push({
          category,
          score,
          scoredSucker: action.action_type === 'score_category' && side.dice !== null && isSuckerRoll(side.dice),
          sucker: side.turnSucker,
        });
        side.dice = null;
        side.erased = null;
        side.rolls = 0;
        side.runSucker = false;
        side.turnSucker = false;
        break;
      }
      case 'sucker_punch': {
        if (payloadValue(action.payload, 'landed') === false) break;
        const targetId = payloadValue(action.payload, 'targetPlayerId');
        const target = targetId === playerId ? player : targetId === opponentId ? opponent : null;
        const punched = target && target !== side ? target.turns.pop() : undefined;
        if (!target || !punched) break;
        target.erased = { ...punched, by: 'punch' };
        const chanceDie = payloadValue(action.payload, 'chanceDie');
        if (punched.scoredSucker && typeof chanceDie === 'number' && chanceDie <= longShotPunchDie) {
          feats.add(target === player ? 'sucker_punched' : 'daylight_robbery');
        }
        break;
      }
      default:
        break;
    }
  }

  return feats;
}

// Replays a player's turns: rolls since the last score, scratch, Mulligan, or
// landed punch; Extra Rolls bought; Sucker chases; and the running token balance.
// Without a pending final score, the open turn is still being played, so its
// Sucker chase and spending stay unsettled.
function scanPlayerTurns(actions: SuckerStatAction[], playerId: string, pendingFinalScore?: number | null) {
  const feats = new Set<GameFeatKey>();
  const scratched = new Set<string>();
  let tokens = startingSuckerTokens;
  let rollsThisTurn = 0;
  let extraRollsThisTurn = 0;
  let spentThisTurn = 0;
  let turnOpen = false;
  let lastTurnUsedLastRoll = false;
  let suckerScratched = false;
  let chase = { emptied: false, extraRolls: 0, landed: false };

  // A Mulligan starts the dice over, so it settles any chase in progress.
  const settleChase = () => {
    if (chase.extraRolls >= suckerChaseExtraRolls) {
      if (chase.landed) feats.add('worth_every_penny');
      else feats.add('sucker_born_every_minute');
    }
    if (chase.extraRolls > 0 && chase.emptied && !chase.landed) feats.add('all_in_all_gone');
    chase = { emptied: false, extraRolls: 0, landed: false };
  };

  const endTurn = (score: number | null) => {
    if (spentThisTurn >= goodMoneyTokens && score === 0) feats.add('bought_a_goose_egg');
    lastTurnUsedLastRoll = rollsThisTurn > 0 && rollsThisTurn >= maxRollsPerTurn + extraRollsThisTurn;
    settleChase();
    spentThisTurn = 0;
    rollsThisTurn = 0;
    extraRollsThisTurn = 0;
    turnOpen = false;
  };

  for (const action of actions) {
    if (action.actor_id !== playerId) {
      if (
        action.action_type === 'sucker_punch' &&
        payloadValue(action.payload, 'targetPlayerId') === playerId &&
        payloadValue(action.payload, 'landed') !== false
      ) {
        rollsThisTurn = 0;
        extraRollsThisTurn = 0;
      }
      continue;
    }

    switch (action.action_type) {
      case 'roll': {
        turnOpen = true;
        rollsThisTurn += 1;
        const dice = payloadValue(action.payload, 'dice');
        if (Array.isArray(dice) && dice.length === 5 && dice.every((die) => die === dice[0])) {
          if (rollsThisTurn === 1) feats.add('natural');
          // Out of tokens and out of rolls: this is the roll the last token bought.
          if (extraRollsThisTurn > 0 && tokens <= 0 && rollsThisTurn >= maxRollsPerTurn + extraRollsThisTurn) {
            feats.add('bought_it');
          }
          if (chase.extraRolls > 0) chase.landed = true;
          if (suckerScratched) feats.add('buyers_remorse');
        }
        break;
      }
      case 'extra_roll':
        turnOpen = true;
        tokens -= suckerTokenCosts.extraRoll;
        spentThisTurn += suckerTokenCosts.extraRoll;
        extraRollsThisTurn += 1;
        if (payloadValue(action.payload, 'suckerHunt') === true) {
          chase.extraRolls += 1;
          if (tokens <= 0) chase.emptied = true;
        }
        break;
      case 'mulligan':
        turnOpen = true;
        tokens -= mulliganTokenCost(action.payload);
        spentThisTurn += mulliganTokenCost(action.payload);
        settleChase();
        rollsThisTurn = 0;
        extraRollsThisTurn = 0;
        break;
      case 'sucker_punch':
        tokens -= punchTokenCost(action.payload);
        break;
      case 'sucker_blocker':
        tokens -= suckerTokenCosts.suckerPunch;
        break;
      case 'scratch_category': {
        tokens += 1;
        const category = payloadValue(action.payload, 'category');
        if (typeof category === 'string') {
          scratched.add(category);
          if (category === 'sucker') suckerScratched = true;
        }
        endTurn(0);
        break;
      }
      case 'score_category': {
        const score = payloadValue(action.payload, 'score');
        endTurn(typeof score === 'number' ? score : null);
        break;
      }
      default:
        break;
    }
  }

  // Callers normally include the game-ending submission. If it is missing,
  // finish the open turn with the score from its turn row.
  if (turnOpen && pendingFinalScore !== undefined) endTurn(pendingFinalScore);
  if (scratched.size >= 6) feats.add('scratch_fever');

  return { feats, finalTurnUsedLastRoll: lastTurnUsedLastRoll };
}

// The score of the game-ending turn when this player took it. That turn's
// submission is not among the loaded actions, but its turn row is.
function finalTurnScore(turns: SuckerStatTurn[], playerId: string) {
  const finalTurn = getEffectiveStatTurns(turns).at(-1);
  return finalTurn?.player_id === playerId ? finalTurn.score : null;
}

// The player's lead before and after each scored turn, in turn order.
function scoreTimeline(turns: SuckerStatTurn[], playerId: string, opponentId: string) {
  const scorecards = { [playerId]: createEmptyScorecard(), [opponentId]: createEmptyScorecard() };
  const lead = () => totalScore(scorecards[playerId]) - totalScore(scorecards[opponentId]);

  return getEffectiveStatTurns(turns).flatMap((turn) => {
    const scorecard = scorecards[turn.player_id];
    if (!scorecard) return [];
    const leadBefore = lead();
    scorecard[toScoreCategory(turn.category)] = turn.score;
    return [{ leadAfter: lead(), leadBefore, playerId: turn.player_id }];
  });
}

function rolledDice(payload: unknown): Dice | null {
  const dice = payloadValue(payload, 'dice');
  return Array.isArray(dice) && dice.length === 5 && dice.every((die) => Number.isInteger(die) && die >= 1 && die <= 6)
    ? (dice as Dice)
    : null;
}

function isLargeStraight(dice: Dice) {
  return scoreCategory(dice, 'largeStraight') > 0;
}

// Exactly four alike; five alike is a Sucker.
function isFourOfAKind(dice: Dice) {
  return !isSuckerRoll(dice) && scoreCategory(dice, 'fourOfAKind') > 0;
}

function payloadValue(payload: unknown, key: string) {
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[key] : undefined;
}
