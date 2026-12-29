import type { RealtimeChannel } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { reportError } from '../monitoring/exceptionless';
import { withSessionTimeout } from './sessionRecovery';
import { supabase } from './supabase';

export type RealtimeStatus = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR';
type MessageListener = (event: string, payload: Record<string, unknown>) => void;
type StatusListener = (status: RealtimeStatus) => void;
type SharedTopic = {
  dispose: () => void;
  lastStatus: RealtimeStatus | null;
  messageListeners: Set<MessageListener>;
  statusListeners: Set<StatusListener>;
};

const openTopics = new Map<string, SharedTopic>();
const closingTopics = new Map<string, Promise<void>>();

// The database broadcasts to fixed topics (player:<id>, game:<id>), so every
// screen listening to one topic must share one channel: supabase.channel()
// hands back the existing channel for a topic, and a subscribed channel cannot
// take new callbacks. A topic being closed is reopened only after it is gone.
export function subscribeToPrivateTopic(
  topic: string,
  onMessage: MessageListener,
  onStatus?: StatusListener,
): () => void {
  const shared = openTopics.get(topic) ?? openTopic(topic);
  shared.messageListeners.add(onMessage);
  if (onStatus) {
    shared.statusListeners.add(onStatus);
    const lastStatus = shared.lastStatus;
    if (lastStatus) {
      queueMicrotask(() => {
        if (shared.lastStatus === lastStatus && shared.statusListeners.has(onStatus)) onStatus(lastStatus);
      });
    }
  }

  return () => {
    shared.messageListeners.delete(onMessage);
    if (onStatus) shared.statusListeners.delete(onStatus);
    if (shared.messageListeners.size > 0 || shared.statusListeners.size > 0) return;
    if (openTopics.get(topic) === shared) openTopics.delete(topic);
    shared.dispose();
  };
}

function openTopic(topic: string): SharedTopic {
  let stop: (() => void) | undefined;
  const shared: SharedTopic = {
    dispose: () => {
      subscription?.remove();
      stop?.();
    },
    lastStatus: null,
    messageListeners: new Set(),
    statusListeners: new Set(),
  };
  openTopics.set(topic, shared);

  // Native sockets can be stale after suspension. Keep the listeners and
  // rejoin on resume so SUBSCRIBED reloads missed state. Hidden web tabs
  // still need live badge updates.
  const subscription =
    Platform.OS === 'web'
      ? null
      : AppState.addEventListener('change', (state) => {
          if (state === 'background') {
            stop?.();
            stop = undefined;
            notify(shared, 'CLOSED');
          } else if (state === 'active') {
            stop ??= connect(topic, shared);
          }
        });
  if (!subscription || AppState.currentState !== 'background') stop = connect(topic, shared);
  return shared;
}

function notify(shared: SharedTopic, status: RealtimeStatus) {
  shared.lastStatus = status;
  for (const listener of [...shared.statusListeners]) listener(status);
}

// Without a token, setAuth asks Supabase for the current session. Share
// that lookup across the game and player channels on resume.
let syncingAuth: Promise<void> | undefined;
function syncAuth() {
  syncingAuth ??= withSessionTimeout(supabase.realtime.setAuth()).finally(() => {
    syncingAuth = undefined;
  });
  return syncingAuth;
}

function connect(topic: string, shared: SharedTopic) {
  let stopped = false;
  let channel: RealtimeChannel | undefined;
  let reportTimer: ReturnType<typeof setTimeout> | undefined;
  const operation = topic.startsWith('player:') ? 'Realtime game list subscription' : 'Realtime game subscription';

  function report(status: RealtimeStatus, error: unknown) {
    void reportError(error, { Operation: operation, RealtimeStatus: status }, { throttleMs: 10 * 60_000 });
  }

  function statusChanged(status: RealtimeStatus, error?: Error) {
    if (stopped) return;
    notify(shared, status);
    if (status === 'SUBSCRIBED') {
      clearTimeout(reportTimer);
      reportTimer = undefined;
      return;
    }
    const failure =
      error ??
      new Error(status === 'TIMED_OUT' ? 'Realtime subscription timed out' : `Realtime subscription ${status}`);
    const expired = /token has expired/i.test(failure.message);
    const transient =
      status === 'TIMED_OUT' || expired || /transport failure|socket closed|heartbeat timeout/i.test(failure.message);
    if (!transient) {
      report(status, failure);
      return;
    }
    // Polling starts immediately. Give the SDK's automatic rejoin time to
    // succeed, without extending the deadline on every retry.
    if (expired)
      void syncAuth().catch(() => {
        // The same deadline covers a failed token lookup and the SDK's retry.
      });
    reportTimer ??= setTimeout(() => report(status, failure), 15_000);
  }

  async function join() {
    await closingTopics.get(topic);
    if (stopped) return;
    if (Platform.OS !== 'web') {
      // An offline auth lookup must not prevent the SDK from retrying.
      await syncAuth().catch((cause) => statusChanged('TIMED_OUT', cause));
      if (stopped) return;
    }
    channel = supabase
      .channel(topic, { config: { private: true } })
      .on('broadcast', { event: '*' }, (message) => {
        if (stopped) return;
        const payload = (message.payload ?? {}) as Record<string, unknown>;
        for (const listener of [...shared.messageListeners]) listener(message.event, payload);
      })
      .subscribe(statusChanged);
  }

  void join().catch((error) => statusChanged('CHANNEL_ERROR', error));
  return () => {
    stopped = true;
    clearTimeout(reportTimer);
    if (channel) closeChannel(topic, channel);
  };
}

function closeChannel(topic: string, channel: RealtimeChannel) {
  const closing = supabase
    .removeChannel(channel)
    .catch(() => undefined)
    .then(() => {
      // A timed-out unsubscribe leaves the channel listed, and the next
      // supabase.channel() call for this topic would return it.
      if (supabase.realtime.channels.includes(channel)) {
        channel.teardown();
        supabase.realtime.channels = supabase.realtime.channels.filter((candidate) => candidate !== channel);
      }
    })
    .finally(() => {
      if (closingTopics.get(topic) === closing) closingTopics.delete(topic);
    });
  closingTopics.set(topic, closing);
}
