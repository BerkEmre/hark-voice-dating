import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  SUPPORTED_LANGUAGES,
  setAppLanguage,
  type SupportedLanguage,
} from '../i18n';
import { StitchColors, StitchRadii, StitchSpacing } from '../theme/tokens';

export function formatTimerMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AmbientGlow({
  variant = 'purple',
}: {
  variant?: 'purple' | 'coral' | 'teal';
}) {
  const primaryColor =
    variant === 'coral'
      ? StitchColors.coral
      : variant === 'teal'
        ? StitchColors.teal
        : StitchColors.primary;
  const secondaryColor =
    variant === 'coral'
      ? StitchColors.primary
      : variant === 'teal'
        ? StitchColors.indigo
        : StitchColors.indigo;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <RadialGradient id="glowTop" cx="50%" cy="28%" r="48%">
            <Stop offset="0%" stopColor={primaryColor} stopOpacity="0.24" />
            <Stop offset="60%" stopColor={primaryColor} stopOpacity="0.06" />
            <Stop offset="100%" stopColor={StitchColors.surface} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="glowBottom" cx="50%" cy="54%" r="45%">
            <Stop offset="0%" stopColor={secondaryColor} stopOpacity="0.18" />
            <Stop offset="65%" stopColor={secondaryColor} stopOpacity="0.04" />
            <Stop offset="100%" stopColor={StitchColors.surface} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx="195" cy="240" r="240" fill="url(#glowTop)" />
        <Circle cx="195" cy="450" r="220" fill="url(#glowBottom)" />
      </Svg>
    </View>
  );
}

export function LanguagePill({
  currentLanguage,
}: {
  currentLanguage: SupportedLanguage;
}) {
  return (
    <View style={styles.langPill}>
      {SUPPORTED_LANGUAGES.map((lang) => {
        const isActive = currentLanguage === lang;
        return (
          <Pressable
            key={lang}
            style={[styles.langBtn, isActive && styles.langBtnActive]}
            onPress={() => void setAppLanguage(lang)}
          >
            <Text
              style={[styles.langBtnText, isActive && styles.langBtnTextActive]}
            >
              {lang.toUpperCase()}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function GradientButton({
  title,
  onPress,
  disabled = false,
  loading = false,
  leftIcon,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const gradId = React.useId().replace(/:/g, '');

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.gradientBtnOuter,
        disabled && styles.gradientBtnDisabled,
        pressed && !disabled && styles.pressedScale,
        style,
      ]}
    >
      <View style={styles.gradientBtnClip} pointerEvents="none">
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <Defs>
            <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor={StitchColors.indigo} />
              <Stop offset="50%" stopColor={StitchColors.primary} />
              <Stop offset="100%" stopColor={StitchColors.violet} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradId})`} />
        </Svg>
      </View>
      {loading ? (
        <ActivityIndicator color={StitchColors.onPrimary} />
      ) : (
        <View style={styles.gradientBtnContent}>
          {leftIcon}
          <Text style={styles.gradientBtnText} numberOfLines={1}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const HARK_LOGO_SOURCE = require('../../assets/hark-logo.jpg');

export function HarkLogo({ size = 112 }: { size?: number }) {
  return (
    <View
      style={[
        styles.harkLogoOuter,
        {
          width: size,
          height: size,
          borderRadius: StitchRadii.xl,
        },
      ]}
    >
      <View
        style={[
          styles.harkLogoClip,
          {
            borderRadius: StitchRadii.xl,
          },
        ]}
      >
        <Image
          source={HARK_LOGO_SOURCE}
          style={styles.harkLogoImage}
          resizeMode="cover"
        />
      </View>
    </View>
  );
}

export function SplashScreenView({ tagline }: { tagline: string }) {
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const createDotAnim = (val: Animated.Value, delayMs: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delayMs),
          Animated.timing(val, {
            toValue: 1,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0.35,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );

    const a1 = createDotAnim(dot1, 0);
    const a2 = createDotAnim(dot2, 250);
    const a3 = createDotAnim(dot3, 500);
    a1.start();
    a2.start();
    a3.start();

    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [dot1, dot2, dot3]);

  return (
    <View style={styles.splashContainer}>
      <AmbientGlow variant="purple" />

      <View style={styles.splashSpacer} />

      <View style={styles.splashCenter}>
        <HarkLogo size={128} />
        <View style={styles.splashTextBlock}>
          <Text style={styles.splashTitle}>Hark</Text>
          <Text style={styles.splashTagline}>{tagline}</Text>
        </View>
      </View>

      <View style={styles.splashFooter}>
        <View style={styles.splashDotsRow}>
          <Animated.View
            style={[
              styles.splashDot,
              { backgroundColor: StitchColors.coral, opacity: dot1 },
            ]}
          />
          <Animated.View
            style={[
              styles.splashDot,
              { backgroundColor: StitchColors.primary, opacity: dot2 },
            ]}
          />
          <Animated.View
            style={[
              styles.splashDot,
              { backgroundColor: StitchColors.teal, opacity: dot3 },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

export function AudioWaveLogo({ size = 112 }: { size?: number }) {
  const bars = [
    useRef(new Animated.Value(0.6)).current,
    useRef(new Animated.Value(0.9)).current,
    useRef(new Animated.Value(1)).current,
    useRef(new Animated.Value(0.8)).current,
    useRef(new Animated.Value(0.55)).current,
  ];

  useEffect(() => {
    const anims = bars.map((val, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 140),
          Animated.timing(val, {
            toValue: 1,
            duration: 750,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0.48,
            duration: 750,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, []);

  const barHeights = [18, 34, 46, 30, 16];
  const barColors = ['#6366F1', '#6E52F3', '#7C3AED', '#9248F2', '#A855F7'];

  return (
    <View
      style={[
        styles.waveLogoCircle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
      ]}
    >
      <View style={styles.waveBarsRow}>
        {bars.map((anim, i) => (
          <Animated.View
            key={i}
            style={[
              styles.waveBar,
              {
                height: barHeights[i],
                backgroundColor: barColors[i],
                transform: [{ scaleY: anim }],
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

export function AppleLogoIcon({ color = StitchColors.onWhitePill }: { color?: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        fill={color}
        d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"
      />
    </Svg>
  );
}

export function GoogleLogoIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        fill="#EA4335"
        d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.77 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.91 6.16-4.91z"
      />
      <Path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.52-1.14 2.81-2.4 3.68l3.71 2.88c2.17-2 3.71-4.94 3.71-8.8z"
      />
      <Path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <Path
        fill="#34A853"
        d="M12 23c3.24 0 5.95-1.08 7.93-2.91l-3.71-2.88c-1.08.72-2.45 1.16-4.22 1.16-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  langBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: StitchRadii.full,
  },
  langBtnActive: {
    backgroundColor: StitchColors.primary,
  },
  langBtnText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: StitchColors.onSurfaceMuted,
  },
  langBtnTextActive: {
    color: StitchColors.onPrimary,
  },
  gradientBtnOuter: {
    width: '100%',
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: StitchColors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 8,
  },
  gradientBtnClip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 27,
    overflow: 'hidden',
  },
  gradientBtnDisabled: {
    opacity: 0.45,
  },
  pressedScale: {
    transform: [{ scale: 0.97 }],
  },
  gradientBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  gradientBtnText: {
    color: StitchColors.onPrimary,
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0,
  },
  waveLogoCircle: {
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlassStrong,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: StitchColors.primary,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.38,
    shadowRadius: 24,
    elevation: 12,
  },
  waveBarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 48,
  },
  waveBar: {
    width: 5,
    borderRadius: 2.5,
  },
  harkLogoOuter: {
    backgroundColor: StitchColors.surface,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 12,
  },
  harkLogoClip: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  harkLogoImage: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.22 }],
  },
  splashContainer: {
    flex: 1,
    backgroundColor: StitchColors.surface,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingVertical: StitchSpacing.xl,
  },
  splashSpacer: {
    height: 40,
  },
  splashCenter: {
    alignItems: 'center',
    gap: StitchSpacing.xl,
  },
  splashTextBlock: {
    alignItems: 'center',
    gap: StitchSpacing.sm,
    maxWidth: 300,
  },
  splashTitle: {
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.75,
    fontWeight: '700',
    color: StitchColors.onSurface,
  },
  splashTagline: {
    fontSize: 15,
    lineHeight: 22,
    color: StitchColors.onSurfaceMuted,
    textAlign: 'center',
  },
  splashFooter: {
    paddingBottom: StitchSpacing.xl,
    alignItems: 'center',
  },
  splashDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
  },
  splashDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
