import { partingShotLines, type PartingShotFact, type PartingShotLine } from '../../shared/partingShots';
import { rageQuitReplies, type RageQuitReply, type RageQuitReplyFact } from '../../shared/rageQuit';
import { taunts, type Taunt, type TauntFact } from '../../shared/taunts';

type CannedLine<Fact extends string> = { id: string; text: string; when: readonly Fact[] };

export type DealOptions = {
  random?: () => number;
  // Line ids this player was offered before, oldest first.
  recent?: readonly string[];
};

export const partingShotHandSize = 4;
export const tauntHandSize = 6;
export const rageQuitReplyHandSize = 6;

// Facts too common to make a line feel written for the moment. A line needing
// nothing else is a general one.
const commonPartingShotFacts: readonly PartingShotFact[] = ['won', 'lost', 'tied'];
const commonTauntFacts: readonly TauntFact[] = [
  'their-move',
  'punched',
  'good-play',
  'good-score',
  'so-so-score',
  'i-have-turns-left',
  'they-have-turns-left',
];

// An answer to what the opponent said beats a line about the game.
const answerFacts: readonly PartingShotFact[] = [
  'they-said:excuse',
  'they-said:foul',
  'they-said:luck',
  'they-said:rematch',
  'they-said:threat',
  'replying',
];

// Nothing hurts like losing a Sucker, and then what they said about it.
const punchReplyFirstFacts: readonly TauntFact[] = ['lost-a-sucker', 'they-gloated'];

export function dealPartingShots(facts: ReadonlySet<PartingShotFact>, options?: DealOptions): PartingShotLine[] {
  return dealLines(partingShotLines, facts, partingShotHandSize, commonPartingShotFacts, answerFacts, options);
}

export function dealTaunts(facts: ReadonlySet<TauntFact>, options?: DealOptions): Taunt[] {
  // A punched player is there to answer the punch, not to trash talk in general.
  const lines = facts.has('punched') ? taunts.filter((line) => line.when.includes('punched')) : taunts;
  return dealLines(lines, facts, tauntHandSize, commonTauntFacts, punchReplyFirstFacts, options);
}

export function dealRageQuitReplies(facts: ReadonlySet<RageQuitReplyFact>, options?: DealOptions): RageQuitReply[] {
  return dealLines(rageQuitReplies, facts, rageQuitReplyHandSize, [], [], options);
}

// A line about the moment sits out this many hands after it is offered. Some
// moments last all game and have few lines, which would otherwise fill every hand.
const handsBeforeRepeat = 10;

// A random hand of lines whose facts are all true. Up to half are about this
// very moment, each a different side of it where possible, and the rest are
// general. Lines not offered lately come first.
function dealLines<Fact extends string, Line extends CannedLine<Fact>>(
  lines: readonly Line[],
  facts: ReadonlySet<Fact>,
  size: number,
  commonFacts: readonly Fact[],
  firstFacts: readonly Fact[],
  { random = Math.random, recent = [] }: DealOptions = {},
): Line[] {
  const lastOffered = new Map(recent.map((id, index) => [id, index]));
  const age = (line: Line) => lastOffered.get(line.id) ?? -1;
  const deck = shuffle(
    lines.filter((line) => line.when.every((fact) => facts.has(fact))),
    random,
  ).sort((left, right) => age(left) - age(right));

  const topicOf = (line: Line) => line.when.filter((fact) => !commonFacts.includes(fact)).join();
  const general = deck.filter((line) => !topicOf(line));
  const special = deck.filter((line) => topicOf(line));
  const first = firstFacts.flatMap((fact) => special.find((line) => line.when.includes(fact)) ?? [])[0];

  const resting = new Set(recent.slice(-size * handsBeforeRepeat));
  const rested = special.filter((line) => !resting.has(line.id));
  const topics = new Set<string>();
  const onePerTopic = (first ? [first, ...rested] : rested).filter((line) => {
    const isNew = !topics.has(topicOf(line));
    topics.add(topicOf(line));
    return isNew;
  });
  const aboutNow = [...new Set([...onePerTopic, ...rested])].slice(0, Math.floor(size / 2));

  return [...new Set([...aboutNow, ...general.slice(0, size - aboutNow.length), ...special])].slice(0, size);
}

// Fisher-Yates.
function shuffle<Item>(items: Item[], random: () => number): Item[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}
