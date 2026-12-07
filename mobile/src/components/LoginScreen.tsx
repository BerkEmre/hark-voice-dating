import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import {
  GoogleSignin,
  isSuccessResponse,
} from '@react-native-google-signin/google-signin';
import {
  GoogleAuthProvider,
  OAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { Mail, X } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { GOOGLE_WEB_CLIENT_ID, firebaseAuth } from '../config/firebase';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../constants';
import { type SupportedLanguage } from '../i18n';
import { StitchColors, StitchRadii, StitchSpacing } from '../theme/tokens';
import {
  AmbientGlow,
  AppleLogoIcon,
  GoogleLogoIcon,
  GradientButton,
  LanguagePill,
  HarkLogo,
} from './StitchUI';

export function LoginScreen() {
  const { t, i18n } = useTranslation();
  const currentLanguage: SupportedLanguage =
    i18n.language === 'tr' || i18n.language === 'es' ? i18n.language : 'en';

  const [emailModalVisible, setEmailModalVisible] = useState(false);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (GOOGLE_WEB_CLIENT_ID) {
      GoogleSignin.configure({
        webClientId: GOOGLE_WEB_CLIENT_ID,
      });
    }
  }, []);

  const handleEmailAuth = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage(t('auth.missingFields'));
      setInfoMessage(null);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(firebaseAuth, trimmedEmail, password);
      } else {
        await createUserWithEmailAndPassword(
          firebaseAuth,
          trimmedEmail,
          password,
        );
      }
      setEmailModalVisible(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage(t('auth.enterEmailForReset'));
      setInfoMessage(null);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      await sendPasswordResetEmail(firebaseAuth, trimmedEmail);
      setInfoMessage(t('auth.resetSent'));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    if (Platform.OS !== 'ios') {
      setErrorMessage(t('auth.appleUnavailable'));
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const rawNonce = Crypto.randomUUID();
      const hashedNonce = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        rawNonce,
      );

      const appleCredential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });

      if (!appleCredential.identityToken) {
        throw new Error('Apple identity token is missing.');
      }

      const provider = new OAuthProvider('apple.com');
      const credential = provider.credential({
        idToken: appleCredential.identityToken,
        rawNonce,
      });

      await signInWithCredential(firebaseAuth, credential);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'ERR_REQUEST_CANCELED') {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!GOOGLE_WEB_CLIENT_ID) {
      setErrorMessage(t('auth.googleNotConfigured'));
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      await GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });
      const response = await GoogleSignin.signIn();
      if (isSuccessResponse(response) && response.data.idToken) {
        const credential = GoogleAuthProvider.credential(
          response.data.idToken,
        );
        await signInWithCredential(firebaseAuth, credential);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <AmbientGlow variant="purple" />

      {/* Top Bar: Language Pill Selector */}
      <View style={styles.header}>
        <LanguagePill currentLanguage={currentLanguage} />
      </View>

      {/* Centerpiece: Hark Heart & Voice Logo & Tagline */}
      <View style={styles.heroCenter}>
        <HarkLogo size={112} />
        <View style={styles.titleBlock}>
          <Text style={styles.brandTitle}>Hark</Text>
          <Text style={styles.tagline}>{t('lobby.tagline')}</Text>
        </View>
      </View>

      {/* Bottom Auth Actions */}
      <View style={styles.footer}>
        {errorMessage && !emailModalVisible && (
          <View style={[styles.banner, styles.errorBanner]}>
            <Text style={styles.errorBannerText}>{errorMessage}</Text>
          </View>
        )}

        <Pressable
          style={({ pressed }) => [
            styles.applePillBtn,
            pressed && styles.pressedScale,
            isLoading && styles.disabledBtn,
          ]}
          onPress={handleAppleSignIn}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color={StitchColors.onWhitePill} />
          ) : (
            <>
              <AppleLogoIcon />
              <Text style={styles.applePillText}>
                {t('auth.continueWithApple')}
              </Text>
            </>
          )}
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.googlePillBtn,
            pressed && styles.pressedScale,
            isLoading && styles.disabledBtn,
          ]}
          onPress={handleGoogleSignIn}
          disabled={isLoading}
        >
          <GoogleLogoIcon />
          <Text style={styles.googlePillText}>
            {t('auth.continueWithGoogle')}
          </Text>
        </Pressable>

        <Pressable
          style={styles.emailLinkBtn}
          onPress={() => {
            setErrorMessage(null);
            setInfoMessage(null);
            setEmailModalVisible(true);
          }}
          disabled={isLoading}
        >
          <Mail size={15} color={StitchColors.onSurfaceMuted} />
          <Text style={styles.emailLinkText}>{t('auth.signInWithEmail')}</Text>
        </Pressable>

        <View style={styles.legalNotice}>
          <Text style={styles.legalText}>{t('legal.loginNoticePrefix')}</Text>
          <View style={styles.legalLinksRow}>
            <Pressable onPress={() => void Linking.openURL(TERMS_OF_SERVICE_URL)}>
              <Text style={styles.legalLink}>{t('legal.terms')}</Text>
            </Pressable>
            <Text style={styles.legalSeparator}>•</Text>
            <Pressable onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}>
              <Text style={styles.legalLink}>{t('legal.privacy')}</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Email Sign-In / Sign-Up Glass Modal */}
      <Modal
        visible={emailModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEmailModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.modalScroll}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {mode === 'signin'
                    ? t('auth.signInButton')
                    : t('auth.signUpButton')}
                </Text>
                <Pressable
                  style={styles.closeIconBtn}
                  onPress={() => setEmailModalVisible(false)}
                >
                  <X size={18} color={StitchColors.onSurfaceMuted} />
                </Pressable>
              </View>

              <View style={styles.tabRow}>
                <Pressable
                  style={[
                    styles.tabBtn,
                    mode === 'signin' && styles.tabBtnActive,
                  ]}
                  onPress={() => {
                    setMode('signin');
                    setErrorMessage(null);
                  }}
                >
                  <Text
                    style={[
                      styles.tabText,
                      mode === 'signin' && styles.tabTextActive,
                    ]}
                  >
                    {t('auth.signInTab')}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.tabBtn,
                    mode === 'signup' && styles.tabBtnActive,
                  ]}
                  onPress={() => {
                    setMode('signup');
                    setErrorMessage(null);
                  }}
                >
                  <Text
                    style={[
                      styles.tabText,
                      mode === 'signup' && styles.tabTextActive,
                    ]}
                  >
                    {t('auth.signUpTab')}
                  </Text>
                </Pressable>
              </View>

              {errorMessage && (
                <View style={[styles.banner, styles.errorBanner]}>
                  <Text style={styles.errorBannerText}>{errorMessage}</Text>
                </View>
              )}
              {infoMessage && (
                <View style={styles.banner}>
                  <Text style={styles.bannerText}>{infoMessage}</Text>
                </View>
              )}

              <Text style={styles.inputLabel}>{t('auth.emailLabel')}</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder={t('auth.emailPlaceholder')}
                placeholderTextColor="rgba(148, 163, 184, 0.55)"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
              />

              <Text style={styles.inputLabel}>{t('auth.passwordLabel')}</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder={t('auth.passwordPlaceholder')}
                placeholderTextColor="rgba(148, 163, 184, 0.55)"
                secureTextEntry
              />

              {mode === 'signin' && (
                <Pressable
                  style={styles.forgotBtn}
                  onPress={handleForgotPassword}
                  disabled={isLoading}
                >
                  <Text style={styles.forgotText}>
                    {t('auth.forgotPassword')}
                  </Text>
                </Pressable>
              )}

              <GradientButton
                title={
                  mode === 'signin'
                    ? t('auth.signInButton')
                    : t('auth.signUpButton')
                }
                onPress={handleEmailAuth}
                loading={isLoading}
              />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: StitchColors.surface,
    justifyContent: 'space-between',
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingTop: StitchSpacing.sm,
    paddingBottom: StitchSpacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingTop: StitchSpacing.xs,
  },
  heroCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: StitchSpacing.xl,
    paddingVertical: StitchSpacing.section,
  },
  titleBlock: {
    alignItems: 'center',
    gap: StitchSpacing.md,
    maxWidth: 300,
  },
  brandTitle: {
    fontSize: 34,
    fontWeight: '700',
    color: StitchColors.onSurface,
    letterSpacing: -0.75,
  },
  tagline: {
    fontSize: 15,
    lineHeight: 22,
    color: StitchColors.onSurfaceMuted,
    textAlign: 'center',
  },
  footer: {
    gap: StitchSpacing.md,
    paddingBottom: StitchSpacing.sm,
  },
  applePillBtn: {
    width: '100%',
    height: 54,
    borderRadius: 27,
    backgroundColor: StitchColors.whitePill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: StitchSpacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  applePillText: {
    color: StitchColors.onWhitePill,
    fontSize: 15,
    fontWeight: '600',
  },
  googlePillBtn: {
    width: '100%',
    height: 54,
    borderRadius: 27,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: StitchSpacing.sm,
  },
  googlePillText: {
    color: StitchColors.onSurface,
    fontSize: 15,
    fontWeight: '600',
  },
  emailLinkBtn: {
    width: '100%',
    paddingVertical: StitchSpacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emailLinkText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  pressedScale: {
    transform: [{ scale: 0.97 }],
  },
  disabledBtn: {
    opacity: 0.55,
  },
  banner: {
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.4)',
    borderRadius: StitchRadii.md,
    padding: StitchSpacing.md,
    marginBottom: StitchSpacing.xs,
  },
  bannerText: {
    color: '#C7D2FE',
    fontSize: 13,
    textAlign: 'center',
  },
  errorBanner: {
    backgroundColor: StitchColors.errorBg,
    borderColor: StitchColors.errorBorder,
  },
  errorBannerText: {
    color: '#FCA5A5',
    fontSize: 13,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 9, 13, 0.78)',
    justifyContent: 'flex-end',
  },
  modalScroll: {
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: StitchColors.surfaceContainerSolid,
    borderTopLeftRadius: StitchRadii.xl,
    borderTopRightRadius: StitchRadii.xl,
    borderTopWidth: 1,
    borderColor: StitchColors.outlineGlass,
    padding: StitchSpacing.xl,
    paddingBottom: 36,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: StitchSpacing.lg,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: StitchColors.onSurface,
  },
  closeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: StitchColors.surface,
    borderRadius: StitchRadii.full,
    padding: 4,
    marginBottom: StitchSpacing.lg,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: StitchRadii.full,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: StitchColors.primary,
  },
  tabText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: StitchColors.onPrimary,
  },
  inputLabel: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  input: {
    backgroundColor: StitchColors.surface,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    borderRadius: StitchRadii.md,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: 13,
    color: StitchColors.onSurface,
    fontSize: 15,
    marginBottom: StitchSpacing.md,
  },
  forgotBtn: {
    alignSelf: 'flex-end',
    marginBottom: StitchSpacing.lg,
  },
  forgotText: {
    color: StitchColors.onPrimaryContainer,
    fontSize: 13,
    fontWeight: '600',
  },
  legalNotice: {
    alignItems: 'center',
    gap: 4,
    marginTop: StitchSpacing.sm,
  },
  legalText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 11,
    textAlign: 'center',
  },
  legalLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legalLink: {
    color: StitchColors.onPrimaryContainer,
    fontSize: 12,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  legalSeparator: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 12,
  },
});
