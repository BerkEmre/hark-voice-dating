import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ArrowLeft, Calendar, LogOut, Minus, Plus, Trash2 } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import {
  INTEREST_KEYS,
  PRIVACY_POLICY_URL,
  TERMS_OF_SERVICE_URL,
} from '../constants';
import { upsertMyProfile } from '../services/api';
import { StitchColors, StitchRadii, StitchSpacing } from '../theme/tokens';
import type { Gender, InterestedIn, ProfileResponse } from '../types';
import { AmbientGlow, GradientButton } from './StitchUI';

type MatchLanguage = 'tr' | 'en' | 'es' | 'any';

interface ProfileScreenProps {
  serverUrl: string;
  initialProfile: ProfileResponse | null;
  isEditing: boolean;
  onSaved: (profile: ProfileResponse) => void;
  onCancel?: () => void;
  onSignOut?: () => void;
  onDeleteAccount?: () => Promise<void>;
}

function parseBirthDateParts(birthDate?: string): {
  day: string;
  month: string;
  year: string;
} {
  if (!birthDate) return { day: '', month: '', year: '' };
  const parts = birthDate.split('-');
  if (parts.length !== 3) return { day: '', month: '', year: '' };
  return {
    year: parts[0] ?? '',
    month: parts[1] ?? '',
    day: parts[2] ?? '',
  };
}

function computeAgeFromParts(
  dayStr: string,
  monthStr: string,
  yearStr: string,
): { isoDate: string; age: number } | null {
  const day = Number.parseInt(dayStr, 10);
  const month = Number.parseInt(monthStr, 10);
  const year = Number.parseInt(yearStr, 10);

  if (
    Number.isNaN(day) ||
    Number.isNaN(month) ||
    Number.isNaN(year) ||
    yearStr.length !== 4 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return null;
  }

  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const currentMonth = now.getUTCMonth() + 1;
  const currentDay = now.getUTCDate();
  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age -= 1;
  }

  const isoDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { isoDate, age };
}

export function ProfileScreen({
  serverUrl,
  initialProfile,
  isEditing,
  onSaved,
  onCancel,
  onSignOut,
  onDeleteAccount,
}: ProfileScreenProps) {
  const { t, i18n } = useTranslation();
  const initialParts = parseBirthDateParts(initialProfile?.birthDate);
  const defaultLang: MatchLanguage =
    initialProfile?.preferredLanguage ||
    (i18n.language === 'tr' || i18n.language === 'es' ? i18n.language : 'en');

  const [nickname, setNickname] = useState(initialProfile?.nickname ?? '');
  const [birthDay, setBirthDay] = useState(initialParts.day);
  const [birthMonth, setBirthMonth] = useState(initialParts.month);
  const [birthYear, setBirthYear] = useState(initialParts.year);
  const birthDayRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const birthMonthRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const birthYearRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [gender, setGender] = useState<Gender>(
    initialProfile?.gender ?? 'Female',
  );
  const [interestedIn, setInterestedIn] = useState<InterestedIn>(
    initialProfile?.interestedIn ?? 'Everyone',
  );
  const [minAge, setMinAge] = useState<number>(
    initialProfile?.minAgePreference ?? 22,
  );
  const [maxAge, setMaxAge] = useState<number>(
    initialProfile?.maxAgePreference ?? 35,
  );
  const [bio, setBio] = useState<string>(initialProfile?.bio ?? '');
  const [interests, setInterests] = useState<string[]>(
    initialProfile?.interests && initialProfile.interests.length > 0
      ? initialProfile.interests
      : ['Teknoloji'],
  );
  const [matchLanguage, setMatchLanguage] =
    useState<MatchLanguage>(defaultLang);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteConfirmKeyword = t('profile.deleteAccount.confirmKeyword');
  const isDeleteConfirmed =
    deleteConfirmText.trim().toUpperCase() === deleteConfirmKeyword.toUpperCase();

  const handleConfirmDeleteAccount = async () => {
    if (!onDeleteAccount || !isDeleteConfirmed || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteAccount();
      setDeleteModalVisible(false);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDeleting(false);
    }
  };

  const parsedBirth = useMemo(
    () => computeAgeFromParts(birthDay, birthMonth, birthYear),
    [birthDay, birthMonth, birthYear],
  );

  const toggleInterest = (interest: string) => {
    setInterests((prev) =>
      prev.includes(interest)
        ? prev.filter((item) => item !== interest)
        : [...prev, interest],
    );
  };

  const adjustMinAge = (delta: number) => {
    setMinAge((prev) => {
      const next = Math.max(18, Math.min(99, prev + delta));
      if (next > maxAge) {
        setMaxAge(next);
      }
      return next;
    });
  };

  const adjustMaxAge = (delta: number) => {
    setMaxAge((prev) => {
      const next = Math.max(18, Math.min(99, prev + delta));
      if (next < minAge) {
        setMinAge(next);
      }
      return next;
    });
  };

  const handleSave = async () => {
    const trimmedNickname = nickname.trim();
    if (!trimmedNickname) {
      setErrorMessage(t('profile.errors.nicknameRequired'));
      return;
    }

    if (!parsedBirth) {
      setErrorMessage(t('profile.errors.invalidBirthDate'));
      return;
    }

    if (parsedBirth.age < 18) {
      setErrorMessage(t('profile.errors.under18'));
      return;
    }

    if (minAge < 18 || maxAge > 99 || minAge > maxAge) {
      setErrorMessage(t('profile.errors.invalidAgeRange'));
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      const saved = await upsertMyProfile(serverUrl, {
        nickname: trimmedNickname,
        birthDate: parsedBirth.isoDate,
        gender,
        interestedIn,
        minAgePreference: minAge,
        maxAgePreference: maxAge,
        bio: bio.trim().slice(0, 150),
        interests,
        preferredLanguage: matchLanguage,
      });
      onSaved(saved);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const genderOptions: { value: Gender; label: string }[] = [
    { value: 'Female', label: t('profile.genderFemale') },
    { value: 'Male', label: t('profile.genderMale') },
    { value: 'NonBinary', label: t('profile.genderNonBinary') },
  ];

  const interestedOptions: { value: InterestedIn; label: string }[] = [
    { value: 'Female', label: t('profile.interestedFemale') },
    { value: 'Male', label: t('profile.interestedMale') },
    { value: 'Everyone', label: t('profile.interestedEveryone') },
  ];

  const languageOptions: { value: MatchLanguage; label: string }[] = [
    { value: 'tr', label: t('profile.langTurkish') },
    { value: 'en', label: t('profile.langEnglish') },
    { value: 'es', label: t('profile.langSpanish') },
    { value: 'any', label: t('profile.langAny') },
  ];

  const SLIDER_MIN_AGE = 18;
  const SLIDER_MAX_AGE = 80;

  const trackWidthRef = useRef<number>(0);
  const startXRef = useRef<number>(0);
  const activeThumbRef = useRef<'min' | 'max' | null>(null);
  const minAgeRef = useRef<number>(minAge);
  const maxAgeRef = useRef<number>(maxAge);
  minAgeRef.current = minAge;
  maxAgeRef.current = maxAge;

  const ageFromX = (x: number, width: number) => {
    const clamped = Math.max(0, Math.min(width, x));
    return Math.round(
      SLIDER_MIN_AGE + (clamped / width) * (SLIDER_MAX_AGE - SLIDER_MIN_AGE),
    );
  };

  const ageSliderPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        const width = trackWidthRef.current;
        if (width <= 0) return;

        const touchX = Math.max(0, Math.min(width, evt.nativeEvent.locationX));
        const minX =
          ((Math.min(SLIDER_MAX_AGE, Math.max(SLIDER_MIN_AGE, minAgeRef.current)) -
            SLIDER_MIN_AGE) /
            (SLIDER_MAX_AGE - SLIDER_MIN_AGE)) *
          width;
        const maxX =
          ((Math.min(SLIDER_MAX_AGE, Math.max(SLIDER_MIN_AGE, maxAgeRef.current)) -
            SLIDER_MIN_AGE) /
            (SLIDER_MAX_AGE - SLIDER_MIN_AGE)) *
          width;

        const distMin = Math.abs(touchX - minX);
        const distMax = Math.abs(touchX - maxX);
        const thumb: 'min' | 'max' =
          distMin < distMax
            ? 'min'
            : distMax < distMin
              ? 'max'
              : touchX <= minX
                ? 'min'
                : 'max';

        activeThumbRef.current = thumb;
        startXRef.current = touchX;

        const nextAge = ageFromX(touchX, width);
        if (thumb === 'min') {
          setMinAge(Math.max(SLIDER_MIN_AGE, Math.min(maxAgeRef.current, nextAge)));
        } else {
          setMaxAge(Math.min(SLIDER_MAX_AGE, Math.max(minAgeRef.current, nextAge)));
        }
      },
      onPanResponderMove: (_, gestureState) => {
        const width = trackWidthRef.current;
        if (width <= 0 || !activeThumbRef.current) return;

        const currentX = startXRef.current + gestureState.dx;
        const nextAge = ageFromX(currentX, width);
        if (activeThumbRef.current === 'min') {
          setMinAge(Math.max(SLIDER_MIN_AGE, Math.min(maxAgeRef.current, nextAge)));
        } else {
          setMaxAge(Math.min(SLIDER_MAX_AGE, Math.max(minAgeRef.current, nextAge)));
        }
      },
      onPanResponderRelease: () => {
        activeThumbRef.current = null;
      },
      onPanResponderTerminate: () => {
        activeThumbRef.current = null;
      },
    }),
  ).current;

  const minPercent = Math.min(
    100,
    Math.max(0, ((minAge - SLIDER_MIN_AGE) / (SLIDER_MAX_AGE - SLIDER_MIN_AGE)) * 100),
  );
  const maxPercent = Math.min(
    100,
    Math.max(
      minPercent,
      ((maxAge - SLIDER_MIN_AGE) / (SLIDER_MAX_AGE - SLIDER_MIN_AGE)) * 100,
    ),
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <AmbientGlow variant="purple" />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Top Utility Actions */}
        {isEditing && onCancel ? (
          <View style={styles.topUtilityRow}>
            <Pressable style={styles.utilityPill} onPress={onCancel}>
              <ArrowLeft size={15} color={StitchColors.onSurface} />
              <Text style={styles.utilityPillText}>
                {t('profile.backToLobby')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Top Progress & Header */}
        <View style={styles.headerBlock}>
          <View style={styles.stepRow}>
            <Text style={styles.monoBadgeMuted}>{t('profile.setupLabel')}</Text>
            <Text style={styles.monoBadgePrimary}>
              {isEditing ? t('profile.editingBadge') : t('profile.stepBadge')}
            </Text>
          </View>

          {/* Gradient Progress Bar */}
          <View style={styles.progressTrack}>
            <View style={styles.progressFill}>
              <Svg
                width="100%"
                height="100%"
                viewBox="0 0 100 10"
                preserveAspectRatio="none"
              >
                <Defs>
                  <LinearGradient id="progGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <Stop offset="0%" stopColor={StitchColors.indigo} />
                    <Stop offset="50%" stopColor={StitchColors.primary} />
                    <Stop offset="100%" stopColor={StitchColors.violet} />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="10" fill="url(#progGrad)" />
              </Svg>
            </View>
          </View>

          <Text style={styles.headline}>
            {isEditing ? t('profile.editTitle') : t('profile.completeTitle')}
          </Text>
        </View>

        {errorMessage && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{errorMessage}</Text>
          </View>
        )}

        {/* Main Form */}
        <View style={styles.formStack}>
          {/* Nickname */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('profile.nicknameLabel')}</Text>
            <TextInput
              style={styles.glassInput}
              value={nickname}
              onChangeText={setNickname}
              placeholder={t('profile.nicknamePlaceholder')}
              placeholderTextColor="rgba(148, 163, 184, 0.55)"
              maxLength={40}
            />
          </View>

          {/* Birth Date */}
          <View style={styles.fieldGroup}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>{t('profile.birthDateLabel')}</Text>
              <View
                style={[
                  styles.agePill,
                  parsedBirth && parsedBirth.age < 18 && styles.agePillInvalid,
                ]}
              >
                <Text
                  style={[
                    styles.agePillText,
                    parsedBirth &&
                      parsedBirth.age < 18 &&
                      styles.agePillTextInvalid,
                  ]}
                >
                  {parsedBirth
                    ? t('profile.agePreview', { age: parsedBirth.age })
                    : '18+'}
                </Text>
              </View>
            </View>
            <View style={styles.birthInputWrap}>
              <Calendar
                size={17}
                color={StitchColors.onSurfaceMuted}
                style={styles.calendarIcon}
              />
              <TextInput
                ref={birthDayRef}
                style={styles.datePartInput}
                value={birthDay}
                onChangeText={(v) => {
                  const digits = v.replace(/[^0-9]/g, '').slice(0, 2);
                  setBirthDay(digits);
                  if (digits.length === 2) {
                    birthMonthRef.current?.focus();
                  }
                }}
                placeholder={t('profile.dayPlaceholder')}
                placeholderTextColor="rgba(148, 163, 184, 0.5)"
                keyboardType="number-pad"
                maxLength={2}
              />
              <Text style={styles.dateSlash}>/</Text>
              <TextInput
                ref={birthMonthRef}
                style={styles.datePartInput}
                value={birthMonth}
                onChangeText={(v) => {
                  const digits = v.replace(/[^0-9]/g, '').slice(0, 2);
                  setBirthMonth(digits);
                  if (digits.length === 2) {
                    birthYearRef.current?.focus();
                  }
                }}
                onKeyPress={({ nativeEvent }) => {
                  if (nativeEvent.key === 'Backspace' && birthMonth.length === 0) {
                    birthDayRef.current?.focus();
                  }
                }}
                placeholder={t('profile.monthPlaceholder')}
                placeholderTextColor="rgba(148, 163, 184, 0.5)"
                keyboardType="number-pad"
                maxLength={2}
              />
              <Text style={styles.dateSlash}>/</Text>
              <TextInput
                ref={birthYearRef}
                style={[styles.datePartInput, styles.dateYearInput]}
                value={birthYear}
                onChangeText={(v) =>
                  setBirthYear(v.replace(/[^0-9]/g, '').slice(0, 4))
                }
                onKeyPress={({ nativeEvent }) => {
                  if (nativeEvent.key === 'Backspace' && birthYear.length === 0) {
                    birthMonthRef.current?.focus();
                  }
                }}
                placeholder={t('profile.yearPlaceholder')}
                placeholderTextColor="rgba(148, 163, 184, 0.5)"
                keyboardType="number-pad"
                maxLength={4}
              />
            </View>
          </View>

          {/* Gender Selector Pills */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('profile.genderLabel')}</Text>
            <View style={styles.gridThree}>
              {genderOptions.map((opt) => {
                const active = gender === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    style={[styles.pillToggle, active && styles.pillToggleActive]}
                    onPress={() => setGender(opt.value)}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[
                        styles.pillToggleText,
                        active && styles.pillToggleTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Interested In Pills */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('profile.interestedInLabel')}</Text>
            <View style={styles.gridThree}>
              {interestedOptions.map((opt) => {
                const active = interestedIn === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    style={[styles.pillToggle, active && styles.pillToggleActive]}
                    onPress={() => setInterestedIn(opt.value)}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[
                        styles.pillToggleText,
                        active && styles.pillToggleTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Age Range Glass Card */}
          <View style={styles.ageCard}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>{t('profile.ageRangeLabel')}</Text>
              <Text style={styles.monoBadgePrimary}>
                {minAge} – {maxAge}
              </Text>
            </View>

            {/* Dual-thumb interactive track */}
            <View
              style={styles.sliderTrackWrap}
              onLayout={(e) => {
                trackWidthRef.current = e.nativeEvent.layout.width;
              }}
              {...ageSliderPanResponder.panHandlers}
            >
              <View style={styles.sliderTrackBg} pointerEvents="none" />
              <View
                pointerEvents="none"
                style={[
                  styles.sliderTrackActive,
                  {
                    left: `${minPercent}%`,
                    width: `${Math.max(2, maxPercent - minPercent)}%`,
                  },
                ]}
              >
                <Svg
                  width="100%"
                  height="100%"
                  viewBox="0 0 100 10"
                  preserveAspectRatio="none"
                >
                  <Defs>
                    <LinearGradient id="rangeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <Stop offset="0%" stopColor={StitchColors.indigo} />
                      <Stop offset="50%" stopColor={StitchColors.primary} />
                      <Stop offset="100%" stopColor={StitchColors.violet} />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100" height="10" fill="url(#rangeGrad)" />
                </Svg>
              </View>
              <View
                pointerEvents="none"
                style={[
                  styles.sliderThumb,
                  styles.sliderThumbMin,
                  { left: `${minPercent}%` },
                ]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.sliderThumb,
                  styles.sliderThumbMax,
                  { left: `${maxPercent}%` },
                ]}
              />
            </View>

            <View style={styles.ageSteppersRow}>
              <View style={styles.stepperGroup}>
                <Text style={styles.stepperLabel}>
                  {t('profile.minAgeLabel')}
                </Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => adjustMinAge(-1)}
                  >
                    <Minus size={14} color={StitchColors.onSurface} />
                  </Pressable>
                  <Text style={styles.stepValue}>{minAge}</Text>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => adjustMinAge(1)}
                  >
                    <Plus size={14} color={StitchColors.onSurface} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.stepperGroup}>
                <Text style={styles.stepperLabel}>
                  {t('profile.maxAgeLabel')}
                </Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => adjustMaxAge(-1)}
                  >
                    <Minus size={14} color={StitchColors.onSurface} />
                  </Pressable>
                  <Text style={styles.stepValue}>{maxAge}</Text>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => adjustMaxAge(1)}
                  >
                    <Plus size={14} color={StitchColors.onSurface} />
                  </Pressable>
                </View>
              </View>
            </View>
          </View>

          {/* Short Bio */}
          <View style={styles.fieldGroup}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>{t('profile.bioLabel')}</Text>
              <Text style={styles.charCount}>{bio.length} / 150</Text>
            </View>
            <TextInput
              style={[styles.glassInput, styles.bioInput]}
              value={bio}
              onChangeText={(v) => setBio(v.slice(0, 150))}
              placeholder={t('profile.bioPlaceholder')}
              placeholderTextColor="rgba(148, 163, 184, 0.55)"
              multiline
              maxLength={150}
            />
          </View>

          {/* Selectable Interest Chips */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('profile.interestsLabel')}</Text>
            <View style={styles.chipsWrap}>
              {INTEREST_KEYS.map((interest) => {
                const selected = interests.includes(interest);
                return (
                  <Pressable
                    key={interest}
                    onPress={() => toggleInterest(interest)}
                    style={[
                      styles.interestChip,
                      selected && styles.interestChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.interestChipText,
                        selected && styles.interestChipTextSelected,
                      ]}
                    >
                      {t(`interests.${interest}`)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Match Language Preference */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('profile.matchLanguageLabel')}</Text>
            <View style={styles.chipsWrap}>
              {languageOptions.map((opt) => {
                const active = matchLanguage === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    style={[
                      styles.interestChip,
                      active && styles.interestChipSelected,
                    ]}
                    onPress={() => setMatchLanguage(opt.value)}
                  >
                    <Text
                      style={[
                        styles.interestChipText,
                        active && styles.interestChipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        {/* Primary Gradient CTA */}
        <View style={styles.footerCta}>
          <GradientButton
            title={
              isEditing ? t('profile.saveButton') : t('profile.saveAndEnter')
            }
            onPress={handleSave}
            loading={isSaving}
          />
          {onSignOut && (
            <Pressable style={styles.signOutButton} onPress={onSignOut}>
              <LogOut size={16} color="#FCA5A5" />
              <Text style={styles.signOutButtonText}>{t('lobby.signOut')}</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.legalLinksRow}>
          <Pressable onPress={() => void Linking.openURL(TERMS_OF_SERVICE_URL)}>
            <Text style={styles.legalLinkText}>{t('legal.terms')}</Text>
          </Pressable>
          <Text style={styles.legalSeparator}>•</Text>
          <Pressable onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}>
            <Text style={styles.legalLinkText}>{t('legal.privacy')}</Text>
          </Pressable>
        </View>

        {onDeleteAccount && (
          <View style={styles.dangerZone}>
            <Text style={styles.dangerZoneTitle}>
              {t('profile.deleteAccount.sectionTitle')}
            </Text>
            <Text style={styles.dangerZoneHint}>
              {t('profile.deleteAccount.sectionHint')}
            </Text>
            <Pressable
              style={styles.deleteAccountTrigger}
              onPress={() => {
                setDeleteConfirmText('');
                setDeleteError(null);
                setDeleteModalVisible(true);
              }}
            >
              <Trash2 size={14} color="#F87171" />
              <Text style={styles.deleteAccountTriggerText}>
                {t('profile.deleteAccount.button')}
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={deleteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isDeleting) setDeleteModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.deleteModalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.deleteModalCard}>
            <Text style={styles.deleteModalTitle}>
              {t('profile.deleteAccount.modalTitle')}
            </Text>
            <Text style={styles.deleteModalBody}>
              {t('profile.deleteAccount.modalBody', {
                keyword: deleteConfirmKeyword,
              })}
            </Text>
            <TextInput
              style={styles.deleteConfirmInput}
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              placeholder={deleteConfirmKeyword}
              placeholderTextColor={StitchColors.onSurfaceMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!isDeleting}
            />
            {deleteError && (
              <Text style={styles.deleteErrorText}>{deleteError}</Text>
            )}
            <View style={styles.deleteModalActions}>
              <Pressable
                style={styles.deleteCancelBtn}
                onPress={() => setDeleteModalVisible(false)}
                disabled={isDeleting}
              >
                <Text style={styles.deleteCancelText}>
                  {t('profile.cancelButton')}
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.deleteConfirmBtn,
                  (!isDeleteConfirmed || isDeleting) &&
                    styles.deleteConfirmBtnDisabled,
                ]}
                onPress={handleConfirmDeleteAccount}
                disabled={!isDeleteConfirmed || isDeleting}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.deleteConfirmBtnText}>
                    {t('profile.deleteAccount.confirmButton')}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: StitchColors.surface,
  },
  scrollContent: {
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingTop: StitchSpacing.md,
    paddingBottom: 40,
    gap: StitchSpacing.lg,
  },
  topUtilityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  utilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  utilityPillText: {
    color: StitchColors.onSurface,
    fontSize: 13,
    fontWeight: '600',
  },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.errorBg,
    borderWidth: 1,
    borderColor: StitchColors.errorBorder,
  },
  signOutButtonText: {
    color: '#FCA5A5',
    fontSize: 14,
    fontWeight: '600',
  },
  headerBlock: {
    gap: StitchSpacing.md,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monoBadgeMuted: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.onSurfaceMuted,
  },
  monoBadgePrimary: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: StitchColors.onPrimaryContainer,
  },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
    overflow: 'hidden',
  },
  progressFill: {
    width: '80%',
    height: '100%',
    borderRadius: StitchRadii.full,
    overflow: 'hidden',
  },
  headline: {
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    fontWeight: '600',
    color: StitchColors.onSurface,
  },
  errorBanner: {
    backgroundColor: StitchColors.errorBg,
    borderWidth: 1,
    borderColor: StitchColors.errorBorder,
    borderRadius: StitchRadii.md,
    padding: StitchSpacing.md,
  },
  errorBannerText: {
    color: '#FCA5A5',
    fontSize: 13,
    textAlign: 'center',
  },
  formStack: {
    gap: StitchSpacing.lg,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: StitchColors.onSurfaceMuted,
  },
  charCount: {
    fontSize: 11,
    color: StitchColors.onSurfaceMuted,
  },
  glassInput: {
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    borderRadius: StitchRadii.md,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: 13,
    color: StitchColors.onSurface,
    fontSize: 15,
  },
  bioInput: {
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 13,
    lineHeight: 18,
  },
  agePill: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(124, 58, 237, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(124, 58, 237, 0.5)',
  },
  agePillInvalid: {
    backgroundColor: StitchColors.errorBg,
    borderColor: StitchColors.errorBorder,
  },
  agePillText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: StitchColors.onPrimaryContainer,
  },
  agePillTextInvalid: {
    color: '#FCA5A5',
  },
  birthInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    borderRadius: StitchRadii.md,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: 11,
    gap: 6,
  },
  calendarIcon: {
    marginRight: 6,
  },
  datePartInput: {
    minWidth: 34,
    textAlign: 'center',
    color: StitchColors.onSurface,
    fontSize: 15,
    fontWeight: '500',
    paddingVertical: 2,
  },
  dateYearInput: {
    minWidth: 52,
  },
  dateSlash: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 15,
  },
  gridThree: {
    flexDirection: 'row',
    gap: StitchSpacing.sm,
  },
  pillToggle: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillToggleActive: {
    backgroundColor: 'rgba(124, 58, 237, 0.25)',
    borderColor: StitchColors.primary,
  },
  pillToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
  },
  pillToggleTextActive: {
    color: StitchColors.onPrimaryContainer,
  },
  ageCard: {
    borderRadius: StitchRadii.xl,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    padding: StitchSpacing.lg,
    gap: StitchSpacing.md,
  },
  sliderTrackWrap: {
    height: 36,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrackBg: {
    width: '100%',
    height: 6,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
  },
  sliderTrackActive: {
    position: 'absolute',
    height: 6,
    borderRadius: StitchRadii.full,
    overflow: 'hidden',
  },
  sliderThumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: StitchColors.whitePill,
    borderWidth: 2,
    marginLeft: -10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  sliderThumbMin: {
    borderColor: StitchColors.primary,
  },
  sliderThumbMax: {
    borderColor: StitchColors.violet,
  },
  ageSteppersRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: StitchSpacing.md,
  },
  stepperGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: StitchColors.surface,
    borderRadius: StitchRadii.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  stepperLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: StitchRadii.sm,
    backgroundColor: StitchColors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    fontSize: 14,
    fontWeight: '600',
    color: StitchColors.onSurface,
    minWidth: 22,
    textAlign: 'center',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: StitchSpacing.sm,
  },
  interestChip: {
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: 8,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  interestChipSelected: {
    backgroundColor: 'rgba(124, 58, 237, 0.25)',
    borderColor: StitchColors.primary,
  },
  interestChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
  },
  interestChipTextSelected: {
    color: StitchColors.onPrimaryContainer,
  },
  footerCta: {
    paddingTop: StitchSpacing.sm,
    gap: StitchSpacing.md,
  },
  legalLinksRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    paddingTop: StitchSpacing.xs,
  },
  legalLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onSurfaceMuted,
    textDecorationLine: 'underline',
  },
  legalSeparator: {
    fontSize: 12,
    color: StitchColors.onSurfaceMuted,
  },
  dangerZone: {
    marginTop: StitchSpacing.xl,
    padding: StitchSpacing.lg,
    borderRadius: StitchRadii.lg,
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.22)',
    gap: 8,
  },
  dangerZoneTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: '#F87171',
  },
  dangerZoneHint: {
    fontSize: 12,
    lineHeight: 18,
    color: StitchColors.onSurfaceMuted,
  },
  deleteAccountTrigger: {
    marginTop: 4,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  deleteAccountTriggerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FCA5A5',
  },
  deleteModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 7, 10, 0.85)',
    justifyContent: 'center',
    padding: StitchSpacing.pageMargin,
  },
  deleteModalCard: {
    backgroundColor: StitchColors.surfaceContainer,
    borderRadius: StitchRadii.lg,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    padding: StitchSpacing.lg,
    gap: StitchSpacing.md,
  },
  deleteModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FCA5A5',
  },
  deleteModalBody: {
    fontSize: 13,
    lineHeight: 20,
    color: StitchColors.onSurfaceMuted,
  },
  deleteConfirmInput: {
    height: 46,
    borderRadius: StitchRadii.md,
    backgroundColor: StitchColors.surface,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    paddingHorizontal: 14,
    color: StitchColors.onSurface,
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 1,
  },
  deleteErrorText: {
    fontSize: 13,
    color: '#FCA5A5',
  },
  deleteModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  deleteCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: StitchColors.onSurface,
  },
  deleteConfirmBtn: {
    flex: 1.3,
    height: 44,
    borderRadius: StitchRadii.full,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteConfirmBtnDisabled: {
    opacity: 0.4,
  },
  deleteConfirmBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
