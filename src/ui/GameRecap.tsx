import { useEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { useIsFocused, useNavigation } from 'expo-router';
import { BackHandler, Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { categoryLabels, suckerTokenCosts, type PartingShot, type Player } from '../game';
import type { PlayerGameRecap, ScoredBox } from '../../shared/gameRecap';
import {
  getPartingShotText,
  hasOpponentSpoken,
  type PartingShotLine,
  type PartingShotLineId,
} from '../../shared/partingShots';
import type { TrashTalkEntry } from '../game/trashTalk';
import { getRecapHighlights } from '../game/recapHighlights';
import { describeTurnSpend } from '../game/turnSpend';
import type { PlayerRecapResult, RecapFeat, RemoteGameRecap } from '../multiplayer/gameRecap';
import { focusAccessibilityTarget, type AccessibilityTargetRef } from './accessibilityFocus';
import { BackChevronIcon } from './ControlIcon';
import { Pressable } from './Pressable';

const suckerTokenImage = require('../../assets/sucker-token.png');

const maxFontSizeMultiplier = 1.2;
const black = 'Inter_900Black';
const extraBold = 'Inter_800ExtraBold';
type Unit = (value: number) => number;

// Small print scales with the screen but never below its design size, so it
// stays readable on the smallest phones.
function small(unit: Unit, size: number) {
  return Math.max(size, unit(size));
}

// The recap page and the trash-talk sheet draw over the Game Over panel, so the
// Android back button and the web Escape key close them instead of the game, and
// the iOS back swipe can't leave the game from under them. A game opened on top
// of this one (from a notification) keeps its own back button and keys.
function useDismissOnBack(onClose: () => void, canDismiss = true) {
  const isFocused = useIsFocused();
  const navigation = useNavigation();
  const enabled = canDismiss && isFocused;
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!enabled) return;
    if (Platform.OS === 'web') {
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') close.current();
      };
      document.addEventListener('keydown', onKeyDown);
      return () => document.removeEventListener('keydown', onKeyDown);
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => subscription.remove();
  }, [enabled]);
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: false });
    return () => navigation.setOptions({ gestureEnabled: true });
  }, [navigation]);
}

// On the web, keep keyboard focus inside an open overlay. Tabbing out of either
// end, or a click on something behind it, brings focus back inside.
function useWebFocusTrap(ref: RefObject<View | null>, enabled = true) {
  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled || typeof document === 'undefined') return;
    const keepFocusInside = (event: FocusEvent) => {
      const container = ref.current as unknown as HTMLElement | null;
      const target = event.target as Node | null;
      if (!container || !target || container.contains(target)) return;
      const focusable = [
        ...container.querySelectorAll<HTMLElement>('[tabindex]:not([tabindex="-1"]), button, [href], input'),
      ].filter((node) => !node.hasAttribute('disabled') && node.getAttribute('aria-disabled') !== 'true');
      const cameFromBefore = Boolean(container.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_PRECEDING);
      (cameFromBefore ? focusable.at(-1) : focusable[0])?.focus();
    };
    document.addEventListener('focusin', keepFocusInside);
    return () => document.removeEventListener('focusin', keepFocusInside);
  }, [enabled, ref]);
}

// "▲ 20 · 1220" under a Game Over score.
// How a player's rating moved, read aloud, or null without a rating change.
export function describeRatingChange(result: PlayerRecapResult | null | undefined) {
  if (result?.ratingBefore == null || result.ratingAfter == null) return null;
  const after = Math.round(result.ratingAfter);
  const change = after - Math.round(result.ratingBefore);
  return change === 0
    ? `Rating unchanged at ${after}`
    : `Rating ${change > 0 ? 'up' : 'down'} ${Math.abs(change)} to ${after}`;
}

// Until the recap loads (result undefined), an empty badge holds the line so
// the Game Over buttons don't move when it arrives. Null means it loaded with
// no rating change to show.
export function RatingChange({ result, unit }: { result: PlayerRecapResult | null | undefined; unit: Unit }) {
  if (result === undefined) {
    return (
      <Text
        accessibilityElementsHidden
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[
          styles.rating,
          styles.placeholder,
          { borderRadius: unit(8), fontSize: small(unit, 11), paddingHorizontal: unit(6), paddingVertical: unit(1) },
        ]}
      >
        ▲ 0 · 0
      </Text>
    );
  }
  if (result?.ratingBefore == null || result.ratingAfter == null) return null;
  const after = Math.round(result.ratingAfter);
  const change = after - Math.round(result.ratingBefore);
  const up = change >= 0;
  const symbol = change > 0 ? '▲' : change < 0 ? '▼' : '±';

  return (
    <Text
      accessibilityLabel={describeRatingChange(result) ?? undefined}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      numberOfLines={1}
      style={[
        styles.rating,
        up ? styles.ratingUp : styles.ratingDown,
        { borderRadius: unit(8), fontSize: small(unit, 11), paddingHorizontal: unit(6), paddingVertical: unit(1) },
      ]}
      testID="game-over-rating"
    >
      {symbol} {Math.abs(change)} · {after}
    </Text>
  );
}

function FeatBadge({ size, tone }: { size: number; tone: RecapFeat['tone'] }) {
  return (
    <View
      style={[
        styles.badge,
        tone === 'feat' ? styles.badgeFeat : styles.badgeDefeat,
        { borderRadius: size / 2, height: size, width: size },
      ]}
    >
      <Text
        allowFontScaling={false}
        style={[styles.badgeText, tone === 'defeat' && styles.badgeTextDefeat, { fontSize: size * 0.55 }]}
      >
        {tone === 'feat' ? '★' : '✕'}
      </Text>
    </View>
  );
}

// The Game Over panel's short list: the three best things that happened, with
// the rest one tap away in the recap.
export function GameOverHighlights({
  home,
  maxShown,
  onOpenRecap,
  onRetry,
  opponent,
  recap,
  recapFailed,
  unit,
}: {
  home: Player;
  maxShown: number;
  onOpenRecap: () => void;
  onRetry: () => void;
  opponent: Player;
  recap: RemoteGameRecap | null;
  recapFailed: boolean;
  unit: Unit;
}) {
  const highlights = recap ? getRecapHighlights(recap, home, opponent, maxShown) : [];
  const shown = highlights.slice(0, maxShown);
  const hidden = highlights.length - shown.length;
  // Room for a typical full list (each row a name and one line) and the "more"
  // link, kept from the start so the Game Over buttons barely move when the
  // recap arrives. Reserving for every row wrapping left a visible gap.
  const reservedHeight = maxShown * (small(unit, 16) + small(unit, 14) + unit(6)) + small(unit, 16);

  return (
    <View style={[styles.highlights, { gap: unit(6) }]} testID="game-recap-highlights">
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.label, { fontSize: small(unit, 11) }]}
      >
        HIGHLIGHTS
      </Text>
      <View style={{ gap: unit(6), minHeight: reservedHeight }}>
        {recapFailed ? (
          <Pressable
            accessibilityLabel="The recap got lost in the mail. Try again."
            accessibilityRole="button"
            hitSlop={unit(10)}
            onPress={onRetry}
            style={({ pressed }) => [styles.webHitArea, pressed && styles.pressed]}
            testID="game-recap-failed"
          >
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.quiet, { fontSize: small(unit, 12) }]}>
              The recap got lost in the mail. <Text style={styles.retryText}>Try again</Text>
            </Text>
          </Pressable>
        ) : !recap ? (
          <Text
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            style={[styles.quiet, { fontSize: small(unit, 12) }]}
            testID="game-recap-loading"
          >
            Tallying the damage…
          </Text>
        ) : shown.length === 0 ? (
          <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.quiet, { fontSize: small(unit, 12) }]}>
            Nothing to brag about. Nothing to hide.
          </Text>
        ) : (
          shown.map((highlight) => (
            <View
              accessibilityLabel={`${highlight.owner}, ${highlight.tone === 'feat' ? 'feat' : 'defeat'}: ${highlight.name}. ${highlight.description}`}
              accessible
              key={`${highlight.ownerId}-${highlight.key}`}
              style={[styles.highlightRow, { gap: unit(8) }]}
              testID={`game-recap-highlight-${highlight.key}`}
            >
              <FeatBadge size={unit(24)} tone={highlight.tone} />
              <View style={styles.highlightText}>
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  numberOfLines={1}
                  style={[
                    styles.highlightName,
                    highlight.tone === 'defeat' && styles.defeatText,
                    { fontSize: small(unit, 13), lineHeight: small(unit, 16) },
                  ]}
                >
                  {highlight.name}
                </Text>
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  numberOfLines={2}
                  style={[styles.highlightDescription, { fontSize: small(unit, 11), lineHeight: small(unit, 14) }]}
                >
                  <Text style={styles.highlightOwner}>{highlight.owner}</Text> · {highlight.description}
                </Text>
              </View>
            </View>
          ))
        )}
        {hidden > 0 && (
          <Pressable
            accessibilityLabel={`${hidden} more in the recap`}
            accessibilityRole="button"
            hitSlop={{ bottom: 14, left: 14, right: 14, top: 14 }}
            onPress={onOpenRecap}
            style={({ pressed }) => [styles.moreLink, styles.webHitArea, pressed && styles.pressed]}
            testID="game-recap-more"
          >
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[styles.moreText, { fontSize: small(unit, 12) }]}
            >
              +{hidden} more in the recap ›
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function ShotBubble({ by, mine, shot, unit }: { by: string; mine: boolean; shot: PartingShot; unit: Unit }) {
  return <TalkBubble by={by} mine={mine} text={getPartingShotText(shot.lineId)} unit={unit} />;
}

// One thing a player said. The home player's lines sit on the right.
function TalkBubble({
  by,
  mine,
  note,
  text,
  unit,
}: {
  by: string;
  mine: boolean;
  note?: string | null;
  text: string;
  unit: Unit;
}) {
  return (
    <View
      accessibilityLabel={`${by} said: ${text}${note ? `. ${note}` : ''}`}
      accessible
      role="group"
      style={[
        styles.bubble,
        mine ? styles.bubbleMine : styles.bubbleTheirs,
        { borderRadius: unit(12), paddingHorizontal: unit(10), paddingVertical: unit(5) },
      ]}
    >
      <Text
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        numberOfLines={1}
        style={[styles.bubbleBy, { fontSize: small(unit, 10) }]}
      >
        {by}
      </Text>
      <Text
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.bubbleText, { fontSize: Math.max(13, unit(14)), lineHeight: Math.max(17, unit(18)) }]}
      >
        {text}
      </Text>
    </View>
  );
}

// Everything said during a game, oldest first, with when each line landed.
export function TrashTalkLog({
  entries,
  home,
  homeName,
  opponentName,
  unit,
}: {
  entries: TrashTalkEntry[];
  home: Player;
  // "You" when the viewer played this game.
  homeName: string;
  opponentName: string;
  unit: Unit;
}) {
  if (entries.length === 0) {
    return (
      <Text
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.quiet, { fontSize: small(unit, 12) }]}
        testID="trash-talk-empty"
      >
        Not a word. Strictly business.
      </Text>
    );
  }

  return (
    <View style={{ gap: unit(10) }} testID="trash-talk">
      {entries.map((entry) => {
        if (entry.kind === 'event') {
          return (
            <Text
              key={entry.key}
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[styles.talkEvent, { fontSize: small(unit, 12) }]}
            >
              {entry.text}
            </Text>
          );
        }
        const mine = entry.playerId === home.id;
        return (
          <View key={entry.key} style={[mine ? styles.talkLineMine : styles.talkLineTheirs, { gap: unit(3) }]}>
            {entry.note ? (
              <Text
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                numberOfLines={1}
                style={[styles.talkNote, mine && styles.textRight, { fontSize: small(unit, 10) }]}
              >
                {entry.note}
              </Text>
            ) : null}
            <TalkBubble by={mine ? homeName : opponentName} mine={mine} text={entry.text} unit={unit} />
          </View>
        );
      })}
    </View>
  );
}

// Both players' last words, in the order said, and the way to add yours.
export function LastWord({
  buttonRef,
  canSend,
  home,
  onOpenSheet,
  opponentName,
  pending,
  sectionRef,
  shots,
  unit,
}: {
  buttonRef: Ref<AccessibilityTargetRef>;
  canSend: boolean;
  home: Player;
  onOpenSheet: () => void;
  opponentName: string;
  // The server hasn't confirmed the game is over yet, so the button can't
  // show; its space is held so nothing moves when it does.
  pending: boolean;
  sectionRef: Ref<AccessibilityTargetRef>;
  shots: PartingShot[];
  unit: Unit;
}) {
  if (shots.length === 0 && !canSend) {
    return pending ? (
      <View
        accessibilityElementsHidden
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.lastWord, { gap: unit(6) }]}
      >
        <Text
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={[styles.label, styles.placeholder, { fontSize: small(unit, 11) }]}
        >
          LAST WORDS
        </Text>
        <View style={{ minHeight: Math.max(44, unit(40)) }} />
      </View>
    ) : null;
  }
  const opponentSpoke = hasOpponentSpoken(shots, home.id);
  const action = opponentSpoke ? 'Fire back' : 'Say your last word';

  return (
    <View style={[styles.lastWord, { gap: unit(6) }]} testID="parting-shots">
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        ref={sectionRef}
        style={[styles.label, { fontSize: small(unit, 11) }]}
      >
        LAST WORDS
      </Text>
      {shots.map((shot) => {
        const mine = shot.playerId === home.id;
        return <ShotBubble by={mine ? 'You' : opponentName} key={shot.playerId} mine={mine} shot={shot} unit={unit} />;
      })}
      {canSend ? (
        <Pressable
          accessibilityLabel={opponentSpoke ? `Fire back at ${opponentName}` : action}
          accessibilityRole="button"
          onPress={onOpenSheet}
          ref={buttonRef}
          style={({ pressed }) => [
            styles.talkButton,
            { borderRadius: unit(10), minHeight: Math.max(44, unit(40)) },
            pressed && styles.pressed,
          ]}
          testID="parting-shot-open"
        >
          <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.talkButtonText, { fontSize: unit(15) }]}>
            💬 {action}
          </Text>
        </Pressable>
      ) : (
        !opponentSpoke && (
          <Text
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            numberOfLines={2}
            style={[styles.quiet, { fontSize: small(unit, 11) }]}
            testID="parting-shot-waiting"
          >
            We&apos;ll ping you if {opponentName} fires back.
          </Text>
        )
      )}
    </View>
  );
}

// Picking a line happens in its own sheet, under what the other player said.
// Pick, then Send, because there is no undo.
export function PartingShotSheet({
  failed,
  home,
  isQueued,
  isSending,
  lines,
  onClose,
  onSend,
  opponentName,
  shots,
  unit,
}: {
  failed: boolean;
  home: Player;
  // The connection dropped mid-send; the app keeps retrying the line.
  isQueued: boolean;
  isSending: boolean;
  lines: readonly PartingShotLine[];
  onClose: () => void;
  onSend: (lineId: PartingShotLineId) => void;
  opponentName: string;
  shots: PartingShot[];
  unit: Unit;
}) {
  const [selected, setSelected] = useState<PartingShotLineId | null>(null);
  // The line can't be taken back or changed once it is on its way.
  const isLocked = isSending || isQueued;
  const opponentShot = shots.find((shot) => shot.playerId !== home.id);
  const titleRef = useRef<AccessibilityTargetRef | null>(null);
  const cancelRef = useRef<AccessibilityTargetRef | null>(null);
  useDismissOnBack(onClose);
  useEffect(() => {
    // A web title can't take focus, so start on Cancel there.
    const frame = requestAnimationFrame(() =>
      focusAccessibilityTarget(Platform.OS === 'web' ? cancelRef.current : titleRef.current),
    );
    return () => cancelAnimationFrame(frame);
  }, []);
  const title = opponentShot ? 'Fire back' : 'Your last word';
  const sheetRef = useRef<View | null>(null);
  useWebFocusTrap(sheetRef);

  return (
    <View style={styles.sheetHost} testID="parting-shot-sheet-host">
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        onPress={onClose}
        style={styles.scrim}
        tabIndex={-1}
        testID="parting-shot-scrim"
      />
      <View
        accessibilityLabel={title}
        accessibilityViewIsModal
        aria-modal
        onAccessibilityEscape={onClose}
        ref={sheetRef}
        role="dialog"
        style={[
          styles.sheet,
          {
            borderTopLeftRadius: unit(18),
            borderTopRightRadius: unit(18),
            gap: unit(8),
            paddingBottom: unit(16),
            paddingHorizontal: unit(14),
            paddingTop: unit(10),
          },
        ]}
        testID="parting-shot-sheet"
      >
        <View style={[styles.grabber, { borderRadius: unit(2), height: unit(4), width: unit(40) }]} />
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          ref={titleRef}
          style={[styles.sheetTitle, { fontSize: unit(22), lineHeight: unit(26) }]}
        >
          {title}
        </Text>
        <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.quiet, { fontSize: small(unit, 12) }]}>
          One shot. No take-backs.
        </Text>
        {opponentShot && <ShotBubble by={opponentName} mine={false} shot={opponentShot} unit={unit} />}
        <View accessibilityLabel="Lines" accessibilityRole="radiogroup" style={{ gap: unit(6) }}>
          {lines.map((line) => {
            const isSelected = selected === line.id;
            return (
              <Pressable
                accessibilityLabel={line.text}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected, disabled: isLocked }}
                aria-checked={isSelected}
                disabled={isLocked}
                key={line.id}
                onPress={() => setSelected(line.id)}
                style={({ pressed }) => [
                  styles.option,
                  isSelected && styles.optionSelected,
                  {
                    borderRadius: unit(10),
                    gap: unit(8),
                    minHeight: Math.max(44, unit(44)),
                    paddingHorizontal: unit(12),
                  },
                  pressed && styles.pressed,
                ]}
                testID={`parting-shot-${line.id}`}
              >
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  style={[styles.optionText, isSelected && styles.optionTextSelected, { fontSize: unit(14) }]}
                >
                  {line.text}
                </Text>
                <View
                  style={[
                    styles.radio,
                    isSelected && styles.radioSelected,
                    { borderRadius: unit(10), height: unit(20), width: unit(20) },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
        {(failed || isQueued) && (
          <Text
            accessibilityLiveRegion="polite"
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            role="alert"
            style={[styles.sendError, { fontSize: small(unit, 12) }]}
            testID={isQueued ? 'parting-shot-queued' : 'parting-shot-error'}
          >
            {isQueued ? 'Bad connection. Still trying to send it.' : "That didn't send. Try again."}
          </Text>
        )}
        <View style={[styles.sheetActions, { gap: unit(8), marginTop: unit(4) }]}>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            ref={cancelRef}
            style={({ pressed }) => [
              styles.sheetButton,
              styles.sheetCancel,
              { borderRadius: unit(10), minHeight: Math.max(44, unit(48)) },
              pressed && styles.pressed,
            ]}
            testID="parting-shot-cancel"
          >
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[styles.sheetCancelText, { fontSize: unit(16) }]}
            >
              {isLocked ? 'Close' : 'Cancel'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={selected ? `Send: ${getPartingShotText(selected)}` : 'Send. Pick a line first.'}
            accessibilityRole="button"
            accessibilityState={{ disabled: !selected || isLocked }}
            disabled={!selected || isLocked}
            onPress={() => selected && onSend(selected)}
            style={({ pressed }) => [
              styles.sheetButton,
              styles.sheetSend,
              { borderRadius: unit(10), minHeight: Math.max(44, unit(48)) },
              (!selected || isLocked) && styles.disabled,
              pressed && styles.pressed,
            ]}
            testID="parting-shot-send"
          >
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.sheetSendText, { fontSize: unit(16) }]}>
              {isLocked ? 'Sending…' : 'Send'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

type TapeRow = {
  detail?: [home: string, opponent: string];
  label: string;
  values: [home: number, opponent: number];
  text?: [home: string, opponent: string];
};

function TapeRowView({
  homeName,
  opponentName,
  row,
  unit,
}: {
  homeName: string;
  opponentName: string;
  row: TapeRow;
  unit: Unit;
}) {
  const [home, opponent] = row.values;
  const max = Math.max(home, opponent);
  const [homeText, opponentText] = row.text ?? [String(home), String(opponent)];
  const width = (value: number) => (max > 0 ? `${Math.round((value / max) * 100)}%` : '0%') as `${number}%`;
  const valueStyle = [styles.tapeValue, { fontSize: unit(16), lineHeight: unit(19), width: unit(78) }];
  const detailStyle = [styles.tapeDetail, { fontSize: small(unit, 10), lineHeight: small(unit, 12) }];

  return (
    <View
      accessibilityLabel={`${row.label}: ${homeName} ${homeText}${row.detail?.[0] ? ` ${row.detail[0]}` : ''}, ${opponentName} ${opponentText}${row.detail?.[1] ? ` ${row.detail[1]}` : ''}`}
      accessible
      role="group"
      style={[styles.tapeRow, { gap: unit(8) }]}
      testID={`recap-tape-${row.label.toLowerCase().replace(/\s+/g, '-')}`}
    >
      <View>
        <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={valueStyle}>
          {homeText}
        </Text>
        {row.detail?.[0] ? (
          <Text
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            numberOfLines={1}
            style={[detailStyle, { width: unit(78) }]}
          >
            {row.detail[0]}
          </Text>
        ) : null}
      </View>
      <View style={[styles.tapeMiddle, { gap: unit(3) }]}>
        <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.tapeLabel, { fontSize: small(unit, 11) }]}>
          {row.label}
        </Text>
        <View style={[styles.tapeBars, { gap: unit(3) }]}>
          <View style={[styles.tapeTrack, styles.tapeTrackHome, { borderRadius: unit(3), height: unit(7) }]}>
            <View style={[styles.tapeFillHome, { width: width(home) }]} />
          </View>
          <View style={[styles.tapeTrack, { borderRadius: unit(3), height: unit(7) }]}>
            <View style={[styles.tapeFillOpponent, { width: width(opponent) }]} />
          </View>
        </View>
      </View>
      <View>
        <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[valueStyle, styles.tapeValueRight]}>
          {opponentText}
        </Text>
        {row.detail?.[1] ? (
          <Text
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            numberOfLines={1}
            style={[detailStyle, styles.tapeValueRight, { width: unit(78) }]}
          >
            {row.detail[1]}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function getTapeSections(home: PlayerGameRecap, opponent: PlayerGameRecap) {
  const pair = (read: (entry: PlayerGameRecap) => number): [number, number] => [read(home), read(opponent)];
  const box = (read: (entry: PlayerGameRecap) => ScoredBox | null): Pick<TapeRow, 'detail' | 'text' | 'values'> => {
    const [mine, theirs] = [read(home), read(opponent)];
    return {
      detail: [mine ? categoryLabels[mine.category] : '', theirs ? categoryLabels[theirs.category] : ''],
      text: [mine ? String(mine.score) : '—', theirs ? String(theirs.score) : '—'],
      values: [mine?.score ?? 0, theirs?.score ?? 0],
    };
  };

  const sections = [
    {
      rows: [
        {
          label: 'Landed',
          text: [
            `${home.punches.landed}/${home.punches.thrown}`,
            `${opponent.punches.landed}/${opponent.punches.thrown}`,
          ],
          values: pair((entry) => entry.punches.landed),
        },
        { label: 'Counterpunches', values: pair((entry) => entry.punches.counterpunchesLanded) },
        { label: 'Biggest hit', ...box((entry) => entry.punches.biggestHit) },
      ] satisfies TapeRow[],
      title: 'PUNCHES',
    },
    {
      rows: [
        { label: 'Best turn', ...box((entry) => entry.moments.bestTurn) },
        { label: 'Suckers scored', values: pair((entry) => entry.moments.suckersScored) },
        { label: 'Sucker Deals', values: pair((entry) => entry.moments.suckerDeals) },
      ] satisfies TapeRow[],
      title: 'MOMENTS',
    },
    {
      rows: [
        { label: 'Spent', values: pair((entry) => entry.tokens.spent) },
        { label: 'Extra Rolls', values: pair((entry) => entry.tokens.extraRolls) },
        {
          detail: [
            formatUsed(home.tokens.mulligans / suckerTokenCosts.mulligan),
            formatUsed(opponent.tokens.mulligans / suckerTokenCosts.mulligan),
          ],
          label: 'Mulligans',
          values: pair((entry) => entry.tokens.mulligans),
        },
        {
          detail: [formatThrown(home.punches.thrown), formatThrown(opponent.punches.thrown)],
          label: 'Punches',
          values: pair((entry) => entry.tokens.punches),
        },
        {
          detail: [formatBoughtWith(home), formatBoughtWith(opponent)],
          label: 'Paid-turn points',
          text: [formatBought(home), formatBought(opponent)],
          values: pair((entry) => entry.tokens.bought?.points ?? 0),
        },
        { label: 'Left over', values: pair((entry) => entry.tokens.left) },
      ] satisfies TapeRow[],
      title: 'TOKENS',
    },
  ];
  // Rows where neither player did anything are noise. The swings line keeps
  // Moments even when its rows are empty.
  return sections
    .map((section) => ({ ...section, rows: section.rows.filter(hasTapeValue) }))
    .filter((section) => section.rows.length > 0 || section.title === 'MOMENTS');
}

function formatBought(entry: PlayerGameRecap) {
  return entry.tokens.bought?.tokens ? String(entry.tokens.bought.points) : '—';
}

function formatBoughtWith(entry: PlayerGameRecap) {
  const tokens = entry.tokens.bought?.tokens ?? 0;
  return tokens ? `for ${tokens} token${tokens === 1 ? '' : 's'}` : '';
}

// Token rows count tokens; these say what they paid for.
function formatUsed(count: number) {
  return count > 0 ? `${count} used` : '';
}

function formatThrown(count: number) {
  return count > 0 ? `${count} thrown` : '';
}

// Each player's priciest turn, told as a story.
function getSplurgeLines(
  home: Player,
  homeName: string,
  mine: PlayerGameRecap,
  opponent: Player,
  theirs: PlayerGameRecap,
) {
  return [
    { entry: mine, player: home, subject: homeName },
    { entry: theirs, player: opponent, subject: opponent.name },
  ].flatMap(({ entry, player, subject }) => {
    const splurge = entry.tokens.biggestSplurge;
    const line = splurge ? describeTurnSpend(splurge, subject) : null;
    return line ? [{ line, playerId: player.id }] : [];
  });
}

function hasTapeValue(row: TapeRow) {
  return (
    row.values.some((value) => value > 0) ||
    (row.text ?? []).some((text) => !/^(0|—|0\/0)$/.test(text)) ||
    (row.detail ?? []).some(Boolean)
  );
}

function formatSwings(recap: RemoteGameRecap, home: Player, homeName: string, opponent: Player) {
  const changes = `${recap.leadChanges} lead change${recap.leadChanges === 1 ? '' : 's'}`;
  if (!recap.biggestLead) return changes;
  const leader = recap.biggestLead.playerId === home.id ? homeName : opponent.name;
  return `${changes} · Biggest lead: ${leader} by ${recap.biggestLead.points}`;
}

// The numbers: punches, moments, tokens, then every feat and defeat.
export function RecapTape({
  home,
  homeName,
  opponent: player,
  opponentName = player.name,
  recap,
  unit,
}: {
  home: Player;
  // "You" when the viewer played this game.
  homeName: string;
  opponent: Player;
  // Their current profile name, when it may differ from the one in the game.
  opponentName?: string;
  recap: RemoteGameRecap;
  unit: Unit;
}) {
  const opponent = { ...player, name: opponentName };
  const [mine, theirs] = [home, opponent].map((player) => recap.players.find((entry) => entry.playerId === player.id));
  if (!mine || !theirs) return null;
  const labelStyle = [styles.label, styles.sectionLabel, { fontSize: small(unit, 11), marginBottom: unit(2) }];
  const sectionStyle = [styles.section, { borderRadius: unit(10), gap: unit(8), padding: unit(10) }];

  return (
    <>
      {getTapeSections(mine, theirs).map((section) => (
        <View key={section.title} style={sectionStyle}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={maxFontSizeMultiplier} style={labelStyle}>
            {section.title}
          </Text>
          {section.rows.map((row) => (
            <TapeRowView homeName={homeName} key={row.label} opponentName={opponent.name} row={row} unit={unit} />
          ))}
          {section.title === 'MOMENTS' && (
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[styles.quiet, { fontSize: small(unit, 11) }]}
              testID="game-recap-swings"
            >
              {formatSwings(recap, home, homeName, opponent)}
            </Text>
          )}
          {section.title === 'TOKENS' &&
            getSplurgeLines(home, homeName, mine, opponent, theirs).map(({ line, playerId }) => (
              <View key={playerId} style={[styles.splurgeRow, { gap: unit(6) }]}>
                <Image
                  source={suckerTokenImage}
                  style={[
                    styles.splurgeToken,
                    { height: small(unit, 16), marginTop: small(unit, 0.5), width: small(unit, 16) },
                  ]}
                />
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  style={[styles.splurge, { fontSize: small(unit, 12), lineHeight: small(unit, 17) }]}
                  testID={`recap-splurge-${playerId === home.id ? 'home' : 'opponent'}`}
                >
                  {line}
                </Text>
              </View>
            ))}
        </View>
      ))}
      <View style={sectionStyle} testID="recap-page-feats">
        <Text accessibilityRole="header" maxFontSizeMultiplier={maxFontSizeMultiplier} style={labelStyle}>
          FEATS & DEFEATS
        </Text>
        {[home, opponent].map((player) => {
          const feats = [...(recap.results[player.id]?.feats ?? [])].sort((left, right) =>
            left.tone === right.tone ? 0 : left.tone === 'feat' ? -1 : 1,
          );
          return (
            <View key={player.id} style={{ gap: unit(6) }}>
              <Text
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                numberOfLines={1}
                style={[styles.featOwner, { fontSize: small(unit, 12) }]}
              >
                {player.id === home.id ? homeName : player.name}
              </Text>
              {feats.length === 0 ? (
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  style={[styles.quiet, styles.textLeft, { fontSize: small(unit, 12) }]}
                >
                  Nothing this game.
                </Text>
              ) : (
                feats.map((feat) => (
                  <View
                    accessibilityLabel={`${feat.tone === 'feat' ? 'Feat' : 'Defeat'}: ${feat.name}. ${feat.description}`}
                    accessible
                    key={feat.key}
                    style={[styles.highlightRow, { gap: unit(8) }]}
                  >
                    <FeatBadge size={unit(22)} tone={feat.tone} />
                    <View style={styles.highlightText}>
                      <Text
                        maxFontSizeMultiplier={maxFontSizeMultiplier}
                        style={[
                          styles.highlightName,
                          feat.tone === 'defeat' && styles.defeatText,
                          { fontSize: small(unit, 13), lineHeight: small(unit, 16) },
                        ]}
                      >
                        {feat.name}
                      </Text>
                      <Text
                        maxFontSizeMultiplier={maxFontSizeMultiplier}
                        style={[
                          styles.highlightDescription,
                          { fontSize: small(unit, 11), lineHeight: small(unit, 14) },
                        ]}
                      >
                        {feat.description}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          );
        })}
      </View>
    </>
  );
}

// The full "tale of the tape", opened on purpose from the Game Over panel. It
// may scroll, like the Stats page.
export function RecapPage({
  canDismiss,
  home,
  homeScore,
  onClose,
  onOpenStats,
  onRetry,
  opponent,
  opponentScore,
  recap,
  recapFailed,
  statsButtonRef,
  trashTalk,
  unit,
}: {
  // False while Stats is open on top, so back closes Stats first.
  canDismiss: boolean;
  home: Player;
  homeScore: number;
  onClose: () => void;
  onOpenStats: () => void;
  onRetry: () => void;
  opponent: Player;
  opponentScore: number;
  recap: RemoteGameRecap | null;
  recapFailed: boolean;
  statsButtonRef: Ref<AccessibilityTargetRef>;
  trashTalk: TrashTalkEntry[];
  unit: Unit;
}) {
  const backRef = useRef<AccessibilityTargetRef | null>(null);
  const pageRef = useRef<View | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const [scrollExtent, setScrollExtent] = useState({ content: 0, offset: 0, viewport: 0 });
  const hasMoreBelow =
    scrollExtent.viewport > 0 && scrollExtent.content - scrollExtent.viewport - scrollExtent.offset > 24;
  useDismissOnBack(onClose, canDismiss);
  useWebFocusTrap(pageRef, canDismiss);
  useEffect(() => {
    const frame = requestAnimationFrame(() => focusAccessibilityTarget(backRef.current));
    return () => cancelAnimationFrame(frame);
  }, []);
  const loaded = recap?.players.some((entry) => entry.playerId === home.id) ? recap : null;
  const isLoaded = Boolean(loaded);
  // Native scroll bars only appear while scrolling; flash them once the
  // numbers are in.
  useEffect(() => {
    if (!isLoaded || Platform.OS === 'web') return;
    const timer = setTimeout(() => scrollRef.current?.flashScrollIndicators(), 400);
    return () => clearTimeout(timer);
  }, [isLoaded]);
  const labelStyle = [styles.label, styles.sectionLabel, { fontSize: small(unit, 11), marginBottom: unit(2) }];
  const sectionStyle = [styles.section, { borderRadius: unit(10), gap: unit(8), padding: unit(10) }];

  return (
    <View
      accessibilityLabel="Tale of the Tape"
      accessibilityViewIsModal
      aria-modal
      onAccessibilityEscape={onClose}
      ref={pageRef}
      role="dialog"
      style={[styles.page, { gap: unit(10), padding: unit(14) }]}
      testID="recap-page"
    >
      <View style={[styles.pageHeader, { gap: unit(10) }]}>
        <Pressable
          accessibilityLabel="Back to Game Over"
          accessibilityRole="button"
          onPress={onClose}
          ref={backRef}
          style={({ pressed }) => [
            styles.backButton,
            { borderRadius: unit(8), height: Math.max(44, unit(44)), width: Math.max(44, unit(44)) },
            pressed && styles.pressed,
          ]}
          testID="recap-page-back"
        >
          <BackChevronIcon size={unit(28)} strokeWidth={4.5} />
        </Pressable>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          numberOfLines={1}
          style={[styles.pageTitle, { fontSize: unit(22) }]}
        >
          Tale of the Tape
        </Text>
        <View style={{ width: Math.max(44, unit(44)) }} />
      </View>
      <View style={[styles.versus, { gap: unit(8) }]} testID="recap-page-versus">
        {[
          { name: 'You', player: home, score: homeScore },
          { name: opponent.name, player: opponent, score: opponentScore },
        ].map((side, index) => (
          <View key={side.player.id} style={[styles.versusSide, index === 1 && styles.versusSideRight]}>
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              numberOfLines={1}
              style={[styles.versusName, index === 1 && styles.textRight, { fontSize: small(unit, 12) }]}
            >
              {side.name}
            </Text>
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[styles.versusScore, { fontSize: unit(28), lineHeight: unit(32) }]}
            >
              {side.score}
            </Text>
            <RatingChange result={recap?.results[side.player.id]} unit={unit} />
          </View>
        ))}
      </View>
      <View style={styles.pageScroll}>
        <ScrollView
          contentContainerStyle={{ gap: unit(10), paddingBottom: unit(8) }}
          onContentSizeChange={(_width, height) => setScrollExtent((extent) => ({ ...extent, content: height }))}
          onLayout={(event) => {
            const viewport = event.nativeEvent.layout.height;
            setScrollExtent((extent) => ({ ...extent, viewport }));
          }}
          onScroll={(event) => {
            const offset = event.nativeEvent.contentOffset.y;
            setScrollExtent((extent) => ({ ...extent, offset }));
          }}
          ref={scrollRef}
          scrollEventThrottle={32}
          style={styles.pageScroll}
        >
          {!loaded ? (
            recapFailed ? (
              <Pressable
                accessibilityLabel="The recap got lost in the mail. Try again."
                accessibilityRole="button"
                onPress={onRetry}
                style={({ pressed }) => [styles.pageRetry, pressed && styles.pressed]}
                testID="recap-page-retry"
              >
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  style={[styles.quiet, { fontSize: small(unit, 13) }]}
                >
                  The recap got lost in the mail. <Text style={styles.retryText}>Try again</Text>
                </Text>
              </Pressable>
            ) : (
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.quiet, { fontSize: small(unit, 13) }]}>
                Tallying the damage…
              </Text>
            )
          ) : (
            <>
              <RecapTape home={home} homeName="You" opponent={opponent} recap={loaded} unit={unit} />
              {trashTalk.length > 0 && (
                <View style={sectionStyle} testID="recap-page-trash-talk">
                  <Text accessibilityRole="header" maxFontSizeMultiplier={maxFontSizeMultiplier} style={labelStyle}>
                    TRASH TALK
                  </Text>
                  <TrashTalkLog
                    entries={trashTalk}
                    home={home}
                    homeName="You"
                    opponentName={opponent.name}
                    unit={unit}
                  />
                </View>
              )}
            </>
          )}
          <Pressable
            accessibilityLabel="Head-to-head stats"
            accessibilityRole="button"
            onPress={onOpenStats}
            ref={statsButtonRef}
            style={({ pressed }) => [
              styles.statsLink,
              { borderRadius: unit(10), minHeight: Math.max(44, unit(48)) },
              pressed && styles.pressed,
            ]}
            testID="game-over-stats-button"
          >
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.statsLinkText, { fontSize: unit(16) }]}>
              Head-to-head stats ›
            </Text>
          </Pressable>
        </ScrollView>
        {hasMoreBelow && (
          // Phones show no scrollbar until you scroll, so say there's more.
          <View pointerEvents="box-none" style={styles.moreBelow}>
            <View pointerEvents="none" style={[styles.moreBelowFade, { height: unit(48) }]}>
              {[0.15, 0.4, 0.65, 0.9].map((opacity) => (
                <View key={opacity} style={[styles.moreBelowBand, { opacity }]} />
              ))}
            </View>
            <Pressable
              accessibilityLabel="Scroll down for more"
              accessibilityRole="button"
              onPress={() =>
                scrollRef.current?.scrollTo({
                  animated: true,
                  y: scrollExtent.offset + scrollExtent.viewport * 0.8,
                })
              }
              // 32 tall plus 6 each way makes a 44 point target.
              hitSlop={6}
              style={({ pressed }) => [
                styles.moreBelowButton,
                { borderRadius: unit(16), bottom: unit(8), minHeight: 32, paddingHorizontal: unit(14) },
                pressed && styles.pressed,
              ]}
              testID="recap-page-more-below"
            >
              <Text
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                style={[styles.moreBelowText, { fontSize: small(unit, 12) }]}
              >
                More ↓
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backButton: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderWidth: 2,
    justifyContent: 'center',
  },
  badge: {
    alignItems: 'center',
    borderWidth: 2,
    justifyContent: 'center',
  },
  badgeDefeat: {
    backgroundColor: '#3A0A0A',
    borderColor: '#F12D22',
  },
  badgeFeat: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  badgeText: {
    color: '#210505',
    fontFamily: black,
    fontWeight: '900',
    textAlign: 'center',
  },
  badgeTextDefeat: {
    color: '#FF8A80',
  },
  bubble: {
    borderWidth: 2,
    maxWidth: '88%',
  },
  bubbleBy: {
    color: '#8F3B10',
    fontFamily: extraBold,
  },
  bubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  bubbleText: {
    color: '#210505',
    fontFamily: black,
    fontWeight: '900',
  },
  bubbleTheirs: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
  },
  defeatText: {
    color: '#FF8A80',
  },
  disabled: {
    opacity: 0.45,
  },
  featOwner: {
    color: '#FFB000',
    fontFamily: black,
    fontWeight: '900',
  },
  grabber: {
    alignSelf: 'center',
    backgroundColor: '#8F3B10',
  },
  highlightDescription: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    opacity: 0.85,
  },
  highlightName: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
  },
  highlightOwner: {
    color: '#FFB000',
    fontFamily: black,
    fontWeight: '900',
  },
  highlightRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  highlights: {
    alignSelf: 'stretch',
  },
  highlightText: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    color: '#FFB000',
    fontFamily: black,
    fontWeight: '900',
    letterSpacing: 1,
  },
  lastWord: {
    alignSelf: 'stretch',
  },
  moreLink: {
    alignSelf: 'flex-start',
  },
  // hitSlop is native-only; on the web, grow the target without moving the
  // layout, since the Game Over panel must not scroll.
  webHitArea: Platform.select({
    default: {},
    web: { marginVertical: -14, paddingVertical: 14 },
  }),
  pageRetry: {
    justifyContent: 'center',
    minHeight: 44,
  },
  moreText: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
    textDecorationLine: 'underline',
  },
  option: {
    alignItems: 'center',
    backgroundColor: '#3A0A0A',
    borderColor: '#8F3B10',
    borderWidth: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  optionSelected: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  optionText: {
    color: '#FFF3C2',
    flex: 1,
    fontFamily: black,
    fontWeight: '900',
  },
  optionTextSelected: {
    color: '#210505',
  },
  page: {
    backgroundColor: '#8F0000',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 3,
  },
  pageHeader: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  pageScroll: {
    flex: 1,
  },
  moreBelow: {
    alignItems: 'center',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  moreBelowBand: {
    backgroundColor: '#8F0000',
    flex: 1,
  },
  moreBelowButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#210505',
    borderWidth: 2,
    justifyContent: 'center',
    position: 'absolute',
  },
  moreBelowFade: {
    alignSelf: 'stretch',
  },
  moreBelowText: {
    color: '#210505',
    fontFamily: black,
    fontWeight: '900',
  },
  pageTitle: {
    color: '#FFF3C2',
    flex: 1,
    fontFamily: black,
    fontWeight: '900',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  quiet: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    opacity: 0.8,
    textAlign: 'center',
  },
  talkEvent: {
    color: '#FFF3C2',
    fontFamily: black,
    opacity: 0.75,
    textAlign: 'center',
  },
  talkLineMine: {
    alignItems: 'flex-end',
  },
  talkLineTheirs: {
    alignItems: 'flex-start',
  },
  talkNote: {
    color: '#FFD329',
    fontFamily: extraBold,
    opacity: 0.85,
    paddingHorizontal: 4,
  },
  splurge: {
    color: '#FFF3C2',
    flex: 1,
    fontFamily: extraBold,
  },
  splurgeRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
  splurgeToken: {
    resizeMode: 'contain',
  },
  radio: {
    // At least 3:1 against the option, so an empty choice still reads.
    borderColor: '#C8753A',
    borderWidth: 2,
  },
  // Holds a place for something still loading without showing it.
  placeholder: {
    opacity: 0,
  },
  radioSelected: {
    backgroundColor: '#F12D22',
    borderColor: '#210505',
    borderWidth: 5,
  },
  rating: {
    fontFamily: black,
    fontWeight: '900',
    overflow: 'hidden',
  },
  ratingDown: {
    backgroundColor: '#3A0A0A',
    color: '#FF8A80',
  },
  ratingUp: {
    backgroundColor: '#0E3A12',
    color: '#7CFF8A',
  },
  retryText: {
    color: '#FFD329',
    textDecorationLine: 'underline',
  },
  scrim: {
    backgroundColor: 'rgba(5, 0, 0, 0.55)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  sendError: {
    color: '#FF8A80',
    fontFamily: black,
    fontWeight: '900',
    textAlign: 'center',
  },
  section: {
    backgroundColor: '#3A0A0A',
    borderColor: '#8F3B10',
    borderWidth: 2,
  },
  sectionLabel: {
    textAlign: 'center',
  },
  sheet: {
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderBottomWidth: 0,
    borderWidth: 4,
  },
  sheetActions: {
    flexDirection: 'row',
  },
  sheetButton: {
    alignItems: 'center',
    borderWidth: 3,
    flex: 1,
    justifyContent: 'center',
  },
  sheetCancel: {
    backgroundColor: '#3A0A0A',
    borderColor: '#8F3B10',
  },
  sheetCancelText: {
    color: '#FFF3C2',
    fontFamily: black,
    fontWeight: '900',
  },
  sheetHost: {
    bottom: 0,
    justifyContent: 'flex-end',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 4,
  },
  sheetSend: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  sheetSendText: {
    color: '#210505',
    fontFamily: black,
    fontWeight: '900',
  },
  sheetTitle: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
    textAlign: 'center',
  },
  statsLink: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderWidth: 3,
    justifyContent: 'center',
  },
  statsLinkText: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
  },
  talkButton: {
    alignItems: 'center',
    borderColor: '#FFD329',
    borderStyle: 'dashed',
    borderWidth: 2,
    justifyContent: 'center',
  },
  talkButtonText: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
  },
  tapeBars: {
    flexDirection: 'row',
  },
  tapeDetail: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    opacity: 0.75,
  },
  tapeFillHome: {
    alignSelf: 'flex-end',
    backgroundColor: '#FFD329',
    height: '100%',
  },
  tapeFillOpponent: {
    backgroundColor: '#FF8A80',
    height: '100%',
  },
  tapeLabel: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    textAlign: 'center',
  },
  tapeMiddle: {
    flex: 1,
  },
  tapeRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  tapeTrack: {
    backgroundColor: '#210505',
    flex: 1,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  tapeTrackHome: {
    justifyContent: 'flex-end',
  },
  tapeValue: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
  },
  tapeValueRight: {
    color: '#FF8A80',
    textAlign: 'right',
  },
  textLeft: {
    textAlign: 'left',
  },
  textRight: {
    textAlign: 'right',
  },
  versus: {
    flexDirection: 'row',
  },
  versusName: {
    color: '#FFF3C2',
    fontFamily: black,
    fontWeight: '900',
  },
  versusScore: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
  },
  versusSide: {
    alignItems: 'flex-start',
    flex: 1,
    minWidth: 0,
  },
  versusSideRight: {
    alignItems: 'flex-end',
  },
});
