// Rage Quit ends a game by forfeit. It never helps the quitter: the opponent
// wins, and the quitter is publicly salted for a day, one shaker per quit.

// The player who got quit on may send one of these. The quitter gets no say.
//
// Each group lists the facts that must all be true before its lines are dealt.
// "They" is the quitter, who reads the line. src/game/lineFacts.ts works the
// facts out from the game as they left it. Keep lines to 24 characters, so two
// fit side by side, and never remove an id: old games still show it. The tone
// rules in shared/taunts.ts apply here too.
export type RageQuitReplyFact =
  | 'they-were-ahead'
  // Behind by 60 or more.
  | 'they-were-way-behind'
  // 5 or more tokens unspent, or none.
  | 'they-had-tokens'
  | 'they-were-broke'
  // Neither player got past their first box, and the quitter filled none.
  | 'they-barely-started'
  // At most two boxes to go.
  | 'they-were-nearly-done';

type LineGroup = { when: readonly RageQuitReplyFact[]; lines: Readonly<Record<string, string>> };

const replyGroups = [
  {
    when: [],
    lines: {
      'bye-sucker': 'Bye, Sucker!',
      'need-tissue': 'Need a tissue?',
      'taste-salt': 'I can taste the salt.',
      crybaby: 'Crybaby.',
      chicken: 'Bawk bawk bawk.',
      'cry-in-car': 'Go cry in the car.',
      'something-i-did': 'Was it something I did?',
      'pick-up-your-dice': 'Pick up your dice.',
      'needs-a-nap': 'Somebody needs a nap.',
      'use-your-words': 'Use your words.',
      'so-mature': 'Even the dice gasped.',
      'thanks-for-the-win': "I win! Where'd you go?",
      'hug-it-out': 'Hug it out?',
      'table-had-a-family': 'That table had a family.',
      'dice-hurt-you': 'Did the dice hurt you?',
      'ten-out-of-ten-tantrum': '10/10 tantrum.',
      'tables-fault': 'Sure. Blame the table.',
      'rage-suits-you': 'You dropped your pride.',
      'dont-slam-the-door': "Don't slam the door.",
      'and-stay-out': 'And stay out!',
      'flip-it-back': 'Flip it back, please.',
      'dramatic-loved-it': 'Dramatic. I loved it.',
      'your-loss-literally': 'Your loss. Literally.',
      'nice-throw': 'Nice throw, though.',
      'breathe-in-out-lose': 'Breathe. In. Out. Lose.',
      'big-feelings': 'Big feelings, huh?',
      'want-your-blankie': 'Want your blankie?',
    },
  },
  {
    when: ['they-were-ahead'],
    lines: {
      'you-were-winning': 'You were WINNING.',
      'lost-to-yourself': 'You lost to yourself.',
    },
  },
  {
    when: ['they-were-way-behind'],
    lines: {
      'id-quit-too': "I'd quit too.",
      'saw-the-score': 'You saw the score, huh?',
      'mercy-accepted': 'Surrender accepted.',
    },
  },
  {
    when: ['they-had-tokens'],
    lines: {
      'left-tokens-behind': 'You left your tokens.',
      'tokens-cant-buy-calm': "Tokens can't buy calm.",
    },
  },
  {
    when: ['they-were-broke'],
    lines: {
      'no-tokens-no-chill': 'No tokens. No chill.',
      'broke-then-broke-it': 'Broke, then broke it.',
    },
  },
  {
    when: ['they-barely-started'],
    lines: {
      'didnt-even-play': "I hadn't even sat down!",
      'cold-feet-socks': 'Cold feet? Buy socks.',
      'quit-on-turn-one': 'Quit on turn one. Wow.',
    },
  },
  {
    when: ['they-were-nearly-done'],
    lines: {
      'almost-done': 'Quit at the finish line?',
      'missed-the-ending': 'You missed the ending.',
    },
  },
] as const satisfies readonly LineGroup[];

type KeysOf<Lines> = Lines extends unknown ? keyof Lines : never;

export type RageQuitReplyId = KeysOf<(typeof replyGroups)[number]['lines']>;
export type RageQuitReply = { id: RageQuitReplyId; text: string; when: readonly RageQuitReplyFact[] };

export const rageQuitReplies: readonly RageQuitReply[] = (replyGroups as readonly LineGroup[]).flatMap(
  ({ lines, when }) => Object.entries(lines).map(([id, text]) => ({ id: id as RageQuitReplyId, text, when })),
);

export const rageQuitSaltDurationMs = 24 * 60 * 60 * 1_000;

export function isRageQuitReplyId(value: unknown): value is RageQuitReplyId {
  return typeof value === 'string' && rageQuitReplies.some((reply) => reply.id === value);
}

// Stored ids may come from a newer release; fall back instead of failing.
export function getRageQuitReplyText(id: string) {
  return rageQuitReplies.find((reply) => reply.id === id)?.text ?? 'Bye, Sucker!';
}

// Shakers shown at most, however many quits the day holds.
export const maxSaltLevel = 3;

export function isSaltyAt(rageQuitAt: string | null | undefined, now: number) {
  if (!rageQuitAt) return false;
  const quitAt = new Date(rageQuitAt).getTime();
  return Number.isFinite(quitAt) && now - quitAt < rageQuitSaltDurationMs;
}

// One shaker per rage quit in the last 24 hours, up to maxSaltLevel. Each
// shaker wears off a day after its own quit.
export function getSaltLevel(rageQuitTimes: readonly string[], now: number) {
  return Math.min(maxSaltLevel, rageQuitTimes.filter((quitAt) => isSaltyAt(quitAt, now)).length);
}
