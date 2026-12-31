import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { GameState } from '../../shared/game';
import type { RageQuitReplyId } from '../../shared/rageQuit';
import { dealRageQuitReplies } from '../game/dealLines';
import { getRageQuitReplyFacts } from '../game/lineFacts';
import { dealAndRemember } from '../multiplayer/dealtLines';
import { Pressable } from './Pressable';

// The one insult the player who stayed may send. Each visit deals a new hand.
export function RageQuitReplies({
  game,
  isSending,
  onSend,
  unit,
}: {
  game: GameState;
  isSending: boolean;
  onSend: (replyId: RageQuitReplyId) => void;
  unit: (value: number) => number;
}) {
  const [replies] = useState(() =>
    dealAndRemember((options) => dealRageQuitReplies(getRageQuitReplyFacts(game), options)),
  );

  return (
    <View style={{ gap: unit(6) }} testID="rage-quit-replies">
      <Text maxFontSizeMultiplier={1.2} style={[styles.label, { fontSize: unit(11) }]}>
        SEND ONE INSULT
      </Text>
      <View style={[styles.options, { gap: unit(6) }]}>
        {replies.map((reply) => (
          <Pressable
            accessibilityLabel={`Send insult: ${reply.text}`}
            disabled={isSending}
            key={reply.id}
            onPress={() => onSend(reply.id)}
            style={({ pressed }) => [
              styles.option,
              { borderRadius: unit(8), minHeight: Math.max(40, unit(40)), paddingHorizontal: unit(6) },
              pressed && styles.pressed,
              isSending && styles.disabled,
            ]}
            testID={`rage-quit-reply-${reply.id}`}
          >
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              minimumFontScale={0.75}
              numberOfLines={2}
              style={[styles.optionText, { fontSize: unit(13), lineHeight: unit(15) }]}
            >
              {reply.text}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  disabled: {
    opacity: 0.55,
  },
  label: {
    color: '#FFB000',
    fontFamily: 'Inter_900Black',
    fontWeight: '900',
    letterSpacing: 1,
    textAlign: 'center',
  },
  option: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderWidth: 2,
    flexBasis: '47%',
    flexGrow: 1,
    justifyContent: 'center',
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  optionText: {
    color: '#FFD329',
    fontFamily: 'Inter_900Black',
    fontWeight: '900',
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  pressed: {
    opacity: 0.72,
  },
});
