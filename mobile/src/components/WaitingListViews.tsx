import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Mic, Sparkles, Users } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { StitchColors, StitchRadii, StitchSpacing } from '../theme/tokens';
import type {
  IncomingDirectInvite,
  OutgoingDirectInvite,
  WaitingUser,
} from '../types';
import { GradientButton } from './StitchUI';

interface WaitingUsersListProps {
  users: WaitingUser[];
  myInterests: string[];
  isLoading: boolean;
  outgoingInvite: OutgoingDirectInvite | null;
  onRefresh: () => void;
  onSendInvite: (user: WaitingUser) => void;
}

export function WaitingUsersList({
  users,
  myInterests,
  isLoading,
  outgoingInvite,
  onRefresh,
  onSendInvite,
}: WaitingUsersListProps) {
  const { t } = useTranslation();

  const myInterestSet = React.useMemo(
    () => new Set(myInterests.map((item) => item.trim().toLowerCase())),
    [myInterests],
  );

  const renderItem = ({ item }: { item: WaitingUser }) => {
    const isInvitingThisUser = outgoingInvite?.targetUserId === item.userId;
    const isAnyInvitePending = outgoingInvite !== null;
    const initial = (item.nickname.trim()[0] || 'H').toUpperCase();

    return (
      <View style={styles.userCard}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.cardIdentity}>
            <View style={styles.userAvatar}>
              <Text style={styles.userAvatarText}>{initial}</Text>
            </View>
            <View style={styles.cardNameBlock}>
              <Text style={styles.cardName} numberOfLines={1}>
                {item.nickname}, {item.age}
              </Text>
              {item.sharedInterestsCount > 0 && (
                <View style={styles.sharedBadge}>
                  <Sparkles size={11} color={StitchColors.violet} />
                  <Text style={styles.sharedBadgeText}>
                    {t('waitingList.sharedCount', {
                      count: item.sharedInterestsCount,
                    })}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {Boolean(item.bio?.trim()) && (
          <Text style={styles.cardBio} numberOfLines={3}>
            {item.bio.trim()}
          </Text>
        )}

        {item.interests.length > 0 && (
          <View style={styles.cardChipsWrap}>
            {item.interests.map((interest) => {
              const isShared = myInterestSet.has(interest.trim().toLowerCase());
              const label = t(`interests.${interest}`, {
                defaultValue: interest,
              });
              return (
                <View
                  key={`${item.userId}-${interest}`}
                  style={[styles.chip, isShared && styles.chipShared]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      isShared && styles.chipTextShared,
                    ]}
                  >
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        {isInvitingThisUser ? (
          <View style={styles.pendingInviteBar}>
            <ActivityIndicator size="small" color={StitchColors.violet} />
            <Text style={styles.pendingInviteText}>
              {t('waitingList.inviteSent')}
            </Text>
          </View>
        ) : (
          <GradientButton
            title={t('waitingList.startCall')}
            onPress={() => onSendInvite(item)}
            disabled={isAnyInvitePending}
            leftIcon={<Mic size={16} color={StitchColors.onPrimary} />}
            style={styles.inviteBtn}
          />
        )}
      </View>
    );
  };

  return (
    <FlatList
      data={users}
      keyExtractor={(item) => item.userId}
      renderItem={renderItem}
      contentContainerStyle={[
        styles.listContent,
        users.length === 0 && styles.listContentEmpty,
      ]}
      showsVerticalScrollIndicator={false}
      refreshing={isLoading}
      onRefresh={onRefresh}
      ListEmptyComponent={
        isLoading ? (
          <View style={styles.emptyStateBox}>
            <ActivityIndicator size="large" color={StitchColors.violet} />
          </View>
        ) : (
          <View style={styles.emptyStateBox}>
            <View style={styles.emptyIconCircle}>
              <Users size={28} color={StitchColors.violet} />
            </View>
            <Text style={styles.emptyTitle}>{t('waitingList.emptyTitle')}</Text>
            <Text style={styles.emptySubtitle}>
              {t('waitingList.emptySubtitle')}
            </Text>
          </View>
        )
      }
    />
  );
}

interface DirectInviteModalProps {
  invite: IncomingDirectInvite | null;
  onAccept: (inviteId: string) => void;
  onDecline: (inviteId: string) => void;
}

export function DirectInviteModal({
  invite,
  onAccept,
  onDecline,
}: DirectInviteModalProps) {
  const { t } = useTranslation();
  const progressAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!invite) {
      progressAnim.setValue(1);
      return;
    }

    progressAnim.setValue(1);
    const anim = Animated.timing(progressAnim, {
      toValue: 0,
      duration: 15000,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();

    return () => {
      anim.stop();
    };
  }, [invite?.inviteId, progressAnim]);

  if (!invite) {
    return null;
  }

  const barWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const initial = (invite.fromNickname.trim()[0] || 'H').toUpperCase();

  return (
    <Modal visible transparent animationType="slide">
      <View style={styles.modalOverlay}>
        <View style={styles.sheetCard}>
          {/* 15-second countdown progress bar */}
          <View style={styles.countdownTrack}>
            <Animated.View
              style={[styles.countdownFill, { width: barWidth }]}
            />
          </View>

          <View style={styles.sheetTopRow}>
            <View style={styles.inviteBadge}>
              <Mic size={13} color={StitchColors.violet} />
              <Text style={styles.inviteBadgeText}>
                {t('directInvite.title')}
              </Text>
            </View>
            <View style={styles.timerPill}>
              <Text style={styles.timerPillText}>
                {invite.remainingSeconds} {t('room.secondsShort')}
              </Text>
            </View>
          </View>

          <View style={styles.inviterRow}>
            <View style={styles.inviterAvatar}>
              <Text style={styles.inviterAvatarText}>{initial}</Text>
            </View>
            <View style={styles.inviterInfo}>
              <Text style={styles.inviterName}>
                {invite.fromNickname}, {invite.fromAge}
              </Text>
              <Text style={styles.inviterSub}>
                {t('directInvite.subtitle', { name: invite.fromNickname })}
              </Text>
            </View>
          </View>

          {Boolean(invite.fromBio?.trim()) && (
            <Text style={styles.inviterBio}>{invite.fromBio.trim()}</Text>
          )}

          {invite.sharedInterests.length > 0 && (
            <View style={styles.sharedSection}>
              <Text style={styles.sharedSectionLabel}>
                {t('directInvite.sharedLabel')}
              </Text>
              <View style={styles.cardChipsWrap}>
                {invite.sharedInterests.map((interest) => (
                  <View key={interest} style={[styles.chip, styles.chipShared]}>
                    <Text style={[styles.chipText, styles.chipTextShared]}>
                      {t(`interests.${interest}`, { defaultValue: interest })}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          <View style={styles.sheetActions}>
            <GradientButton
              title={t('directInvite.accept')}
              onPress={() => onAccept(invite.inviteId)}
              leftIcon={<Mic size={17} color={StitchColors.onPrimary} />}
            />
            <Pressable
              style={({ pressed }) => [
                styles.declineSheetBtn,
                pressed && styles.pressed,
              ]}
              onPress={() => onDecline(invite.inviteId)}
            >
              <Text style={styles.declineSheetBtnText}>
                {t('directInvite.decline')}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingTop: StitchSpacing.sm,
    paddingBottom: StitchSpacing.xl,
    gap: 12,
  },
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  userCard: {
    backgroundColor: StitchColors.surfaceContainer,
    borderRadius: StitchRadii.xl,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlassStrong,
    padding: StitchSpacing.lg,
    gap: 12,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  userAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(124, 58, 237, 0.28)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userAvatarText: {
    color: StitchColors.onSurface,
    fontSize: 18,
    fontWeight: '700',
  },
  cardNameBlock: {
    flex: 1,
    gap: 4,
  },
  cardName: {
    color: StitchColors.onSurface,
    fontSize: 17,
    fontWeight: '700',
  },
  sharedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(124, 58, 237, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.38)',
  },
  sharedBadgeText: {
    color: StitchColors.onPrimaryContainer,
    fontSize: 11,
    fontWeight: '600',
  },
  cardBio: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  cardChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  chipShared: {
    backgroundColor: 'rgba(124, 58, 237, 0.25)',
    borderColor: StitchColors.violet,
  },
  chipText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextShared: {
    color: StitchColors.onPrimary,
  },
  inviteBtn: {
    marginTop: 2,
  },
  pendingInviteBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: StitchRadii.lg,
    backgroundColor: 'rgba(124, 58, 237, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.4)',
  },
  pendingInviteText: {
    color: StitchColors.onPrimaryContainer,
    fontSize: 14,
    fontWeight: '600',
  },
  emptyStateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 36,
    gap: 12,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(124, 58, 237, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    color: StitchColors.onSurface,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 7, 12, 0.78)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: StitchColors.surfaceContainerSolid,
    borderTopLeftRadius: StitchRadii.xl,
    borderTopRightRadius: StitchRadii.xl,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlassStrong,
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingTop: 14,
    paddingBottom: 32,
    gap: 16,
  },
  countdownTrack: {
    height: 4,
    width: '100%',
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  countdownFill: {
    height: '100%',
    backgroundColor: StitchColors.violet,
    borderRadius: StitchRadii.full,
  },
  sheetTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inviteBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(124, 58, 237, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.4)',
  },
  inviteBadgeText: {
    color: StitchColors.onPrimaryContainer,
    fontSize: 12,
    fontWeight: '700',
  },
  timerPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  timerPillText: {
    color: StitchColors.onSurface,
    fontSize: 12,
    fontWeight: '700',
  },
  inviterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  inviterAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(124, 58, 237, 0.3)',
    borderWidth: 1,
    borderColor: StitchColors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviterAvatarText: {
    color: StitchColors.onSurface,
    fontSize: 22,
    fontWeight: '800',
  },
  inviterInfo: {
    flex: 1,
    gap: 3,
  },
  inviterName: {
    color: StitchColors.onSurface,
    fontSize: 20,
    fontWeight: '800',
  },
  inviterSub: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 14,
  },
  inviterBio: {
    color: StitchColors.onSurface,
    fontSize: 14,
    lineHeight: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    padding: 12,
    borderRadius: StitchRadii.md,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  sharedSection: {
    gap: 8,
  },
  sharedSectionLabel: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sheetActions: {
    gap: 10,
    marginTop: 4,
  },
  declineSheetBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: StitchRadii.lg,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  declineSheetBtnText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
});
