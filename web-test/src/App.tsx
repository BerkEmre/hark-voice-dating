import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr';
import { Room, RoomEvent, Track } from 'livekit-client';

type AppState = 'lobby' | 'searching' | 'in-room' | 'voting' | 'chat';
type QueueMode = 'random' | 'waiting';

interface WaitingUser {
  userId: string;
  nickname: string;
  age: number;
  bio: string;
  interests: string[];
  preferredLanguage: string;
  waitingSeconds: number;
}

interface OutgoingDirectInvite {
  inviteId?: string;
  targetUserId: string;
  targetNickname: string;
}

interface IncomingDirectInvite {
  inviteId: string;
  fromNickname: string;
  fromAge: number;
  fromBio: string;
  sharedInterests: string[];
}

interface FloatingReaction {
  id: number;
  emoji: string;
  leftPercent: number;
}

interface ChatMessage {
  id: number;
  senderNickname: string;
  message: string;
  timestamp: string;
  isSelf: boolean;
}

const HUB_URL = import.meta.env.VITE_HUB_URL ?? 'http://localhost:5016/hubs/match';

const AVAILABLE_INTERESTS = [
  'Technology',
  'Music',
  'Philosophy',
  'Movies',
  'Gaming',
  'Books',
  'Travel',
  'Fitness',
];

const REACTION_EMOJIS = ['❤️', '😂', '👏', '🔥', '🤔'] as const;

const ICEBREAKER_PROMPTS = [
  'Şu an tek bir şeyi değiştirme şansın olsa neyi değiştirirdin?',
  'En son ne zaman kahkahalarla güldün?',
  'Hayatında sana en çok ilham veren film veya kitap hangisi?',
  'Yarın sabah bambaşka bir şehirde uyanacak olsan neresi olsun isterdin?',
  'Çocukluğundan en net hatırladığın anı nedir?',
  'Bir süper gücün olsa hangisini seçerdin ve ilk ne yapardın?',
  'Son zamanlarda seni en çok heyecanlandıran şey nedir?',
  'Hiç tanımadığın birine vereceğin en iyi hayat tavsiyesi ne olurdu?',
  'Müzik zevkini tek bir şarkıyla özetlesen hangisini seçerdin?',
  'Sence iyi bir sohbeti unutulmaz kılan şey nedir?',
  'Bir günlüğüne tarihten biriyle yer değiştirebilsen kimi seçerdin?',
  'Kendi kendine öğrendiğin ve gurur duyduğun bir beceri var mı?',
  'Hafta sonunu tamamen kendine ayırdığın ideal bir gün nasıl geçer?',
  'İnsanlarda ilk dikkat ettiğin özellik genellikle nedir?',
  'Önümüzdeki 1 yıl içinde mutlaka gerçekleştirmek istediğin bir hedefin var mı?',
];

function formatSessionEndReason(reason: string): string {
  switch (reason) {
    case 'completed':
      return 'Süre doldu, sohbet tamamlandı!';
    case 'declined':
      return 'Eşleşme gerçekleşmedi.';
    case 'vote_timeout':
      return 'Karar süresi doldu.';
    case 'opponent_disconnected':
    case 'opponent_left':
      return 'Karşı taraf görüşmeden ayrıldı.';
    case 'left':
      return 'Görüşmeden ayrıldın.';
    default:
      return `Oturum sonlandı (${reason}).`;
  }
}

export function App() {
  const [appState, setAppState] = useState<AppState>('lobby');
  const [isConnected, setIsConnected] = useState(false);
  const [nickname, setNickname] = useState('');
  const [selectedInterests, setSelectedInterests] = useState<string[]>(['Technology']);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // In-room state
  const [roomId, setRoomId] = useState<string>('');
  const [opponentNickname, setOpponentNickname] = useState<string>('');
  const [currentTurn, setCurrentTurn] = useState<number>(1);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isSpeaker, setIsSpeaker] = useState<boolean>(false);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);
  const [sentReactionNote, setSentReactionNote] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [promptIndex, setPromptIndex] = useState<number>(0);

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
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const reactionIdRef = useRef<number>(0);
  const chatMsgIdRef = useRef<number>(0);
  const nicknameRef = useRef<string>('');
  const appStateRef = useRef<AppState>('lobby');
  const outgoingInviteRef = useRef<OutgoingDirectInvite | null>(null);

  useEffect(() => {
    nicknameRef.current = nickname;
  }, [nickname]);

  useEffect(() => {
    appStateRef.current = appState;
  }, [appState]);

  useEffect(() => {
    outgoingInviteRef.current = outgoingInvite;
  }, [outgoingInvite]);

  const fetchCompatibleWaitingUsers = async (showLoader = false) => {
    const connection = connectionRef.current;
    if (!connection || connection.state !== HubConnectionState.Connected) {
      return;
    }

    if (showLoader) {
      setIsWaitingListLoading(true);
    }
    try {
      const users = await connection.invoke<WaitingUser[]>('GetCompatibleWaitingUsers');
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
    if (appState === 'searching' && isConnected) {
      void fetchCompatibleWaitingUsers(queueMode === 'waiting');
    }
  }, [appState, queueMode, isConnected]);

  const cleanupLiveKitRoom = async () => {
    const room = livekitRoomRef.current;
    livekitRoomRef.current = null;
    if (room) {
      await room.disconnect();
    }
    if (audioContainerRef.current) {
      audioContainerRef.current.innerHTML = '';
    }
    setAudioBlocked(false);
  };

  useEffect(() => {
    if (appState !== 'voting') return;

    const timer = window.setInterval(() => {
      setVoteRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [appState]);

  useEffect(() => {
    let isDisposed = false;

    const connection = new HubConnectionBuilder()
      .withUrl(HUB_URL)
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Information)
      .build();

    connectionRef.current = connection;

    connection.onreconnected(() => {
      if (!isDisposed) setIsConnected(true);
    });
    connection.onreconnecting(() => {
      if (!isDisposed) setIsConnected(false);
    });
    connection.onclose(() => {
      if (isDisposed) return;
      setIsConnected(false);
      setAppState('lobby');
    });

    connection.on('QueueJoined', () => {
      setErrorMessage(null);
      setStatusMessage(null);
      setOutgoingInvite(null);
      setAppState('searching');
    });

    connection.on('QueueUpdated', () => {
      if (appStateRef.current === 'searching') {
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
        });
      },
    );

    connection.on('DirectInviteDeclined', (declinedInviteId: string) => {
      setIncomingDirectInvite((prev) =>
        prev && prev.inviteId === declinedInviteId ? null : prev,
      );
      if (outgoingInviteRef.current) {
        setOutgoingInvite(null);
        setStatusMessage('Davet reddedildi veya süresi doldu.');
      }
      if (appStateRef.current === 'searching') {
        void fetchCompatibleWaitingUsers(false);
      }
    });

    connection.on(
      'MatchFound',
      async (
        matchedRoomId: string,
        livekitUrl: string,
        token: string,
        role: 'speaker' | 'listener',
        opponent: string,
        turnDuration: number,
      ) => {
        await cleanupLiveKitRoom();

        const initialSpeaker = role === 'speaker';
        setRoomId(matchedRoomId);
        setOpponentNickname(opponent);
        setCurrentTurn(1);
        setRemainingSeconds(turnDuration);
        setIsSpeaker(initialSpeaker);
        setPromptIndex(Math.floor(Math.random() * ICEBREAKER_PROMPTS.length));
        setFloatingReactions([]);
        setSentReactionNote(null);
        setHasVoted(false);
        setChatMessages([]);
        setStatusMessage(null);
        setErrorMessage(null);
        setAppState('in-room');

        const room = new Room();
        livekitRoomRef.current = room;

        room.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Audio && audioContainerRef.current) {
            const element = track.attach();
            element.autoplay = true;
            audioContainerRef.current.appendChild(element);
          }
        });

        room.on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((el) => el.remove());
        });

        room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
          setAudioBlocked(!room.canPlaybackAudio);
        });

        try {
          await room.connect(livekitUrl, token);
          setAudioBlocked(!room.canPlaybackAudio);
          await room.localParticipant.setMicrophoneEnabled(initialSpeaker);
        } catch (err) {
          setErrorMessage(
            err instanceof Error
              ? `LiveKit connection failed: ${err.message}`
              : 'LiveKit connection failed.',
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
            console.error('Failed to update microphone state on turn change:', err);
          }
        }
      },
    );

    connection.on('ReceiveReaction', (emoji: string) => {
      const id = ++reactionIdRef.current;
      const leftPercent = 18 + Math.floor(Math.random() * 64);
      setFloatingReactions((prev) => [...prev, { id, emoji, leftPercent }]);
      window.setTimeout(() => {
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
        setAppState('voting');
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
        setAppState('chat');
      },
    );

    connection.on(
      'ReceiveChatMessage',
      (senderNickname: string, message: string, timestamp: string) => {
        const id = ++chatMsgIdRef.current;
        setChatMessages((prev) => [
          ...prev,
          { id, senderNickname, message, timestamp, isSelf: false },
        ]);
      },
    );

    connection.on('SessionEnded', async (reason: string) => {
      await cleanupLiveKitRoom();
      setRoomId('');
      setOpponentNickname('');
      setCurrentTurn(1);
      setRemainingSeconds(0);
      setIsSpeaker(false);
      setFloatingReactions([]);
      setSentReactionNote(null);
      setHasVoted(false);
      setChatMessages([]);
      setAppState('lobby');
      setStatusMessage(formatSessionEndReason(reason));
    });

    connection
      .start()
      .then(() => {
        if (isDisposed) return;
        setIsConnected(true);
        setErrorMessage(null);
      })
      .catch((err) => {
        if (isDisposed) return;
        setErrorMessage(
          `Could not connect to SignalR hub at ${HUB_URL}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });

    return () => {
      isDisposed = true;
      void cleanupLiveKitRoom();
      void connection.stop();
    };
  }, []);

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
      setErrorMessage('Please enter a nickname.');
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
        err instanceof Error ? err.message : 'Failed to join queue.',
      );
    }
  };

  const handleBrowseWaiting = async () => {
    const trimmed = nickname.trim();
    if (!trimmed) {
      setErrorMessage('Please enter a nickname.');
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
      setAppState('searching');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load waiting list.',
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
          err instanceof Error ? err.message : 'Failed to join queue.',
        );
      }
      return;
    }

    setQueueMode(mode);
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
      setErrorMessage('Kullanıcı artık bekleyenler listesinde uygun değil.');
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
        setStatusMessage('Davet artık geçerli değil.');
      }
    }
  };

  const handleCancelSearch = async () => {
    const connection = connectionRef.current;
    if (!connection) return;

    try {
      await connection.invoke('LeaveQueue');
    } catch (err) {
      console.error('Failed to leave queue:', err);
    } finally {
      setIsBrowsingWaiting(false);
      setOutgoingInvite(null);
      setIncomingDirectInvite(null);
      setWaitingUsers([]);
      setQueueMode('random');
      setAppState('lobby');
    }
  };

  const handleSendReaction = async (emoji: string) => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('SendReaction', roomId, emoji);
      setSentReactionNote(`Gönderildi: ${emoji}`);
      window.setTimeout(() => {
        setSentReactionNote((prev) => (prev === `Gönderildi: ${emoji}` ? null : prev));
      }, 1200);
    } catch (err) {
      console.error('Failed to send reaction:', err);
    }
  };

  const handlePassTurn = async () => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('PassTurn', roomId);
    } catch (err) {
      console.error('Failed to pass turn:', err);
    }
  };

  const handleLeaveRoom = async () => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('LeaveRoom', roomId);
    } catch (err) {
      console.error('Failed to leave room:', err);
      await cleanupLiveKitRoom();
      setAppState('lobby');
    }
  };

  const handleSubmitDecision = async (wantToContinue: boolean) => {
    const connection = connectionRef.current;
    if (!connection || !roomId || hasVoted) return;

    setHasVoted(true);
    try {
      await connection.invoke('SubmitDecision', roomId, wantToContinue);
    } catch (err) {
      console.error('Failed to submit decision:', err);
      setHasVoted(false);
    }
  };

  const handleSendChatMessage = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    const connection = connectionRef.current;
    if (!trimmed || !connection || !roomId) return;

    setChatInput('');
    const id = ++chatMsgIdRef.current;
    setChatMessages((prev) => [
      ...prev,
      {
        id,
        senderNickname: nicknameRef.current || 'Ben',
        message: trimmed,
        timestamp: new Date().toISOString(),
        isSelf: true,
      },
    ]);

    try {
      await connection.invoke('SendChatMessage', roomId, trimmed);
    } catch (err) {
      console.error('Failed to send chat message:', err);
    }
  };

  const handleLeaveChat = async () => {
    const connection = connectionRef.current;
    if (!connection || !roomId) return;

    try {
      await connection.invoke('LeaveChat', roomId);
    } catch (err) {
      console.error('Failed to leave chat:', err);
      setAppState('lobby');
    }
  };

  const handleNextPrompt = () => {
    setPromptIndex((prev) => (prev + 1) % ICEBREAKER_PROMPTS.length);
  };

  const handleEnableAudio = async () => {
    const room = livekitRoomRef.current;
    if (!room) return;

    try {
      await room.startAudio();
      setAudioBlocked(!room.canPlaybackAudio);
    } catch (err) {
      console.error('Failed to start audio:', err);
    }
  };

  return (
    <main className="card">
      {appState === 'in-room' && (
        <div className="floating-layer" aria-hidden="true">
          {floatingReactions.map((item) => (
            <span
              key={item.id}
              className="floating-emoji"
              style={{ left: `${item.leftPercent}%` }}
            >
              {item.emoji}
            </span>
          ))}
        </div>
      )}

      <div className="header">
        <h1 className="title">Hark</h1>
        <span className={`status-pill ${isConnected ? 'connected' : ''}`}>
          {isConnected ? 'SignalR Connected' : 'Disconnected'}
        </span>
      </div>

      {errorMessage && <div className="banner error">{errorMessage}</div>}
      {statusMessage && <div className="banner">{statusMessage}</div>}

      {appState === 'lobby' && (
        <section>
          <label className="field-label" htmlFor="nickname-input">
            Nickname
          </label>
          <input
            id="nickname-input"
            className="text-input"
            type="text"
            placeholder="Enter your nickname..."
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={32}
          />

          <span className="field-label">Interests</span>
          <div className="chips">
            {AVAILABLE_INTERESTS.map((interest) => {
              const selected = selectedInterests.includes(interest);
              return (
                <button
                  key={interest}
                  type="button"
                  className={`chip ${selected ? 'selected' : ''}`}
                  onClick={() => toggleInterest(interest)}
                >
                  {interest}
                </button>
              );
            })}
          </div>

          <div className="cta-row">
            <button
              type="button"
              className="primary-btn"
              disabled={!isConnected || !nickname.trim()}
              onClick={handleFindMatch}
            >
              Eşleşme Ara
            </button>
            <button
              type="button"
              className="icon-cta-btn"
              disabled={!isConnected || !nickname.trim()}
              onClick={handleBrowseWaiting}
              title="Bekleyenleri Gör"
              aria-label="Bekleyenleri Gör"
            >
              👥
            </button>
          </div>
        </section>
      )}

      {appState === 'searching' && (
        <section className="searching-box">
          <div className="mode-tabs">
            <button
              type="button"
              className={`mode-tab ${queueMode === 'random' ? 'active' : ''}`}
              onClick={() => void handleSelectQueueMode('random')}
            >
              Rastgele Eşleş
            </button>
            <button
              type="button"
              className={`mode-tab ${queueMode === 'waiting' ? 'active' : ''}`}
              onClick={() => void handleSelectQueueMode('waiting')}
            >
              Bekleyenler{waitingUsers.length > 0 ? ` (${waitingUsers.length})` : ''}
            </button>
          </div>

          {queueMode === 'random' ? (
            <>
              <div className="spinner" aria-hidden="true" />
              <p style={{ marginBottom: 8, fontWeight: 600, fontSize: '1.1rem' }}>
                Eşleşme aranıyor...
              </p>
              <p style={{ marginBottom: 24, color: '#9ca3af', fontSize: '0.9rem' }}>
                Ortak ilgi alanlarına göre eşleştiriliyorsun.
              </p>
            </>
          ) : (
            <div className="waiting-panel">
              {isWaitingListLoading ? (
                <p className="waiting-empty">Bekleyenler yükleniyor...</p>
              ) : waitingUsers.length === 0 ? (
                <p className="waiting-empty">Şu anda uygun bekleyen kullanıcı yok.</p>
              ) : (
                <div className="waiting-list">
                  {waitingUsers.map((user) => {
                    const isInvitingThis = outgoingInvite?.targetUserId === user.userId;
                    return (
                      <div key={user.userId} className="waiting-card">
                        <div>
                          <div className="waiting-name">
                            {user.nickname}, {user.age}
                          </div>
                          {user.bio && <div className="waiting-bio">{user.bio}</div>}
                          {user.interests.length > 0 && (
                            <div className="waiting-interests">
                              {user.interests.join(' · ')}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="invite-btn"
                          disabled={Boolean(outgoingInvite)}
                          onClick={() => void handleSendDirectInvite(user)}
                        >
                          {isInvitingThis ? 'Bekleniyor...' : 'Davet Et'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="secondary-btn"
            onClick={handleCancelSearch}
          >
            Vazgeç
          </button>
        </section>
      )}

      {incomingDirectInvite && (
        <div className="invite-modal-backdrop">
          <div className="invite-modal">
            <h3>Sesli Sohbet Daveti</h3>
            <p>
              <strong>{incomingDirectInvite.fromNickname}</strong> ({incomingDirectInvite.fromAge}) seninle konuşmak istiyor.
            </p>
            {incomingDirectInvite.fromBio && (
              <p className="waiting-bio">{incomingDirectInvite.fromBio}</p>
            )}
            <div className="cta-row">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void handleRespondDirectInvite(incomingDirectInvite.inviteId, false)}
              >
                Reddet
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void handleRespondDirectInvite(incomingDirectInvite.inviteId, true)}
              >
                Kabul Et
              </button>
            </div>
          </div>
        </div>
      )}

      {appState === 'in-room' && (
        <section>
          {audioBlocked && (
            <div className="banner warning">
              <span>Browser blocked audio autoplay.</span>
              <button
                type="button"
                className="warning-btn"
                onClick={handleEnableAudio}
              >
                Click to Enable Audio
              </button>
            </div>
          )}

          <div className="room-meta">
            <div>
              <div className="meta-label">Matched With</div>
              <div className="meta-value">{opponentNickname}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="meta-label">Turn</div>
              <div className="meta-value">Turn {currentTurn}/2</div>
            </div>
          </div>

          <div className="timer-display">{remainingSeconds}s</div>

          <div className={`role-badge ${isSpeaker ? 'speaker' : 'listener'}`}>
            {isSpeaker ? 'YOUR TURN TO SPEAK 🎙️' : 'LISTENING MODE 🎧'}
          </div>

          {!isSpeaker && (
            <div className="controls-section">
              <div className="reaction-bar" aria-label="Reactions">
                {REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="reaction-btn"
                    onClick={() => handleSendReaction(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <div className="reaction-feedback">{sentReactionNote ?? ''}</div>
            </div>
          )}

          {isSpeaker && (
            <div className="controls-section">
              <div className="icebreaker-card">
                <div className="icebreaker-header">
                  <span className="icebreaker-title">Icebreaker Topic 💡</span>
                  <button
                    type="button"
                    className="icebreaker-next-btn"
                    onClick={handleNextPrompt}
                  >
                    Sonraki Soru ↻
                  </button>
                </div>
                <p className="icebreaker-text">
                  {ICEBREAKER_PROMPTS[promptIndex]}
                </p>
              </div>

              <button
                type="button"
                className="pass-turn-btn"
                onClick={handlePassTurn}
              >
                Pass Turn ➡️
              </button>
            </div>
          )}

          <button
            type="button"
            className="danger-btn"
            onClick={handleLeaveRoom}
          >
            Leave Room
          </button>

          {roomId && (
            <p
              style={{
                marginTop: 14,
                textAlign: 'center',
                fontSize: '0.75rem',
                color: '#6b7280',
              }}
            >
              Room: {roomId}
            </p>
          )}
        </section>
      )}

      {appState === 'voting' && (
        <section className="voting-box">
          <div className="voting-countdown">
            Karar Süresi: {voteRemainingSeconds}s
          </div>
          <p className="voting-question">
            <strong>{opponentNickname}</strong> ile sohbete devam etmek ister misin?
          </p>

          {hasVoted ? (
            <div className="banner">
              Kararın iletildi, karşı tarafın seçimi bekleniyor...
            </div>
          ) : (
            <div className="voting-actions">
              <button
                type="button"
                className="vote-yes-btn"
                onClick={() => handleSubmitDecision(true)}
              >
                Devam Et ❤️
              </button>
              <button
                type="button"
                className="vote-no-btn"
                onClick={() => handleSubmitDecision(false)}
              >
                Bitir 👋
              </button>
            </div>
          )}
        </section>
      )}

      {appState === 'chat' && (
        <section>
          <div className="chat-header">
            <div>
              <div className="meta-label">Eşleşme Başarılı 🎉</div>
              <div className="meta-value">{opponentNickname}</div>
            </div>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleLeaveChat}
            >
              Sohbetten Ayrıl
            </button>
          </div>

          <div className="chat-messages">
            {chatMessages.length === 0 ? (
              <p className="chat-empty">
                Karşılıklı eşleştiniz! İlk mesajı göndererek sohbete başlayabilirsin.
              </p>
            ) : (
              chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`chat-bubble ${msg.isSelf ? 'self' : 'partner'}`}
                >
                  <div>{msg.message}</div>
                  <div className="chat-meta">
                    {msg.senderNickname} ·{' '}
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <form className="chat-form" onSubmit={handleSendChatMessage}>
            <input
              className="chat-input"
              type="text"
              placeholder="Mesaj yaz..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button type="submit" className="chat-send-btn">
              Gönder
            </button>
          </form>
        </section>
      )}

      <div ref={audioContainerRef} style={{ display: 'none' }} />
    </main>
  );
}

export default App;
