export type AppScreenState =
  | 'lobby'
  | 'searching'
  | 'incoming-match'
  | 'ringing-waiting'
  | 'in-room'
  | 'voting'
  | 'chat';

export type Gender = 'Male' | 'Female' | 'NonBinary';
export type InterestedIn = 'Male' | 'Female' | 'Everyone';

export interface FloatingReaction {
  id: number;
  emoji: string;
  leftPercent: number;
}

export interface ChatMessage {
  id: number;
  senderNickname: string;
  message: string;
  timestamp: string;
  isSelf: boolean;
}

export interface ProfileResponse {
  id?: string;
  firebaseUid?: string;
  email?: string;
  nickname?: string;
  birthDate?: string;
  gender?: Gender;
  interestedIn?: InterestedIn;
  minAgePreference?: number;
  maxAgePreference?: number;
  bio?: string;
  interests?: string[];
  preferredLanguage?: 'tr' | 'en' | 'es' | 'any';
  isProfileComplete: boolean;
  createdAt?: string;
}

export interface UpsertProfilePayload {
  nickname: string;
  birthDate: string;
  gender: Gender;
  interestedIn: InterestedIn;
  minAgePreference: number;
  maxAgePreference: number;
  bio: string;
  interests: string[];
  preferredLanguage: 'tr' | 'en' | 'es' | 'any';
}

export type QueueMode = 'random' | 'waiting';

export interface WaitingUser {
  userId: string;
  nickname: string;
  age: number;
  bio: string;
  interests: string[];
  sharedInterestsCount: number;
}

export interface IncomingDirectInvite {
  inviteId: string;
  fromNickname: string;
  fromAge: number;
  fromBio: string;
  sharedInterests: string[];
  remainingSeconds: number;
}

export interface OutgoingDirectInvite {
  inviteId?: string;
  targetUserId: string;
  targetNickname: string;
}

export interface LastMatchedOpponent {
  userId: string;
  nickname: string;
  roomId: string;
}
