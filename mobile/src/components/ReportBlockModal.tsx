import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ShieldAlert, Ban, X } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { blockUser, reportUser } from '../services/api';
import { StitchColors, StitchRadii, StitchSpacing } from '../theme/tokens';

const REPORT_REASONS = [
  'harassment',
  'inappropriate',
  'hateSpeech',
  'spam',
  'underage',
  'other',
] as const;

interface ReportBlockModalProps {
  visible: boolean;
  serverUrl: string;
  targetUserId: string;
  targetNickname: string;
  roomId?: string;
  onClose: () => void;
  onCompleted: (action: 'reported' | 'blocked') => void;
}

export function ReportBlockModal({
  visible,
  serverUrl,
  targetUserId,
  targetNickname,
  roomId,
  onClose,
  onCompleted,
}: ReportBlockModalProps) {
  const { t } = useTranslation();
  const [selectedReason, setSelectedReason] = useState<string>('harassment');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setSelectedReason('harassment');
      setDetails('');
      setAlsoBlock(true);
      setErrorMessage(null);
    }
  }, [visible]);

  const handleReport = async () => {
    if (!targetUserId) {
      setErrorMessage(t('moderation.errors.missingTarget'));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await reportUser(serverUrl, {
        targetUserId,
        roomId: roomId || undefined,
        reason: t(`moderation.reasons.${selectedReason}`),
        details: details.trim() || undefined,
        alsoBlock,
      });
      onCompleted('reported');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBlockOnly = async () => {
    if (!targetUserId) {
      setErrorMessage(t('moderation.errors.missingTarget'));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await blockUser(serverUrl, {
        targetUserId,
        roomId: roomId || undefined,
      });
      onCompleted('blocked');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <View style={styles.header}>
              <View style={styles.titleRow}>
                <ShieldAlert size={20} color="#F87171" />
                <Text style={styles.title}>
                  {t('moderation.title', { name: targetNickname })}
                </Text>
              </View>
              <Pressable
                style={styles.closeBtn}
                onPress={onClose}
                disabled={isSubmitting}
              >
                <X size={18} color={StitchColors.onSurfaceMuted} />
              </Pressable>
            </View>

            <Text style={styles.subtitle}>{t('moderation.subtitle')}</Text>

            <View style={styles.reasonsWrap}>
              {REPORT_REASONS.map((reasonKey) => {
                const selected = selectedReason === reasonKey;
                return (
                  <Pressable
                    key={reasonKey}
                    style={[
                      styles.reasonChip,
                      selected && styles.reasonChipSelected,
                    ]}
                    onPress={() => setSelectedReason(reasonKey)}
                    disabled={isSubmitting}
                  >
                    <Text
                      style={[
                        styles.reasonText,
                        selected && styles.reasonTextSelected,
                      ]}
                    >
                      {t(`moderation.reasons.${reasonKey}`)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              style={styles.detailsInput}
              value={details}
              onChangeText={setDetails}
              placeholder={t('moderation.detailsPlaceholder')}
              placeholderTextColor={StitchColors.onSurfaceMuted}
              multiline
              maxLength={500}
              editable={!isSubmitting}
            />

            <Pressable
              style={styles.checkboxRow}
              onPress={() => setAlsoBlock((prev) => !prev)}
              disabled={isSubmitting}
            >
              <View
                style={[styles.checkbox, alsoBlock && styles.checkboxChecked]}
              >
                {alsoBlock && <Text style={styles.checkmark}>✓</Text>}
              </View>
              <Text style={styles.checkboxLabel}>
                {t('moderation.alsoBlock')}
              </Text>
            </Pressable>

            {errorMessage && (
              <Text style={styles.errorText}>{errorMessage}</Text>
            )}

            <View style={styles.actions}>
              <Pressable
                style={[styles.reportBtn, isSubmitting && styles.disabledBtn]}
                onPress={handleReport}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.reportBtnText}>
                    {t('moderation.submitReport')}
                  </Text>
                )}
              </Pressable>

              <Pressable
                style={[styles.blockOnlyBtn, isSubmitting && styles.disabledBtn]}
                onPress={handleBlockOnly}
                disabled={isSubmitting}
              >
                <Ban size={15} color="#FCA5A5" />
                <Text style={styles.blockOnlyText}>
                  {t('moderation.blockOnly')}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 7, 10, 0.82)',
    justifyContent: 'center',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: StitchSpacing.pageMargin,
  },
  card: {
    backgroundColor: StitchColors.surfaceContainer,
    borderRadius: StitchRadii.lg,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    padding: StitchSpacing.lg,
    gap: StitchSpacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: StitchColors.onSurface,
    flexShrink: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: StitchColors.onSurfaceMuted,
  },
  reasonsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reasonChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  reasonChipSelected: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderColor: '#EF4444',
  },
  reasonText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
  },
  reasonTextSelected: {
    color: '#FCA5A5',
  },
  detailsInput: {
    minHeight: 84,
    maxHeight: 140,
    backgroundColor: StitchColors.surface,
    borderRadius: StitchRadii.md,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    padding: 12,
    color: StitchColors.onSurface,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    backgroundColor: StitchColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  checkmark: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  checkboxLabel: {
    fontSize: 13,
    color: StitchColors.onSurface,
    flex: 1,
  },
  errorText: {
    fontSize: 13,
    color: '#FCA5A5',
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  reportBtn: {
    height: 48,
    borderRadius: StitchRadii.full,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  blockOnlyBtn: {
    height: 44,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  blockOnlyText: {
    color: '#FCA5A5',
    fontSize: 14,
    fontWeight: '600',
  },
  disabledBtn: {
    opacity: 0.6,
  },
});
