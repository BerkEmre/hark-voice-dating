import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  type AppStateStatus,
  Easing,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr';
import { AudioSession } from '@livekit/react-native';
import { Room } from 'livekit-client';
import {
  Mic,
  Pencil,
  Send,
  Server,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import './src/i18n';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_SERVER_URL,
  ICEBREAKER_PROMPT_COUNT,
  INTEREST_KEYS,
  formatSessionEndReason,
} from './src/constants';
import {
  type SupportedLanguage,
} from './src/i18n';
import { LoginScreen } from './src/components/LoginScreen';
import { ProfileScreen } from './src/components/ProfileScreen';
import { SonarRadar, VoiceRoomView } from './src/components/RadarAndRoomViews';
import {
  DirectInviteModal,
  WaitingUsersList,
} from './src/components/WaitingListViews';
import {
  AmbientGlow,
  GradientButton,
  LanguagePill,
  SplashScreenView,
} from './src/components/StitchUI';
import { StitchColors, StitchRadii, StitchSpacing } from './src/theme/tokens';
import { firebaseAuth, getFirebaseIdToken } from './src/config/firebase';
import {
  deleteMyAccount,
  fetchMyProfile,
  unregisterDeviceToken,
} from './src/services/api';
import { ReportBlockModal } from './src/components/ReportBlockModal';
import {
  clearPendingMatchCall,
  endNativeCall,
  getPendingMatchCall,
  initializeCallNotificationListeners,
  savePendingMatchCall,
} from './src/services/callNotificationService';
import type {
  AppScreenState,
  ChatMessage,
  FloatingReaction,
  IncomingDirectInvite,
  LastMatchedOpponent,
  OutgoingDirectInvite,
  ProfileResponse,
  QueueMode,
  WaitingUser,
} from './src/types';

function normalizeHubUrl(serverUrl: string): string {
  const trimmed = serverUrl.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/hubs/match') ? trimmed : `${trimmed}/hubs/match`;
}

function FloatingEmojiItem({ item }: { item: FloatingReaction }) {
  const translateY = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -240,
        duration: 1900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.delay(1100),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [opacity, translateY]);

  return (
    <Animated.Text
      style={[
        styles.floatingEmoji,
        {
          left: `${item.leftPercent}%`,
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      {item.emoji}
    </Animated.Text>
  );
}

function HarkApp() {
  const { t, i18n } = useTranslation();
  const currentLanguage: SupportedLanguage =
    i18n.language === 'tr' || i18n.language === 'es' ? i18n.language : 'en';
  const rawPrompts = t('icebreakers.prompts', { returnObjects: true });
  const icebreakerPrompts = Array.isArray(rawPrompts)
    ? (rawPrompts as string[])
    : [];

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [userProfile, setUserProfile] = useState<ProfileResponse | null>(null);
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(false);
  const [isEditingProfile, setIsEditingProfile] = useState<boolean>(false);

  const [screenState, setScreenState] = useState<AppScreenState>('lobby');
  const [showServerStatus, setShowServerStatus] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(false);

  const [nickname, setNickname] = useState<string>('');
  const [selectedInterests, setSelectedInterests] = useState<string[]>(['Teknoloji']);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Room state
  const [roomId, setRoomId] = useState<string>('');
  const [opponentUserId, setOpponentUserId] = useState<string>('');
  const [opponentNickname, setOpponentNickname] = useState<string>('');
  const [opponentAge, setOpponentAge] = useState<number | null>(null);
  const [opponentBio, setOpponentBio] = useState<string>('');
  const [lastMatchedOpponent, setLastMatchedOpponent] =
    useState<LastMatchedOpponent | null>(null);
  const [moderationTarget, setModerationTarget] = useState<{
    userId: string;
    nickname: string;
    roomId?: string;
  } | null>(null);
  const currentOpponentRef = useRef<LastMatchedOpponent | null>(null);
  const [currentTurn, setCurrentTurn] = useState<number>(1);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isSpeaker, setIsSpeaker] = useState<boolean>(false);
  const [promptIndex, setPromptIndex] = useState<number>(0);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [sentReactionNote, setSentReactionNote] = useState<string | null>(null);

  // Voting & Chat state
  const [voteRemainingSeconds, setVoteRemainingSeconds] = useState<number>(15);
  const [hasVoted, setHasVoted] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>('');

  // Dual-mode waiting list & direct invite state
  const [queueMode, setQueueMode] = useState<QueueMode>('random');
  const [isBrowsingWaiting, setIsBrowsingWaiting] = useState<boolean>(false);
  const [waitingUsers, setWaitingUsers] = useState<WaitingUser[]>([]);
  const [isWaitingListLoading, setIsWaitingListLoading] = useState<boolean>(false);
  const [outgoingInvite, setOutgoingInvite] = useState<OutgoingDirectInvite | null>(null);
  const [incomingDirectInvite, setIncomingDirectInvite] = useState<IncomingDirectInvite | null>(null);

  const connectionRef = useRef<HubConnection | null>(null);
  const livekitRoomRef = useRef<Room | null>(null);
  const reactionIdRef = useRef<number>(0);
  const chatIdRef = useRef<number>(0);
  const nicknameRef = useRef<string>('');
  const screenStateRef = useRef<AppScreenState>('lobby');
  const pendingCallUuidRef = useRef<string | null>(null);
  const pendingRoomIdRef = useRef<string>('');
  const outgoingInviteRef = useRef<OutgoingDirectInvite | null>(null);

  // Radar animation for searching state
  const radarPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    nicknameRef.current = nickname;
  }, [nickname]);

  useEffect(() => {
    screenStateRef.current = screenState;
  }, [screenState]);

  useEffect(() => {
    outgoingInviteRef.current = outgoingInvite;
  }, [outgoingInvite]);

  useEffect(() => {
    if (!incomingDirectInvite) return;

    const interval = setInterval(() => {
      setIncomingDirectInvite((prev) => {
        if (!prev) return null;
        if (prev.remainingSeconds <= 1) return null;
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [incomingDirectInvite?.inviteId]);

  const fetchCompatibleWaitingUsers = async (showLoader = false) => {
    const connection = connectionRef.current;
    if (!connection || connection.state !== HubConnectionState.Connected) {
      return;
    }

    if (showLoader) {
      setIsWaitingListLoading(true);
    }
    try {
      const users = await connection.invoke<WaitingUser[]>(
        'GetCompatibleWaitingUsers',
      );
      setWaitingUsers(Array.isArray(users) ? users : []);
    } catch (err) {
      console.warn('Failed to fetch waiting users:', err);
    } finally {
      if (showLoader) {
        setIsWaitingListLoading(false);
      }
    }
  };

  useEffect(() => {
    if (screenState === 'searching' && isConnected) {
      void fetchCompatibleWaitingUsers(queueMode === 'waiting');
    }
  }, [screenState, queueMode, isConnected]);

  useEffect(() => {
    if (screenState !== 'searching') {
      radarPulse.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.timing(radarPulse, {
        toValue: 1,
        duration: 1800,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();

    return () => loop.stop();
  }, [radarPulse, screenState]);

  useEffect(() => {
    if (screenState !== 'voting') return;

    const interval = setInterval(() => {
      setVoteRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(interval);
  }, [screenState]);

  const cleanupLiveKitRoom = async () => {
    const room = livekitRoomRef.current;
    livekitRoomRef.current = null;
    if (room) {
      await room.disconnect();
    }
    try {
      await AudioSession.stopAudioSession();
    } catch {
      // Ignore if audio session was not started
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
      setAuthUser(user);
      setIsAuthReady(true);
      if (!user) {
        setUserProfile(null);
        setIsProfileLoading(false);
        setIsEditingProfile(false);
        setScreenState('lobby');
        setIsConnected(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authUser) return;
    let cancelled = false;
    setIsProfileLoading(true);
    void fetchMyProfile(DEFAULT_SERVER_URL)
      .then((profile) => {
        if (cancelled) return;
        setUserProfile(profile);
        if (profile.isProfileComplete) {
          if (profile.nickname) {
            setNickname(profile.nickname);
          }
          if (profile.interests && profile.interests.length > 0) {
            setSelectedInterests(profile.interests);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUserProfile({ isProfileComplete: false });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsProfileLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authUser]);

  useEffect(() => {
    if (!authUser) {
      return;
    }

    let isDisposed = false;
    const hubUrl = normalizeHubUrl(DEFAULT_SERVER_URL);

    const connection = new HubConnectionBuilder()
      .withUrl(hubUrl, {
        accessTokenFactory: () => getFirebaseIdToken(),
      })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Information)
      .build();

    connectionRef.current = connection;
    setIsConnected(false);

    connection.onreconnected(() => {
      if (!isDisposed) setIsConnected(true);
    });
    connection.onreconnecting(() => {
      if (!isDisposed) setIsConnected(false);
    });
    connection.onclose(() => {
      if (isDisposed) return;
      setIsConnected(false);
      // Preserve searching / incoming-match / ringing-waiting states across background disconnects
      if (
        screenStateRef.current !== 'searching' &&
        screenStateRef.current !== 'incoming-match' &&
        screenStateRef.current !== 'ringing-waiting'
      ) {
        setScreenState('lobby');
      }
    });

    connection.on('QueueJoined', () => {
      setErrorMessage(null);
      setStatusMessage(null);
      setOutgoingInvite(null);
      if (
        screenStateRef.current !== 'incoming-match' &&
        screenStateRef.current !== 'ringing-waiting'
      ) {
        setScreenState('searching');
      }
    });

    connection.on('QueueUpdated', () => {
      if (screenStateRef.current === 'searching') {
        void fetchCompatibleWaitingUsers(false);
      }
    });

    connection.on(
      'ReceiveDirectInvite',
      (
        inviteId: string,
        fromNickname: string,
        fromAge: number,
        fromBio: string,
        sharedInterests: string[],
      ) => {
        setIncomingDirectInvite({
          inviteId,
          fromNickname,
          fromAge,
          fromBio: typeof fromBio === 'string' ? fromBio : '',
          sharedInterests: Array.isArray(sharedInterests) ? sharedInterests : [],
          remainingSeconds: 15,
        });
      },
    );

    connection.on('DirectInviteDeclined', (declinedInviteId: string) => {
      setIncomingDirectInvite((prev) =>
        prev && prev.inviteId === declinedInviteId ? null : prev,
      );

      if (outgoingInviteRef.current) {
        setOutgoingInvite(null);
        setStatusMessage(i18n.t('waitingList.inviteDeclined'));
      }

      if (screenStateRef.current === 'searching') {
        void fetchCompatibleWaitingUsers(false);
      }
    });

    connection.on(
      'IncomingMatch',
      (
        matchedRoomId: string,
        callUuid: string,
        opponent: string,
        age?: number,
        bio?: string,
      ) => {
        pendingRoomIdRef.current = matchedRoomId;
        pendingCallUuidRef.current = callUuid;
        setRoomId(matchedRoomId);
        setOpponentNickname(opponent);
        setOpponentAge(typeof age === 'number' ? age : null);
        setOpponentBio(typeof bio === 'string' ? bio : '');
        void savePendingMatchCall({
          roomId: matchedRoomId,
          callUuid,
          opponentNickname: opponent,
          answered: false,
        });
        setScreenState('incoming-match');
      },
    );

    connection.on(
      'MatchAcceptWaiting',
      (waitingRoomId: string, opponent: string) => {
        pendingRoomIdRef.current = waitingRoomId;
        setRoomId(waitingRoomId);
        setOpponentNickname(opponent);
        setScreenState('ringing-waiting');
      },
    );

    connection.on(
      'MatchCancelled',
      (_cancelledRoomId: string, reason: string) => {
        endNativeCall(pendingCallUuidRef.current);
        pendingCallUuidRef.current = null;
        pendingRoomIdRef.current = '';
        void clearPendingMatchCall();
        setOutgoingInvite(null);
        setIncomingDirectInvite(null);
        if (reason === 'declined' || reason === 'timeout') {
          setScreenState((prev) =>
            prev === 'incoming-match' || prev === 'ringing-waiting'
              ? 'searching'
              : prev,
          );
        } else {
          setScreenState('lobby');
        }
      },
    );

    connection.on(
      'MatchFound',
      async (
        matchedRoomId: string,
        livekitUrl: string,
        token: string,
        role: 'speaker' | 'listener',
        opponent: string,
        turnDuration: number,
        age?: number,
        bio?: string,
        matchedOpponentUserId?: string,
      ) => {
        endNativeCall(pendingCallUuidRef.current);
        pendingCallUuidRef.current = null;
        pendingRoomIdRef.current = '';
        void clearPendingMatchCall();
        setOutgoingInvite(null);
        setIncomingDirectInvite(null);

        await cleanupLiveKitRoom();

        const resolvedOpponentUid =
          typeof matchedOpponentUserId === 'string' ? matchedOpponentUserId : '';
        currentOpponentRef.current = resolvedOpponentUid
          ? {
              userId: resolvedOpponentUid,
              nickname: opponent,
              roomId: matchedRoomId,
            }
          : null;
        setLastMatchedOpponent(null);

        const initialSpeaker = role === 'speaker';
        setRoomId(matchedRoomId);
        setOpponentUserId(resolvedOpponentUid);
        setOpponentNickname(opponent);
        setOpponentAge(typeof age === 'number' ? age : null);
        setOpponentBio(typeof bio === 'string' ? bio : '');
        setCurrentTurn(1);
        setRemainingSeconds(turnDuration);
        setIsSpeaker(initialSpeaker);
        setPromptIndex(Math.floor(Math.random() * ICEBREAKER_PROMPT_COUNT));
        setFloatingReactions([]);
        setSentReactionNote(null);
        setHasVoted(false);
        setChatMessages([]);
        setStatusMessage(null);
        setErrorMessage(null);
        setScreenState('in-room');

        try {
          await AudioSession.startAudioSession();
          const room = new Room();
          livekitRoomRef.current = room;
          await room.connect(livekitUrl, token);
          await room.localParticipant.setMicrophoneEnabled(initialSpeaker);
        } catch (err) {
          setErrorMessage(
            err instanceof Error
              ? i18n.t('errors.audioConnectionWithReason', {
                  message: err.message,
                })
              : i18n.t('errors.audioConnectionFailed'),
          );
        }
      },
    );

    connection.on(
      'TimerTick',
      (seconds: number, turn: number, speakerUserId: string) => {
        setRemainingSeconds(seconds);
        setCurrentTurn(turn);
        if (connection.connectionId) {
          setIsSpeaker(speakerUserId === connection.connectionId);
        }
      },
    );

    connection.on(
      'TurnChanged',
      async (newSpeakerUserId: string, turnDuration: number) => {
        setCurrentTurn(2);
        setRemainingSeconds(turnDuration);
        const nowSpeaker =
          Boolean(connection.connectionId) &&
          newSpeakerUserId === connection.connectionId;
        setIsSpeaker(nowSpeaker);

        if (livekitRoomRef.current) {
          try {
            await livekitRoomRef.current.localParticipant.setMicrophoneEnabled(
              nowSpeaker,
            );
          } catch (err) {
            console.error('Mikrofon durumu güncellenemedi:', err);
          }
        }
      },
    );

    connection.on('ReceiveReaction', (emoji: string) => {
      const id = ++reactionIdRef.current;
      const leftPercent = 16 + Math.floor(Math.random() * 68);
      setFloatingReactions((prev) => [...prev, { id, emoji, leftPercent }]);
      setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
      }, 2000);
    });

    connection.on(
      'SessionVotingStarted',
      async (votingRoomId: string, opponent: string, timeoutSeconds: number) => {
        await cleanupLiveKitRoom();
        setRoomId(votingRoomId);
        setOpponentNickname(opponent);
        setVoteRemainingSeconds(timeoutSeconds);
        setHasVoted(false);
        setFloatingReactions([]);
        setScreenState('voting');
      },
    );

    connection.on(
      'MutualMatchSuccess',
      async (matchedRoomId: string, opponent: string) => {
        await cleanupLiveKitRoom();
        setRoomId(matchedRoomId);
        setOpponentNickname(opponent);
        setChatMessages([]);
        setChatInput('');
        setScreenState('chat');
      },
    );

    connection.on(
      'ReceiveChatMessage',
      (senderNickname: string, message: string, timestamp: string) => {
        const id = ++chatIdRef.current;
        setChatMessages((prev) => [
          ...prev,
          { id, senderNickname, message, timestamp, isSelf: false },
        ]);
      },
    );

    connection.on('SessionEnded', async (reason: string) => {
      endNativeCall(pendingCallUuidRef.current);
      pendingCallUuidRef.current = null;
      pendingRoomIdRef.current = '';
      void clearPendingMatchCall();
      await cleanupLiveKitRoom();
      if (currentOpponentRef.current) {
        setLastMatchedOpponent(currentOpponentRef.current);
        currentOpponentRef.current = null;
      }
      setRoomId('');
      setOpponentUserId('');
      setOpponentNickname('');
      setOpponentAge(null);
      setOpponentBio('');
      setCurrentTurn(1);
      setRemainingSeconds(0);
      setIsSpeaker(false);
      setFloatingReactions([]);
      setSentReactionNote(null);
      setHasVoted(false);
      setChatMessages([]);
      setOutgoingInvite(null);
      setIncomingDirectInvite(null);
      setScreenState('lobby');
      setStatusMessage(formatSessionEndReason(reason));
    });

    connection
      .start()
      .then(async () => {
        if (isDisposed) return;
        setIsConnected(true);
        setErrorMessage(null);
        const pending = await getPendingMatchCall();
        if (pending?.answered && pending.roomId) {
          pendingRoomIdRef.current = pending.roomId;
          pendingCallUuidRef.current = pending.callUuid;
          setRoomId(pending.roomId);
          setOpponentNickname(pending.opponentNickname);
          await connection.invoke('AcceptMatch', pending.roomId).catch(() => undefined);
        }
      })
      .catch((err) => {
        if (isDisposed) return;
        setIsConnected(false);
        setErrorMessage(
          i18n.t('errors.serverConnectionFailed', {
            url: hubUrl,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      });

    return () => {
      isDisposed = true;
      void cleanupLiveKitRoom();
      void connection.stop();
    };
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;

    const ensureConnectedAndInvoke = async (
      method: 'AcceptMatch' | 'DeclineMatch',
      targetRoomId: string,
    ) => {
      const connection = connectionRef.current;
      if (!connection || !targetRoomId) return;
      try {
        if (connection.state === HubConnectionState.Disconnected) {
          await connection.start();
          setIsConnected(true);
        }
        await connection.invoke(method, targetRoomId);
      } catch (err) {
        console.warn(`Failed to invoke ${method}:`, err);
      }
    };

    const cleanupCallListeners = initializeCallNotificationListeners(
      DEFAULT_SERVER_URL,
      {
        onAnswerMatch: (matchedRoomId, callUuid) => {
          pendingRoomIdRef.current = matchedRoomId;
          pendingCallUuidRef.current = callUuid;
          setRoomId(matchedRoomId);
          setScreenState('ringing-waiting');
          void ensureConnectedAndInvoke('AcceptMatch', matchedRoomId);
        },
        onDeclineMatch: (matchedRoomId) => {
          pendingCallUuidRef.current = null;
          pendingRoomIdRef.current = '';
          setScreenState('lobby');
          void ensureConnectedAndInvoke('DeclineMatch', matchedRoomId);
        },
      },
    );

    const handleAppStateChange = (nextState: AppStateStatus) => {
      const connection = connectionRef.current;
      if (!connection) return;

      if (nextState === 'background' || nextState === 'inactive') {
        if (connection.state === HubConnectionState.Connected) {
          void connection.invoke('SetBackgroundState', true).catch(() => undefined);
        }
      } else if (nextState === 'active') {
        if (connection.state === HubConnectionState.Connected) {
          void connection.invoke('SetBackgroundState', false).catch(() => undefined);
        } else if (
          connection.state === HubConnectionState.Disconnected &&
          (screenStateRef.current === 'searching' ||
            screenStateRef.current === 'incoming-match' ||
            screenStateRef.current === 'ringing-waiting')
        ) {
          void connection
            .start()
            .then(() => setIsConnected(true))
            .catch(() => undefined);
        }
      }
    };

    const appStateSub = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      cleanupCallListeners();
      appStateSub.remove();
    };
  }, [authUser]);

  const toggleInterest = (interest: string) => {
    setSelectedInterests((prev) =>
      prev.includes(interest)
        ? prev.filter((item) => item !== interest)
        : [...prev, interest],
    );
  };

  const handleFindMatch = async () => {
    const trimmed = nickname.trim();
    if (!trimmed) {
      setErrorMessage(i18n.t('errors.enterNickname'));
      return;
    }

    const connection = connectionRef.current;
    if (!connection) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setIsBrowsingWaiting(false);
    setQueueMode('random');

    try {
      if (connection.state === HubConnectionState.Disconnected) {
        await connection.start();
        setIsConnected(true);
      }
      await connection.invoke('JoinQueue', trimmed, selectedInterests);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : i18n.t('errors.joinQueueFailed'),
      );
    }
  };

  const handleBrowseWaiting = async () => {
    const trimmed = nickname.trim();
    if (!trimmed) {
      setErrorMessage(i18n.t('errors.enterNickname'));
      return;
    }

    const connection = connectionRef.current;
    if (!connection) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setOutgoingInvite(null);

    try {
      if (connection.state === HubConnectionState.Disconnected) {
        await connection.start();
        setIsConnected(true);
      }
      setIsBrowsingWaiting(true);
      setQueueMode('waiting');
      setScreenState('searching');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : i18n.t('errors.joinQueueFailed'),
      );
    }
  };

  const handleSelectQueueMode = async (mode: QueueMode) => {
    if (mode === queueMode) return;

    if (mode === 'random' && isBrowsingWaiting) {
      const trimmed = nickname.trim();
      const connection = connectionRef.current;
      if (!trimmed || !connection) return;

      setErrorMessage(null);
      setStatusMessage(null);
      try {
        if (connection.state === HubConnectionState.Disconnected) {
          await connection.start();
          setIsConnected(true);
        }
        setIsBrowsingWaiting(false);
        setQueueMode('random');
        await connection.invoke('JoinQueue', trimmed, selectedInterests);
      } catch (err) {
        setIsBrowsingWaiting(true);
        setErrorMessage(
          err instanceof Error ? err.message : i18n.t('errors.joinQueueFailed'),
        );
      }
      return;
    }

    setQueueMode(mode);
  };

  const handleCancelSearch = async () => {
    const connection = connectionRef.current;
    if (!connection) return;

    try {
      await connection.invoke('LeaveQueue');
    } catch (err) {
      console.error('Sıradan çıkılamadı:', err);
    } finally {
      setIsBrowsingWaiting(false);
      setOutgoingInvite(null);
      setIncomingDirectInvite(null);
      setWaitingUsers([]);
      setQueueMode('random');
      setScreenState('lobby');
    }
  };

  const handleSendDirectInvite = async (target: WaitingUser) => {
    const connection = connectionRef.current;
    if (!connection || connection.state !== HubConnectionState.Connected || outgoingInvite) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setOutgoingInvite({
      targetUserId: target.userId,
      targetNickname: target.nickname,
    });

    try {
      const inviteId = await connection.invoke<string>('SendDirectInvite', target.userId);
      setOutgoingInvite((prev) =>
        prev && prev.targetUserId === target.userId ? { ...prev, inviteId } : prev,
      );
    } catch {
      setOutgoingInvite(null);
      setErrorMessage(i18n.t('waitingList.userUnavailable'));
      void fetchCompatibleWaitingUsers(false);
    }
  };

  const handleRespondDirectInvite = async (inviteId: string, accepted: boolean) => {
    const connection = connectionRef.current;
    setIncomingDirectInvite(null);
    if (!connection) return;

    try {
      if (connection.state === HubConnectionState.Disconnected) {
        await connection.start();
        setIsConnected(true);
      }
      await connection.invoke('RespondToDirectInvite', inviteId, accepted);
    } catch {
      if (accepted) {
        setStatusMessage(i18n.t('waitingList.inviteDeclined'));
      }
    }
  };

  const handleSendReaction = async (emoji: string) => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('SendReaction', roomId, emoji);
      const sentNote = i18n.t('room.reactionSent', { emoji });
      setSentReactionNote(sentNote);
      setTimeout(() => {
        setSentReactionNote((prev) => (prev === sentNote ? null : prev));
      }, 1200);
    } catch (err) {
      console.error('Tepki gönderilemedi:', err);
    }
  };

  const handlePassTurn = async () => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('PassTurn', roomId);
    } catch (err) {
      console.error('Sıra devredilemedi:', err);
    }
  };

  const handleLeaveRoom = async () => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('LeaveRoom', roomId);
    } catch (err) {
      console.error('Odadan ayrılınamadı:', err);
      await cleanupLiveKitRoom();
      setScreenState('lobby');
    }
  };

  const handleSubmitDecision = async (wantToContinue: boolean) => {
    const connection = connectionRef.current;
    if (!connection || !roomId || hasVoted) return;

    setHasVoted(true);
    try {
      await connection.invoke('SubmitDecision', roomId, wantToContinue);
    } catch (err) {
      console.error('Karar iletilemedi:', err);
      setHasVoted(false);
    }
  };

  const handleSendChatMessage = async () => {
    const trimmed = chatInput.trim();
    const connection = connectionRef.current;
    if (!trimmed || !connection || !roomId) return;

    setChatInput('');
    const id = ++chatIdRef.current;
    setChatMessages((prev) => [
      ...prev,
      {
        id,
        senderNickname: nicknameRef.current || i18n.t('chat.me'),
        message: trimmed,
        timestamp: new Date().toISOString(),
        isSelf: true,
      },
    ]);

    try {
      await connection.invoke('SendChatMessage', roomId, trimmed);
    } catch (err) {
      console.error('Mesaj gönderilemedi:', err);
    }
  };

  const handleLeaveChat = async () => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('LeaveChat', roomId);
    } catch (err) {
      console.error('Sohbetten ayrılınamadı:', err);
      setScreenState('lobby');
    }
  };

  const radarScale = radarPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 2.3],
  });
  const radarOpacity = radarPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.6, 0],
  });

  const handleAcceptIncomingMatch = async () => {
    const targetRoomId = pendingRoomIdRef.current || roomId;
    const connection = connectionRef.current;
    if (!connection || !targetRoomId) return;

    try {
      if (connection.state === HubConnectionState.Disconnected) {
        await connection.start();
        setIsConnected(true);
      }
      setScreenState('ringing-waiting');
      await connection.invoke('AcceptMatch', targetRoomId);
    } catch (err) {
      console.error('Eşleşme kabul edilemedi:', err);
    }
  };

  const handleDeclineIncomingMatch = async () => {
    const targetRoomId = pendingRoomIdRef.current || roomId;
    const connection = connectionRef.current;
    endNativeCall(pendingCallUuidRef.current);
    pendingCallUuidRef.current = null;
    pendingRoomIdRef.current = '';
    await clearPendingMatchCall();
    setScreenState('lobby');

    if (connection && targetRoomId && connection.state === HubConnectionState.Connected) {
      await connection.invoke('DeclineMatch', targetRoomId).catch(() => undefined);
    }
  };

  const handleSignOut = async () => {
    try {
      await unregisterDeviceToken(DEFAULT_SERVER_URL);
      await cleanupLiveKitRoom();
      await connectionRef.current?.stop();
      await signOut(firebaseAuth);
    } catch (err) {
      console.error('Sign out error:', err);
    }
  };

  const handleDeleteAccount = async () => {
    await unregisterDeviceToken(DEFAULT_SERVER_URL);
    await deleteMyAccount(DEFAULT_SERVER_URL);
    await cleanupLiveKitRoom();
    await connectionRef.current?.stop().catch(() => undefined);
    setUserProfile(null);
    setIsEditingProfile(false);
    setLastMatchedOpponent(null);
    await signOut(firebaseAuth);
  };

  if (!isAuthReady) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" />
        <SplashScreenView tagline={t('lobby.tagline')} />
      </SafeAreaView>
    );
  }

  if (!authUser) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" />
        <LoginScreen />
      </SafeAreaView>
    );
  }

  if (isProfileLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" />
        <SplashScreenView tagline={t('lobby.tagline')} />
      </SafeAreaView>
    );
  }

  if (!userProfile?.isProfileComplete || isEditingProfile) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" />
        <ProfileScreen
          serverUrl={DEFAULT_SERVER_URL}
          initialProfile={userProfile}
          isEditing={Boolean(userProfile?.isProfileComplete && isEditingProfile)}
          onSaved={(saved) => {
            setUserProfile(saved);
            if (saved.nickname) {
              setNickname(saved.nickname);
            }
            if (saved.interests && saved.interests.length > 0) {
              setSelectedInterests(saved.interests);
            }
            setIsEditingProfile(false);
          }}
          onCancel={() => setIsEditingProfile(false)}
          onSignOut={handleSignOut}
          onDeleteAccount={handleDeleteAccount}
        />
      </SafeAreaView>
    );
  }

  const userInitial = (
    nickname.trim()[0] ||
    userProfile?.nickname?.trim()[0] ||
    'P'
  ).toUpperCase();

  const interestedLabel =
    userProfile?.interestedIn === 'Female'
      ? t('profile.interestedFemale')
      : userProfile?.interestedIn === 'Male'
        ? t('profile.interestedMale')
        : t('profile.interestedEveryone');

  const minAgePref = userProfile?.minAgePreference ?? 18;
  const maxAgePref = userProfile?.maxAgePreference ?? 45;
  const matchLangCode = (
    userProfile?.preferredLanguage || currentLanguage
  ).toUpperCase();

  const preferenceSummary = `${interestedLabel} · ${t('lobby.agesShort', {
    min: minAgePref,
    max: maxAgePref,
  })} · ${matchLangCode}`;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {screenState === 'lobby' && (
        <View style={styles.screenRoot}>
          <AmbientGlow variant="purple" />

          {/* Top Header: Avatar, Edit Profile, Server, Sign Out, Language */}
          <View style={styles.topHeader}>
            <View style={styles.headerLeftGroup}>
              <View style={styles.avatarCircle}>
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  <Svg width="100%" height="100%">
                    <Defs>
                      <LinearGradient id="avatarGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                        <Stop offset="0%" stopColor={StitchColors.indigo} />
                        <Stop offset="50%" stopColor={StitchColors.primary} />
                        <Stop offset="100%" stopColor={StitchColors.violet} />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="40" height="40" rx="20" fill="url(#avatarGrad)" />
                  </Svg>
                </View>
                <Text style={styles.avatarInitial}>{userInitial}</Text>
              </View>

              <Pressable
                style={styles.iconGlassBtn}
                onPress={() => setIsEditingProfile(true)}
                accessibilityLabel={t('lobby.editProfile')}
              >
                <Pencil size={16} color={StitchColors.onSurface} />
              </Pressable>

              <Pressable
                style={styles.iconGlassBtn}
                onPress={() => setShowServerStatus((prev) => !prev)}
                accessibilityLabel={isConnected ? t('lobby.serverOnline') : t('lobby.serverOffline')}
              >
                <Server size={16} color={StitchColors.onSurfaceMuted} />
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: isConnected ? '#34D399' : StitchColors.coral },
                  ]}
                />
              </Pressable>
            </View>

            <LanguagePill currentLanguage={currentLanguage} />
          </View>

          <ScrollView
            contentContainerStyle={styles.lobbyScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {showServerStatus && (
              <View style={styles.serverGlassCard}>
                <View style={styles.serverStatusRow}>
                  <View
                    style={[
                      styles.serverStatusDot,
                      { backgroundColor: isConnected ? '#34D399' : StitchColors.coral },
                    ]}
                  />
                  <Text style={styles.serverCardTitle}>
                    {isConnected ? t('lobby.serverOnline') : t('lobby.serverOffline')}
                  </Text>
                </View>
              </View>
            )}

            {errorMessage && (
              <View style={[styles.banner, styles.errorBanner]}>
                <Text style={styles.errorBannerText}>{errorMessage}</Text>
              </View>
            )}
            {statusMessage && (
              <View style={styles.banner}>
                <Text style={styles.bannerText}>{statusMessage}</Text>
              </View>
            )}
            {lastMatchedOpponent && (
              <View style={styles.postMatchModerationCard}>
                <Text style={styles.postMatchModerationText} numberOfLines={2}>
                  {t('moderation.postMatchPrompt', {
                    name: lastMatchedOpponent.nickname,
                  })}
                </Text>
                <View style={styles.postMatchModerationActions}>
                  <Pressable
                    style={styles.postMatchReportBtn}
                    onPress={() =>
                      setModerationTarget({
                        userId: lastMatchedOpponent.userId,
                        nickname: lastMatchedOpponent.nickname,
                        roomId: lastMatchedOpponent.roomId,
                      })
                    }
                  >
                    <ShieldAlert size={13} color="#FCA5A5" />
                    <Text style={styles.postMatchReportText}>
                      {t('moderation.openButton')}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={styles.postMatchDismissBtn}
                    onPress={() => setLastMatchedOpponent(null)}
                  >
                    <Text style={styles.postMatchDismissText}>
                      {t('moderation.dismiss')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* Centerpiece: Sonar Radar & Preference Summary */}
            <View style={styles.radarCenter}>
              <SonarRadar active={false} />

              <View style={styles.radarStatusBlock}>
                <Text style={styles.radarHeadline}>Hark</Text>
                <Text style={styles.radarSubline}>{t('lobby.tagline')}</Text>
              </View>

              <Pressable
                style={styles.prefSummaryPill}
                onPress={() => setIsEditingProfile(true)}
              >
                <SlidersHorizontal size={15} color={StitchColors.violet} />
                <Text style={styles.prefSummaryText}>{preferenceSummary}</Text>
              </Pressable>

              {/* Quick Interest Filter Chips */}
              <View style={styles.chipsWrap}>
                {INTEREST_KEYS.map((interest) => {
                  const selected = selectedInterests.includes(interest);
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
          </ScrollView>

          {/* Bottom Find Match CTA */}
          <View style={[styles.bottomFooter, styles.lobbyCtaRow]}>
            <GradientButton
              title={t('lobby.findMatch')}
              onPress={handleFindMatch}
              disabled={!isConnected || !nickname.trim()}
              leftIcon={<Mic size={18} color={StitchColors.onPrimary} />}
              style={styles.flexOne}
            />
            <Pressable
              style={({ pressed }) => [
                styles.browseWaitingBtn,
                (!isConnected || !nickname.trim()) && styles.browseWaitingBtnDisabled,
                pressed && isConnected && Boolean(nickname.trim()) && styles.pressedScale,
              ]}
              onPress={handleBrowseWaiting}
              disabled={!isConnected || !nickname.trim()}
              accessibilityLabel={t('lobby.browseWaiting')}
            >
              <Users size={20} color={StitchColors.onSurface} />
            </Pressable>
          </View>
        </View>
      )}

      {screenState === 'searching' && (
        <View style={styles.screenRoot}>
          <AmbientGlow variant="purple" />

          {/* Top Header */}
          <View style={styles.topHeader}>
            <View style={styles.headerLeftGroup}>
              <View style={styles.avatarCircle}>
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  <Svg width="100%" height="100%">
                    <Defs>
                      <LinearGradient id="avatarGradSearch" x1="0%" y1="100%" x2="100%" y2="0%">
                        <Stop offset="0%" stopColor={StitchColors.indigo} />
                        <Stop offset="50%" stopColor={StitchColors.primary} />
                        <Stop offset="100%" stopColor={StitchColors.violet} />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="40" height="40" rx="20" fill="url(#avatarGradSearch)" />
                  </Svg>
                </View>
                <Text style={styles.avatarInitial}>{userInitial}</Text>
              </View>
              <Pressable
                style={styles.iconGlassBtn}
                onPress={handleCancelSearch}
                accessibilityLabel={t('lobby.editProfile')}
              >
                <Pencil size={16} color={StitchColors.onSurface} />
              </Pressable>
            </View>

            <LanguagePill currentLanguage={currentLanguage} />
          </View>

          {/* Dual-mode Segmented Toggle */}
          <View style={styles.modeTabsWrap}>
            <Pressable
              style={[
                styles.modeTabBtn,
                queueMode === 'random' && styles.modeTabBtnActive,
              ]}
              onPress={() => void handleSelectQueueMode('random')}
            >
              <Text
                style={[
                  styles.modeTabText,
                  queueMode === 'random' && styles.modeTabTextActive,
                ]}
              >
                {t('searching.tabRandom')}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.modeTabBtn,
                queueMode === 'waiting' && styles.modeTabBtnActive,
              ]}
              onPress={() => void handleSelectQueueMode('waiting')}
            >
              <Text
                style={[
                  styles.modeTabText,
                  queueMode === 'waiting' && styles.modeTabTextActive,
                ]}
              >
                {t('searching.tabWaiting')}
                {waitingUsers.length > 0 ? ` (${waitingUsers.length})` : ''}
              </Text>
            </Pressable>
          </View>

          {queueMode === 'random' ? (
            /* Centerpiece: Active Pulsing Sonar Radar */
            <View style={[styles.radarCenter, styles.flexOne]}>
              <SonarRadar active={true} />

              <View style={styles.radarStatusBlock}>
                <Text style={styles.radarHeadline}>{t('searching.title')}</Text>
                <Text style={styles.radarSubline}>
                  {t('searching.subtitle')}
                </Text>
              </View>

              <View style={styles.prefSummaryPill}>
                <SlidersHorizontal size={15} color={StitchColors.violet} />
                <Text style={styles.prefSummaryText}>{preferenceSummary}</Text>
              </View>

              <Text style={styles.backgroundHintText}>
                {t('searching.backgroundHint')}
              </Text>
            </View>
          ) : (
            <View style={styles.flexOne}>
              {errorMessage && (
                <View style={[styles.banner, styles.errorBanner, styles.waitingBanner]}>
                  <Text style={styles.errorBannerText}>{errorMessage}</Text>
                </View>
              )}
              {statusMessage && (
                <View style={[styles.banner, styles.waitingBanner]}>
                  <Text style={styles.bannerText}>{statusMessage}</Text>
                </View>
              )}
              <WaitingUsersList
                users={waitingUsers}
                myInterests={selectedInterests}
                isLoading={isWaitingListLoading}
                outgoingInvite={outgoingInvite}
                onRefresh={() => void fetchCompatibleWaitingUsers(true)}
                onSendInvite={(user) => void handleSendDirectInvite(user)}
              />
            </View>
          )}

          {/* Bottom Cancel Glass Pill */}
          <View style={styles.bottomFooter}>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryGlassPill,
                pressed && styles.pressedScale,
              ]}
              onPress={handleCancelSearch}
            >
              <Text style={styles.secondaryGlassPillText}>
                {t('searching.cancel')}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {screenState === 'incoming-match' && (
        <View style={styles.screenRoot}>
          <AmbientGlow variant="purple" />
          <View style={styles.radarCenter}>
            <SonarRadar active={true} />
            <View style={styles.radarStatusBlock}>
              <Text style={styles.radarHeadline}>
                {t('incomingMatch.title')}
              </Text>
              <Text style={styles.radarSubline}>
                {t('incomingMatch.subtitle', {
                  name: opponentNickname || 'Hark',
                })}
              </Text>
            </View>
          </View>
          <View style={styles.incomingActionRow}>
            <Pressable
              style={({ pressed }) => [
                styles.declineCallBtn,
                pressed && styles.pressedScale,
              ]}
              onPress={handleDeclineIncomingMatch}
            >
              <Text style={styles.incomingActionText}>
                {t('incomingMatch.decline')}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.acceptCallBtn,
                pressed && styles.pressedScale,
              ]}
              onPress={handleAcceptIncomingMatch}
            >
              <Text style={styles.incomingActionText}>
                {t('incomingMatch.accept')}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {screenState === 'ringing-waiting' && (
        <View style={styles.screenRoot}>
          <AmbientGlow variant="purple" />
          <View style={styles.radarCenter}>
            <ActivityIndicator size="large" color={StitchColors.violet} />
            <View style={styles.radarStatusBlock}>
              <Text style={styles.radarHeadline}>
                {t('incomingMatch.waitingTitle', {
                  name: opponentNickname || 'Hark',
                })}
              </Text>
              <Text style={styles.radarSubline}>
                {t('incomingMatch.waitingSubtitle')}
              </Text>
            </View>
          </View>
          <View style={styles.bottomFooter}>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryGlassPill,
                pressed && styles.pressedScale,
              ]}
              onPress={handleDeclineIncomingMatch}
            >
              <Text style={styles.secondaryGlassPillText}>
                {t('searching.cancel')}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {(screenState === 'in-room' || screenState === 'voting') && (
        <View style={styles.flexOne}>
          <VoiceRoomView
            opponentNickname={opponentNickname}
            opponentAge={opponentAge}
            currentTurn={currentTurn}
            remainingSeconds={remainingSeconds}
            isSpeaker={isSpeaker}
            icebreakerText={icebreakerPrompts[promptIndex] ?? ''}
            floatingReactions={floatingReactions}
            renderFloatingEmoji={(item) => (
              <FloatingEmojiItem key={item.id} item={item} />
            )}
            sentReactionNote={sentReactionNote}
            onRefreshPrompt={() =>
              setPromptIndex(
                (prev) =>
                  (prev + 1) % Math.max(1, icebreakerPrompts.length),
              )
            }
            onPassTurn={handlePassTurn}
            onLeaveRoom={handleLeaveRoom}
            onSendReaction={handleSendReaction}
            onOpenModeration={
              opponentUserId
                ? () =>
                    setModerationTarget({
                      userId: opponentUserId,
                      nickname: opponentNickname,
                      roomId,
                    })
                : undefined
            }
          />

          {/* 15-Second Blind Decision Modal */}
          <Modal
            visible={screenState === 'voting'}
            transparent
            animationType="fade"
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <View style={styles.voteTimerPill}>
                  <Text style={styles.voteTimerText}>
                    {voteRemainingSeconds} {t('room.secondsShort')}
                  </Text>
                </View>

                <Text style={styles.modalTitle}>{t('voting.title')}</Text>
                <Text style={styles.modalSub}>
                  {t('voting.subtitle', { opponent: opponentNickname })}
                </Text>

                {hasVoted ? (
                  <View style={styles.waitingVoteBox}>
                    <Sparkles size={18} color={StitchColors.violet} />
                    <Text style={styles.waitingVoteText}>
                      {t('voting.waiting')}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.modalActions}>
                    <GradientButton
                      title={t('voting.yes')}
                      onPress={() => handleSubmitDecision(true)}
                    />
                    <Pressable
                      style={styles.voteNoBtn}
                      onPress={() => handleSubmitDecision(false)}
                    >
                      <Text style={styles.voteNoText}>{t('voting.no')}</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          </Modal>
        </View>
      )}

      {screenState === 'chat' && (
        <KeyboardAvoidingView
          style={styles.chatScreen}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <AmbientGlow variant="purple" />
          <View style={styles.chatHeader}>
            <View>
              <Text style={styles.chatCelebrate}>{t('chat.celebrate')}</Text>
              <Text style={styles.chatPartnerName}>{opponentNickname}</Text>
            </View>
            <View style={styles.chatHeaderActions}>
              {Boolean(opponentUserId) && (
                <Pressable
                  style={styles.chatModerationBtn}
                  onPress={() =>
                    setModerationTarget({
                      userId: opponentUserId,
                      nickname: opponentNickname,
                      roomId,
                    })
                  }
                  accessibilityLabel={t('moderation.openButton')}
                >
                  <ShieldAlert size={16} color="#FCA5A5" />
                </Pressable>
              )}
              <Pressable style={styles.endChatBtn} onPress={handleLeaveChat}>
                <Text style={styles.endChatBtnText}>{t('chat.endChat')}</Text>
              </Pressable>
            </View>
          </View>

          <FlatList
            data={chatMessages}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.chatList}
            ListEmptyComponent={
              <Text style={styles.chatEmptyText}>{t('chat.empty')}</Text>
            }
            renderItem={({ item }) => (
              <View
                style={[
                  styles.chatBubble,
                  item.isSelf ? styles.chatBubbleSelf : styles.chatBubblePartner,
                ]}
              >
                <Text style={styles.chatBubbleText}>{item.message}</Text>
                <Text style={styles.chatBubbleTime}>
                  {new Date(item.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>
            )}
          />

          <View style={styles.chatInputBar}>
            <TextInput
              style={styles.chatInput}
              value={chatInput}
              onChangeText={setChatInput}
              placeholder={t('chat.inputPlaceholder')}
              placeholderTextColor="rgba(148, 163, 184, 0.55)"
              returnKeyType="send"
              onSubmitEditing={handleSendChatMessage}
            />
            <Pressable
              style={styles.chatSendBtn}
              onPress={handleSendChatMessage}
            >
              <Send size={18} color={StitchColors.onPrimary} />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}
      <DirectInviteModal
        invite={incomingDirectInvite}
        onAccept={(inviteId) => void handleRespondDirectInvite(inviteId, true)}
        onDecline={(inviteId) => void handleRespondDirectInvite(inviteId, false)}
      />
      <ReportBlockModal
        visible={moderationTarget !== null}
        serverUrl={DEFAULT_SERVER_URL}
        targetUserId={moderationTarget?.userId ?? ''}
        targetNickname={moderationTarget?.nickname ?? ''}
        roomId={moderationTarget?.roomId}
        onClose={() => setModerationTarget(null)}
        onCompleted={(action) => {
          setModerationTarget(null);
          setLastMatchedOpponent(null);
          setStatusMessage(
            action === 'reported'
              ? t('moderation.reportedSuccess')
              : t('moderation.blockedSuccess'),
          );
        }}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <HarkApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: StitchColors.surface,
  },
  flexOne: {
    flex: 1,
  },
  centeredScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: StitchColors.surface,
  },
  screenRoot: {
    flex: 1,
    backgroundColor: StitchColors.surface,
    justifyContent: 'space-between',
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingTop: StitchSpacing.sm,
    paddingBottom: StitchSpacing.lg,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: StitchSpacing.xs,
    zIndex: 10,
  },
  headerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: StitchColors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  avatarInitial: {
    fontSize: 17,
    fontWeight: '600',
    color: StitchColors.onPrimary,
  },
  iconGlassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  statusDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  lobbyScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: StitchSpacing.lg,
    gap: StitchSpacing.lg,
  },
  serverGlassCard: {
    borderRadius: StitchRadii.xl,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: StitchSpacing.md,
  },
  serverStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
  },
  serverStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  serverCardTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: StitchColors.onSurface,
  },
  banner: {
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.4)',
    borderRadius: StitchRadii.md,
    padding: StitchSpacing.md,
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
  radarCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: StitchSpacing.xl,
    zIndex: 10,
  },
  radarStatusBlock: {
    alignItems: 'center',
    gap: StitchSpacing.xs,
    paddingHorizontal: StitchSpacing.lg,
  },
  radarHeadline: {
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    fontWeight: '600',
    color: StitchColors.onSurface,
    textAlign: 'center',
  },
  radarSubline: {
    fontSize: 13,
    lineHeight: 18,
    color: StitchColors.onSurfaceMuted,
    textAlign: 'center',
  },
  prefSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: StitchSpacing.sm,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  prefSummaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onSurface,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: StitchSpacing.sm,
  },
  interestChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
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
  bottomFooter: {
    paddingBottom: StitchSpacing.sm,
    zIndex: 10,
  },
  secondaryGlassPill: {
    width: '100%',
    height: 54,
    borderRadius: 27,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryGlassPillText: {
    color: StitchColors.onSurface,
    fontSize: 15,
    fontWeight: '600',
  },
  pressedScale: {
    transform: [{ scale: 0.97 }],
  },
  floatingEmoji: {
    position: 'absolute',
    bottom: 80,
    fontSize: 34,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 9, 13, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: StitchSpacing.pageMargin,
  },
  modalCard: {
    width: '100%',
    borderRadius: StitchRadii.xl,
    backgroundColor: StitchColors.surfaceContainerSolid,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    padding: StitchSpacing.xl,
    alignItems: 'center',
    gap: StitchSpacing.md,
  },
  voteTimerPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.coralContainer,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.5)',
  },
  voteTimerText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: StitchColors.onCoralContainer,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: StitchColors.onSurface,
    textAlign: 'center',
  },
  modalSub: {
    fontSize: 14,
    lineHeight: 20,
    color: StitchColors.onSurfaceMuted,
    textAlign: 'center',
    marginBottom: StitchSpacing.sm,
  },
  waitingVoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: StitchSpacing.md,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(124, 58, 237, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(124, 58, 237, 0.4)',
  },
  waitingVoteText: {
    fontSize: 13,
    fontWeight: '600',
    color: StitchColors.onPrimaryContainer,
  },
  modalActions: {
    width: '100%',
    gap: StitchSpacing.md,
  },
  voteNoBtn: {
    width: '100%',
    height: 50,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteNoText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 15,
    fontWeight: '600',
  },
  chatScreen: {
    flex: 1,
    backgroundColor: StitchColors.surface,
  },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: StitchSpacing.pageMargin,
    paddingVertical: StitchSpacing.md,
    borderBottomWidth: 1,
    borderBottomColor: StitchColors.outlineGlass,
    backgroundColor: StitchColors.surfaceContainer,
  },
  chatCelebrate: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: StitchColors.teal,
  },
  chatPartnerName: {
    fontSize: 18,
    fontWeight: '700',
    color: StitchColors.onSurface,
  },
  endChatBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.coralContainer,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.45)',
  },
  endChatBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: StitchColors.onCoralContainer,
  },
  chatList: {
    padding: StitchSpacing.pageMargin,
    gap: StitchSpacing.sm,
    flexGrow: 1,
  },
  chatEmptyText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 40,
  },
  chatBubble: {
    maxWidth: '80%',
    borderRadius: StitchRadii.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  chatBubbleSelf: {
    alignSelf: 'flex-end',
    backgroundColor: StitchColors.primary,
  },
  chatBubblePartner: {
    alignSelf: 'flex-start',
    backgroundColor: StitchColors.surfaceContainerSolid,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  chatBubbleText: {
    color: StitchColors.onSurface,
    fontSize: 15,
    lineHeight: 20,
  },
  chatBubbleTime: {
    color: 'rgba(248, 250, 252, 0.65)',
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  chatInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: StitchSpacing.md,
    borderTopWidth: 1,
    borderTopColor: StitchColors.outlineGlass,
    backgroundColor: StitchColors.surfaceContainerSolid,
  },
  chatInput: {
    flex: 1,
    backgroundColor: StitchColors.surface,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    borderRadius: StitchRadii.full,
    paddingHorizontal: StitchSpacing.lg,
    paddingVertical: 11,
    color: StitchColors.onSurface,
    fontSize: 15,
  },
  chatSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: StitchColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backgroundHintText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: StitchSpacing.lg,
    marginTop: StitchSpacing.md,
    lineHeight: 19,
  },
  incomingActionRow: {
    flexDirection: 'row',
    gap: 16,
    paddingHorizontal: StitchSpacing.lg,
    paddingBottom: StitchSpacing.xl,
  },
  declineCallBtn: {
    flex: 1,
    height: 54,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptCallBtn: {
    flex: 1,
    height: 54,
    borderRadius: StitchRadii.full,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  incomingActionText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  modeTabsWrap: {
    flexDirection: 'row',
    marginTop: StitchSpacing.xl,
    marginHorizontal: StitchSpacing.pageMargin,
    marginBottom: StitchSpacing.md,
    padding: 4,
    borderRadius: StitchRadii.full,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
  },
  lobbyCtaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: StitchSpacing.sm,
  },
  browseWaitingBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: StitchColors.surfaceContainer,
    borderWidth: 1,
    borderColor: StitchColors.outlineGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  browseWaitingBtnDisabled: {
    opacity: 0.45,
  },
  modeTabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: StitchRadii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabBtnActive: {
    backgroundColor: StitchColors.primary,
  },
  modeTabText: {
    color: StitchColors.onSurfaceMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  modeTabTextActive: {
    color: StitchColors.onPrimary,
  },
  waitingBanner: {
    marginHorizontal: StitchSpacing.pageMargin,
    marginBottom: StitchSpacing.sm,
  },
  postMatchModerationCard: {
    marginTop: StitchSpacing.xs,
    padding: 12,
    borderRadius: StitchRadii.md,
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    gap: 8,
  },
  postMatchModerationText: {
    fontSize: 12,
    color: StitchColors.onSurfaceMuted,
  },
  postMatchModerationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  postMatchReportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
  },
  postMatchReportText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FCA5A5',
  },
  postMatchDismissBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  postMatchDismissText: {
    fontSize: 12,
    color: StitchColors.onSurfaceMuted,
  },
  chatHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chatModerationBtn: {
    width: 34,
    height: 34,
    borderRadius: StitchRadii.full,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
