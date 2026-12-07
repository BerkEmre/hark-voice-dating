import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  ArrowLeftRight,
  AudioLines,
  Headphones,
  Mic,
  MicOff,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { REACTION_EMOJIS } from '../constants';
import { StitchColors, StitchRadii, StitchSpacing } from '../theme/tokens';
import type { FloatingReaction } from '../types';
import { AmbientGlow, GradientButton, formatTimerMMSS } from './StitchUI';

export function SonarRadar({ active }: { active: boolean }) {
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const ring3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const duration = active ? 2400 : 3400;
    const createLoop = (anim: Animated.Value, delayMs: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delayMs),
          Animated.timing(anim, {
            toValue: 1,
            duration,
            easing: Easing.bezier(0.4, 0, 0.2, 1),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      );

    const l1 = createLoop(ring1, 0);
    const l2 = createLoop(ring2, duration / 3);
    const l3 = createLoop(ring3, (duration * 2) / 3);
    l1.start();
    l2.start();
    l3.start();

    return () => {
      l1.stop();
      l2.stop();
      l3.stop();
    };
  }, [active, ring1, ring2, ring3]);

  const makeRingStyle = (anim: Animated.Value, borderColor: string, bgColor: string) => ({
    borderColor,
    backgroundColor: bgColor,
    opacity: anim.interpolate({
      inputRange: [0, 0.15, 1],
      outputRange: [0, active ? 0.75 : 0.45, 0],
    }),
    transform: [
      {
        scale: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0.5, active ? 1.45 : 1.2],
        }),
      },
    ],
  });

  return (
    <View style={styles.radarContainer}>
      <Animated.View
        style={[
          styles.radarExpandingRing,
          makeRingStyle(ring1, 'rgba(124, 58, 237, 0.6)', 'rgba(124, 58, 237, 0.1)'),
        ]}
      />
      <Animated.View
        style={[
          styles.radarExpandingRing,
          makeRingStyle(ring2, 'rgba(168, 85, 247, 0.5)', 'rgba(168, 85, 247, 0.1)'),
        ]}
      />
      <Animated.View
        style={[
          styles.radarExpandingRing,
          makeRingStyle(ring3, 'rgba(99, 102, 241, 0.4)', 'rgba(99, 102, 241, 0.1)'),
        ]}
      />

      {/* Static Inner Concentric Tracks */}
      <View style={styles.radarTrackOuter} />
      <View style={styles.radarTrackInner} />

      {/* Core Voice Beacon */}
      <View style={styles.radarCoreShadow}>
        <View style={styles.radarCore}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="coreGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                  <Stop offset="0%" stopColor={StitchColors.indigo} />
                  <Stop offset="50%" stopColor={StitchColors.primary} />
                  <Stop offset="100%" stopColor={StitchColors.violet} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="64" height="64" rx="32" fill="url(#coreGrad)" />
            </Svg>
          </View>
          <AudioLines size={28} color={StitchColors.onPrimary} />
        </View>
      </View>
    </View>
  );
}

function ListenerEqualizer() {
  const eq1 = useRef(new Animated.Value(0.4)).current;
  const eq2 = useRef(new Animated.Value(1)).current;
  const eq3 = useRef(new Animated.Value(0.5)).current;
  const eq4 = useRef(new Animated.Value(0.9)).current;
  const eq5 = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const bars = [eq1, eq2, eq3, eq4, eq5];
    const anims = bars.map((b, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 120),
          Animated.timing(b, {
            toValue: 1,
            duration: 550,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(b, {
            toValue: 0.35,
            duration: 550,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [eq1, eq2, eq3, eq4, eq5]);

  const heights = [16, 20, 12, 20, 14];
  const bars = [eq1, eq2, eq3, eq4, eq5];

  return (
    <View style={styles.eqRow}>
      {bars.map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.eqBar,
            {
              height: heights[idx],
              transform: [{ scaleY: anim }],
            },
          ]}
        />
      ))}
    </View>
  );
}

interface VoiceRoomViewProps {
  opponentNickname: string;
  opponentAge: number | null;
  currentTurn: number;
  remainingSeconds: number;
  isSpeaker: boolean;
  icebreakerText: string;
  floatingReactions: FloatingReaction[];
  renderFloatingEmoji: (item: FloatingReaction) => React.ReactNode;
  sentReactionNote: string | null;
  onRefreshPrompt: () => void;
  onPassTurn: () => void;
  onLeaveRoom: () => void;
  onSendReaction: (emoji: string) => void;
  onOpenModeration?: () => void;
}

export function VoiceRoomView({
  opponentNickname,
  opponentAge,
  currentTurn,
  remainingSeconds,
  isSpeaker,
  icebreakerText,
  floatingReactions,
  renderFloatingEmoji,
  sentReactionNote,
  onRefreshPrompt,
  onPassTurn,
  onLeaveRoom,
  onSendReaction,
  onOpenModeration,
}: VoiceRoomViewProps) {
  const { t } = useTranslation();

  const pulse1 = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const duration = isSpeaker ? 1800 : 2400;
    const loop1 = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse1, {
          toValue: 1,
          duration: duration / 2,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse1, {
          toValue: 0,
          duration: duration / 2,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    const loop2 = Animated.loop(
      Animated.sequence([
        Animated.delay(450),
        Animated.timing(pulse2, {
          toValue: 1,
          duration: duration / 2,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse2, {
          toValue: 0,
          duration: duration / 2,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop1.start();
    loop2.start();
    return () => {
      loop1.stop();
      loop2.stop();
    };
  }, [isSpeaker, pulse1, pulse2]);

  const opponentInitial = (opponentNickname.trim()[0] || '?').toUpperCase();
  const opponentTitle =
    opponentAge !== null
      ? `${opponentNickname}, ${opponentAge}`
      : opponentNickname;

  return (
    <View style={styles.roomContainer}>
      <AmbientGlow variant={isSpeaker ? 'coral' : 'teal'} />

      {/* Floating reactions layer */}
      <View style={styles.floatingLayer} pointerEvents="none">
        {floatingReactions.map((item) => renderFloatingEmoji(item))}
      </View>

      {/* Top Bar: Opponent Info, Turn Badge, Leave Button */}
      <View style={styles.roomHeader}>
        <View style={styles.opponentRow}>
          <View
            style={[
              styles.opponentAvatar,
              isSpeaker
                ? styles.opponentAvatarSpeaker
                : styles.opponentAvatarListener,
            ]}
          >
            <Text
              style={[
                styles.opponentAvatarText,
                !isSpeaker && styles.opponentAvatarTextListener,
              ]}
            >
              {opponentInitial}
            </Text>
          </View>
          <View>
            <Text style={styles.opponentName}>{opponentTitle}</Text>
            <Text
              style={[
                styles.opponentSubtitle,
                !isSpeaker && styles.opponentSubtitleTeal,
              ]}
            >
              {isSpeaker ? t('room.listeningToYou') : t('room.speakingNow')}
            </Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          <View style={styles.turnPill}>
            <Text style={styles.turnPillText}>
              {t('room.turn', { current: currentTurn, total: 2 })}
            </Text>
          </View>
          {onOpenModeration && (
            <Pressable
              style={styles.moderationPill}
              onPress={onOpenModeration}
              accessibilityLabel={t('moderation.openButton')}
            >
              <ShieldAlert size={14} color="#FCA5A5" />
            </Pressable>
          )}
          <Pressable style={styles.leavePill} onPress={onLeaveRoom}>
            <Text style={styles.leavePillText}>{t('room.leave')}</Text>
          </Pressable>
        </View>
      </View>

      {/* Center: Role Badge, Circular Glowing Timer & Card */}
      <View style={styles.roomCenter}>
        {isSpeaker ? (
          <View style={styles.speakerRoleChip}>
            <Mic size={15} color={StitchColors.coral} />
            <Text style={styles.speakerRoleText}>{t('room.yourTurn')}</Text>
          </View>
        ) : (
          <View style={styles.listenerRoleChip}>
            <MicOff size={15} color={StitchColors.teal} />
            <Text style={styles.listenerRoleText}>
              {t('room.listenerMode')}
            </Text>
          </View>
        )}

        {/* Circular Glowing Countdown Timer */}
        <View style={styles.timerStage}>
          <Animated.View
            style={[
              styles.timerOuterRing,
              isSpeaker ? styles.speakerOuterRing : styles.listenerOuterRing,
              {
                opacity: pulse1.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.5, 0.95],
                }),
                transform: [
                  {
                    scale: pulse1.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1.05],
                    }),
                  },
                ],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.timerInnerRing,
              isSpeaker ? styles.speakerInnerRing : styles.listenerInnerRing,
              {
                opacity: pulse2.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.45, 0.9],
                }),
                transform: [
                  {
                    scale: pulse2.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.97, 1.04],
                    }),
                  },
                ],
              },
            ]}
          />
          <View
            style={[
              styles.timerCore,
              isSpeaker ? styles.speakerTimerCore : styles.listenerTimerCore,
            ]}
          >
            <Text style={styles.timerDigits}>
              {formatTimerMMSS(remainingSeconds)}
            </Text>
            {isSpeaker ? (
              <Text style={styles.liveMicLabel}>{t('room.liveMic')}</Text>
            ) : (
              <ListenerEqualizer />
            )}
          </View>
        </View>

        {/* Role-specific Glassmorphic Card */}
        {isSpeaker ? (
          <View style={styles.glassCard}>
            <View style={styles.icebreakerHeader}>
              <Text style={styles.cardMonoLabel}>
                {t('room.icebreakerTitle')}
              </Text>
              <Pressable
                style={styles.refreshIconBtn}
                onPress={onRefreshPrompt}
              >
                <RefreshCw size={14} color={StitchColors.onSurfaceMuted} />
              </Pressable>
            </View>
            <Text style={styles.icebreakerText}>“{icebreakerText}”</Text>
          </View>
        ) : (
          <View style={styles.listenerStack}>
            <View style={[styles.glassCard, styles.listenerGuidanceCard]}>
              <Text style={styles.listenerCardKicker}>
                {t('room.opponentTurn', { name: opponentNickname })}
              </Text>
              <Text style={styles.listenerGuidanceBody}>
                {t('room.listenerGuidance', { name: opponentNickname })}
              </Text>
            </View>

            {/* Reactions Bar */}
            <View style={styles.reactionRow}>
              {REACTION_EMOJIS.map((emoji) => (
                <Pressable
                  key={emoji}
                  style={({ pressed }) => [
                    styles.reactionPillBtn,
                    pressed && styles.pressedScale,
                  ]}
                  onPress={() => onSendReaction(emoji)}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
            {sentReactionNote ? (
              <Text style={styles.reactionNote}>{sentReactionNote}</Text>
            ) : null}
          </View>
        )}
      </View>

      {/* Bottom Footer */}
      <View style={styles.roomFooter}>
        {isSpeaker ? (
          <GradientButton
            title={t('room.passTurn')}
            onPress={onPassTurn}
            leftIcon={
              <ArrowLeftRight size={18} color={StitchColors.onPrimary} />
            }
          />
        ) : (
          <View style={styles.listeningFooterPill}>
            <Headphones size={18} color={StitchColors.teal} />
            <Text style={styles.listeningFooterText}>
              {t('room.listeningTo', { name: opponentNickname })}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  radarContainer: {
    width: 248,
    height: 248,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarExpandingRing: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 1,
  },
  radarTrackOuter: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  radarTrackInner: {
    position: 'absolute',
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 1,
    borderColor: 'rgba(124, 58, 237, 0.35)',
    backgroundColor: 'rgba(22, 25, 34, 0.7)',
  },
  radarCoreShadow: {
    shadowColor: StitchColors.primary,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 10,
  },
  radarCore: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  roomContainer: {
    flex: 1,
    backgroundColor: StitchColors.surface,
    justifyContent: 'space-between',
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingTop: StitchSpacing.sm,
    paddingBottom: StitchSpacing.lg,
  },
  floatingLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  roomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: StitchSpacing.sm,
    paddingTop: StitchSpacing.xs,
    zIndex: 10,
  },
  opponentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
    flexShrink: 1,
  },
  opponentAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  opponentAvatarSpeaker: {
    backgroundColor: StitchColors.surfaceContainerHigh,
    borderColor: StitchColors.outlineGlassStrong,
  },
  opponentAvatarListener: {
    backgroundColor: StitchColors.tealContainer,
    borderColor: 'rgba(6, 182, 212, 0.4)',
  },
  opponentAvatarText: {
    fontSize: 17,
    fontWeight: '600',
    color: StitchColors.onSurface,
  },
  opponentAvatarTextListener: {
    color: StitchColors.onTealContainer,
  },
  opponentName: {
    fontSize: 17,
    fontWeight: '600',
    color: StitchColors.onSurface,
    letterSpacing: -0.2,
  },
  opponentSubtitle: {
    fontSize: 13,
    color: StitchColors.onSurfaceMuted,
  },
  opponentSubtitleTeal: {
    color: StitchColors.teal,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
  },
  turnPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  turnPillText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: StitchColors.onSurface,
  },
  leavePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  leavePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
  },
  moderationPill: {
    width: 30,
    height: 28,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: StitchSpacing.xl,
    zIndex: 10,
  },
  speakerRoleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: StitchSpacing.sm,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.coralContainer,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.5)',
  },
  speakerRoleText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.onCoralContainer,
  },
  listenerRoleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: StitchSpacing.sm,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.tealContainer,
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.5)',
  },
  listenerRoleText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.onTealContainer,
  },
  timerStage: {
    width: 224,
    height: 224,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerOuterRing: {
    position: 'absolute',
    width: 224,
    height: 224,
    borderRadius: 112,
    borderWidth: 2,
  },
  speakerOuterRing: {
    borderColor: 'rgba(244, 63, 94, 0.4)',
  },
  listenerOuterRing: {
    borderColor: 'rgba(6, 182, 212, 0.4)',
  },
  timerInnerRing: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 1,
  },
  speakerInnerRing: {
    borderColor: 'rgba(124, 58, 237, 0.5)',
  },
  listenerInnerRing: {
    borderColor: 'rgba(6, 182, 212, 0.25)',
  },
  timerCore: {
    width: 176,
    height: 176,
    borderRadius: 88,
    backgroundColor: 'rgba(22, 25, 34, 0.88)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  speakerTimerCore: {
    borderColor: 'rgba(244, 63, 94, 0.4)',
    shadowColor: StitchColors.coral,
  },
  listenerTimerCore: {
    borderColor: 'rgba(6, 182, 212, 0.4)',
    shadowColor: StitchColors.teal,
  },
  timerDigits: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '600',
    letterSpacing: -0.5,
    color: StitchColors.onSurface,
    fontVariant: ['tabular-nums'],
  },
  liveMicLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.onCoralContainer,
  },
  eqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 20,
  },
  eqBar: {
    width: 4,
    borderRadius: 2,
    backgroundColor: StitchColors.teal,
  },
  glassCard: {
    width: '100%',
    borderRadius: StitchRadii.xl,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    padding: StitchSpacing.lg,
    gap: StitchSpacing.sm,
  },
  icebreakerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardMonoLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.onSurfaceMuted,
  },
  refreshIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: StitchColors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icebreakerText: {
    fontSize: 15,
    lineHeight: 22,
    color: StitchColors.onSurface,
  },
  listenerStack: {
    width: '100%',
    gap: StitchSpacing.md,
    alignItems: 'center',
  },
  listenerGuidanceCard: {
    alignItems: 'center',
    gap: 4,
  },
  listenerCardKicker: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.teal,
  },
  listenerGuidanceBody: {
    fontSize: 14,
    lineHeight: 20,
    color: StitchColors.onSurfaceMuted,
    textAlign: 'center',
  },
  reactionRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  reactionPillBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionEmoji: {
    fontSize: 20,
  },
  reactionNote: {
    fontSize: 12,
    color: StitchColors.teal,
    fontWeight: '600',
  },
  pressedScale: {
    transform: [{ scale: 0.92 }],
  },
  roomFooter: {
    paddingBottom: StitchSpacing.sm,
    zIndex: 10,
  },
  listeningFooterPill: {
    width: '100%',
    height: 54,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: StitchSpacing.sm,
  },
  listeningFooterText: {
    fontSize: 15,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
  },
});
