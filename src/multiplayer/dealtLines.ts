import AsyncStorage from '@react-native-async-storage/async-storage';
import { reportError } from '../monitoring/exceptionless';

// The canned lines this device was offered lately, oldest first, so each new
// hand starts with ones it hasn't. Games run for days, so it outlives the app.
const storageKey = 'sucker:dealt-lines:v1';
const maxRemembered = 400;

let dealt: string[] = [];
let loading: Promise<void> | null = null;

// Call before the first deal. A deal that comes sooner only risks a repeat.
export function loadDealtLines() {
  loading ??= AsyncStorage.getItem(storageKey)
    .then((raw) => {
      const stored: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(stored)) dealt = keepLatest([...stored.filter((id) => typeof id === 'string'), ...dealt]);
    })
    .catch((error: unknown) => void reportError(error, { Operation: 'Load dealt lines' }));
  return loading;
}

export function dealAndRemember<Line extends { id: string }>(
  deal: (options: { recent: readonly string[] }) => Line[],
): Line[] {
  const hand = deal({ recent: dealt });
  dealt = keepLatest([...dealt, ...hand.map((line) => line.id)]);
  void AsyncStorage.setItem(storageKey, JSON.stringify(dealt)).catch(
    (error: unknown) => void reportError(error, { Operation: 'Save dealt lines' }),
  );
  return hand;
}

function keepLatest(ids: string[]) {
  return [...new Set(ids.reverse())].slice(0, maxRemembered).reverse();
}
