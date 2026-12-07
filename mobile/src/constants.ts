import i18n from './i18n';

export const DEFAULT_SERVER_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5016';

export const PRIVACY_POLICY_URL =
  'https://berkemre.github.io/hark-voice-dating/privacy.html';

export const TERMS_OF_SERVICE_URL =
  'https://berkemre.github.io/hark-voice-dating/terms.html';

export const INTEREST_KEYS = [
  'Teknoloji',
  'Müzik',
  'Felsefe',
  'Sinema',
  'Psikoloji',
  'Oyun',
  'Seyahat',
] as const;

export const REACTION_EMOJIS = ['❤️', '😂', '👏', '🔥', '🤔'] as const;

export const ICEBREAKER_PROMPT_COUNT = 15;

export function formatSessionEndReason(reason: string): string {
  switch (reason) {
    case 'completed':
      return i18n.t('sessionEnd.completed');
    case 'declined':
      return i18n.t('sessionEnd.declined');
    case 'vote_timeout':
      return i18n.t('sessionEnd.voteTimeout');
    case 'opponent_disconnected':
    case 'opponent_left':
      return i18n.t('sessionEnd.opponentLeft');
    case 'left':
      return i18n.t('sessionEnd.left');
    default:
      return i18n.t('sessionEnd.default', { reason });
  }
}
