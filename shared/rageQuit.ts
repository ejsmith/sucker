// Rage Quit ends a game by forfeit. It never helps the quitter: the opponent
// wins, and the quitter is publicly salted for a day, one shaker per quit.

// The player who got quit on may send one of these. The quitter gets no say.
export const rageQuitReplies = [
  { id: 'bye-sucker', text: 'Bye, Sucker!' },
  { id: 'need-tissue', text: 'Need a tissue?' },
  { id: 'taste-salt', text: 'I can taste the salt.' },
  { id: 'crybaby', text: 'Crybaby.' },
  { id: 'chicken', text: 'Bawk bawk bawk.' },
  { id: 'cry-in-car', text: 'Go cry in the car.' },
] as const;

export type RageQuitReplyId = (typeof rageQuitReplies)[number]['id'];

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
