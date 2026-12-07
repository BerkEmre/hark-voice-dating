import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';
import RNCallKeep from 'react-native-callkeep';
import VoipPushNotification from 'react-native-voip-push-notification';
import { registerDeviceToken } from './api';

const PENDING_MATCH_STORAGE_KEY = '@hark_pending_match';

export interface PendingMatchCall {
  roomId: string;
  callUuid: string;
  opponentNickname: string;
  expiresAt?: number;
  answered?: boolean;
}

interface CallNotificationCallbacks {
  onAnswerMatch: (roomId: string, callUuid: string) => void;
  onDeclineMatch: (roomId: string, callUuid: string) => void;
}

let isCallKeepInitialized = false;

export async function setupCallKeep(): Promise<void> {
  if (isCallKeepInitialized || Platform.OS === 'web') {
    return;
  }

  try {
    await RNCallKeep.setup({
      ios: {
        appName: 'Hark',
        supportsVideo: false,
        maximumCallGroups: '1',
        maximumCallsPerCallGroup: '1',
      },
      android: {
        alertTitle: 'Permissions required',
        alertDescription:
          'Hark needs phone account permission to ring when a match is found.',
        cancelButton: 'Cancel',
        okButton: 'OK',
        additionalPermissions: [],
        selfManaged: false,
      },
    });

    if (Platform.OS === 'android') {
      RNCallKeep.setAvailable(true);
    }

    isCallKeepInitialized = true;
  } catch (err) {
    console.warn('RNCallKeep setup failed:', err);
  }
}

export async function savePendingMatchCall(
  match: PendingMatchCall,
): Promise<void> {
  await AsyncStorage.setItem(PENDING_MATCH_STORAGE_KEY, JSON.stringify(match));
}

export async function getPendingMatchCall(): Promise<PendingMatchCall | null> {
  const raw = await AsyncStorage.getItem(PENDING_MATCH_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingMatchCall;
  } catch {
    return null;
  }
}

export async function clearPendingMatchCall(): Promise<void> {
  await AsyncStorage.removeItem(PENDING_MATCH_STORAGE_KEY);
}

export function endNativeCall(callUuid: string | null | undefined): void {
  if (!callUuid || Platform.OS === 'web') return;
  try {
    RNCallKeep.endCall(callUuid);
  } catch (err) {
    console.warn('RNCallKeep.endCall failed:', err);
  }
}

export async function handleRemotePushData(
  data: Record<string, string | object | undefined> | undefined,
  options: { displayCallUi?: boolean } = { displayCallUi: true },
): Promise<void> {
  if (!data) return;

  const type = typeof data.type === 'string' ? data.type : '';
  const roomId = typeof data.roomId === 'string' ? data.roomId : '';
  const callUuid = typeof data.callUuid === 'string' ? data.callUuid : '';
  const opponentNickname =
    typeof data.opponentNickname === 'string' && data.opponentNickname.trim()
      ? data.opponentNickname
      : 'Hark Match';

  if (type === 'incoming_match' && roomId && callUuid) {
    const expiresAt =
      typeof data.expiresAt === 'string' ? Number(data.expiresAt) : undefined;

    await savePendingMatchCall({
      roomId,
      callUuid,
      opponentNickname,
      expiresAt,
      answered: false,
    });

    if (options.displayCallUi !== false) {
      await setupCallKeep();
      RNCallKeep.displayIncomingCall(
        callUuid,
        opponentNickname,
        opponentNickname,
        'generic',
        false,
      );
    }
  } else if (type === 'cancel_match' && callUuid) {
    endNativeCall(callUuid);
    await clearPendingMatchCall();
  }
}

export async function registerAndroidFcmBackgroundHandler(): Promise<void> {
  if (Platform.OS !== 'android') return;

  const messagingInstance = getMessaging();
  setBackgroundMessageHandler(messagingInstance, async (remoteMessage) => {
    await handleRemotePushData(remoteMessage.data);
  });
}

export function initializeCallNotificationListeners(
  serverUrl: string,
  callbacks: CallNotificationCallbacks,
): () => void {
  if (Platform.OS === 'web') {
    return () => {};
  }

  void setupCallKeep();

  const onAnswerCall = async ({ callUUID }: { callUUID: string }) => {
    if (Platform.OS === 'android') {
      RNCallKeep.backToForeground();
    }

    const pending = await getPendingMatchCall();
    if (pending && pending.callUuid === callUUID) {
      await savePendingMatchCall({ ...pending, answered: true });
      callbacks.onAnswerMatch(pending.roomId, callUUID);
    }
  };

  const onEndCall = async ({ callUUID }: { callUUID: string }) => {
    const pending = await getPendingMatchCall();
    if (pending && pending.callUuid === callUUID) {
      await clearPendingMatchCall();
      callbacks.onDeclineMatch(pending.roomId, callUUID);
    }
  };

  RNCallKeep.addEventListener('answerCall', onAnswerCall);
  RNCallKeep.addEventListener('endCall', onEndCall);

  const cleanups: Array<() => void> = [
    () => RNCallKeep.removeEventListener('answerCall'),
    () => RNCallKeep.removeEventListener('endCall'),
  ];

  if (Platform.OS === 'ios') {
    const onVoipRegister = (token: string) => {
      if (!token) return;
      void registerDeviceToken(serverUrl, {
        platform: 'ios',
        voipToken: token,
      }).catch((err) => {
        console.warn('Failed to register iOS VoIP token:', err);
      });
    };

    const onVoipNotification = (rawNotification: object) => {
      const notification = rawNotification as Record<string, unknown>;
      const uuid =
        typeof notification.uuid === 'string'
          ? notification.uuid
          : typeof notification.callUuid === 'string'
            ? notification.callUuid
            : '';

      // AppDelegate.swift already calls RNCallKeep.reportNewIncomingCall for PushKit.
      void handleRemotePushData(
        notification as Record<string, string | object | undefined>,
        { displayCallUi: false },
      ).finally(() => {
        if (uuid) {
          VoipPushNotification.onVoipNotificationCompleted(uuid);
        }
      });
    };

    VoipPushNotification.addEventListener('register', onVoipRegister);
    VoipPushNotification.addEventListener('notification', onVoipNotification);
    VoipPushNotification.registerVoipToken();

    cleanups.push(() => {
      VoipPushNotification.removeEventListener('register');
      VoipPushNotification.removeEventListener('notification');
    });
  } else if (Platform.OS === 'android') {
    const messagingInstance = getMessaging();

    void (async () => {
      try {
        if (Number(Platform.Version) >= 33) {
          await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          );
        }
        await requestPermission(messagingInstance);
        const token = await getToken(messagingInstance);
        if (token) {
          await registerDeviceToken(serverUrl, {
            platform: 'android',
            fcmToken: token,
          });
        }
      } catch (err) {
        console.warn('Failed to register Android FCM token:', err);
      }
    })();

    const unsubTokenRefresh = onTokenRefresh(messagingInstance, (token: string) => {
      if (!token) return;
      void registerDeviceToken(serverUrl, {
        platform: 'android',
        fcmToken: token,
      }).catch(() => undefined);
    });

    const unsubForeground = onMessage(messagingInstance, async (remoteMessage) => {
      await handleRemotePushData(remoteMessage.data);
    });

    cleanups.push(unsubTokenRefresh, unsubForeground);
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
