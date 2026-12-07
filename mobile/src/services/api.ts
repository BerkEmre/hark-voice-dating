import { getFirebaseIdToken } from '../config/firebase';
import type { ProfileResponse, UpsertProfilePayload } from '../types';

function normalizeBaseUrl(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, '');
}

async function authorizedFetch(
  serverUrl: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = await getFirebaseIdToken();
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  return fetch(`${normalizeBaseUrl(serverUrl)}${path}`, {
    ...init,
    headers,
  });
}

export async function fetchMyProfile(
  serverUrl: string,
): Promise<ProfileResponse> {
  const res = await authorizedFetch(serverUrl, '/api/profile/me', {
    method: 'GET',
  });
  if (!res.ok) {
    throw new Error(`Profile fetch failed (${res.status})`);
  }
  return (await res.json()) as ProfileResponse;
}

export async function upsertMyProfile(
  serverUrl: string,
  payload: UpsertProfilePayload,
): Promise<ProfileResponse> {
  const res = await authorizedFetch(serverUrl, '/api/profile/me', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error || `Profile update failed (${res.status})`);
  }
  return (await res.json()) as ProfileResponse;
}

export async function registerDeviceToken(
  serverUrl: string,
  payload: {
    platform: 'ios' | 'android';
    fcmToken?: string | null;
    voipToken?: string | null;
  },
): Promise<void> {
  const res = await authorizedFetch(serverUrl, '/api/devices/token', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Device token registration failed (${res.status})`);
  }
}

export async function unregisterDeviceToken(serverUrl: string): Promise<void> {
  await authorizedFetch(serverUrl, '/api/devices/token', {
    method: 'DELETE',
  }).catch(() => undefined);
}

export async function deleteMyAccount(serverUrl: string): Promise<void> {
  const res = await authorizedFetch(serverUrl, '/api/profile/me', {
    method: 'DELETE',
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error || `Account deletion failed (${res.status})`);
  }
}

export async function blockUser(
  serverUrl: string,
  payload: { targetUserId: string; roomId?: string },
): Promise<void> {
  const res = await authorizedFetch(serverUrl, '/api/moderation/block', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error || `Block failed (${res.status})`);
  }
}

export async function reportUser(
  serverUrl: string,
  payload: {
    targetUserId: string;
    roomId?: string;
    reason: string;
    details?: string;
    alsoBlock?: boolean;
  },
): Promise<void> {
  const res = await authorizedFetch(serverUrl, '/api/moderation/report', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error || `Report failed (${res.status})`);
  }
}
