import { useEffect, useRef, useState } from 'react';
import type {
  AdminUserSummary,
  AppStatePayload,
  AuthStatusResponse,
  BotAccountPublic,
  BotUser,
  BotWelcomeConfig,
  ChatType,
  DayOfWeek,
  DiscoveredChat,
  InlineButton,
  LiveEvent,
  MediaAttachment,
  ParseMode,
  PublicUser,
  TargetChat,
  UserRole,
} from './types';

// Session token held strictly in memory (never localStorage/sessionStorage)
let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export function mediaUrlWithAuth(url: string): string {
  if (!memorySessionToken) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(memorySessionToken)}`;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers });
  const rawText = await res.text().catch(() => '');
  let data = {} as T & { error?: string };
  try {
    data = rawText ? (JSON.parse(rawText) as T & { error?: string }) : ({} as T & { error?: string });
  } catch {
    data = {} as T & { error?: string };
  }
  if (!res.ok) {
    const fallbackDetail = rawText && !rawText.trim().startsWith('<') ? `: ${rawText.slice(0, 120)}` : '';
    const err = new Error(
      data?.error || `Erro na requisição (${res.status}) em ${path}${fallbackDetail}`,
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  authStatus: () => apiRequest<AuthStatusResponse>('/api/auth/status'),
  setupAdmin: (payload: { username: string; displayName?: string; password: string }) =>
    apiRequest<{ token: string; user: PublicUser }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  register: (payload: { username: string; displayName?: string; password: string }) =>
    apiRequest<{ token: string; user: PublicUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (username: string, password: string) =>
    apiRequest<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getState: () => apiRequest<AppStatePayload>('/api/state'),
  uploadMedia: async (file: File, audioMode?: 'audio' | 'voice'): Promise<MediaAttachment> => {
    const { signedUrl, attachment } = await apiRequest<{
      signedUrl: string;
      attachment: MediaAttachment;
    }>('/api/upload/signed-url', {
      method: 'POST',
      body: JSON.stringify({
        originalName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        audioMode,
      }),
    });

    const uploadRes = await fetch(signedUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
      },
      body: file,
    });
    if (!uploadRes.ok) {
      const detail = await uploadRes.text().catch(() => '');
      throw new Error(`Falha ao enviar arquivo para o Storage (${uploadRes.status})${detail ? `: ${detail.slice(0, 100)}` : ''}`);
    }
    return attachment;
  },
  addBot: (token: string, label?: string) =>
    apiRequest<{ bot: BotAccountPublic; updated: boolean }>('/api/bots', {
      method: 'POST',
      body: JSON.stringify({ token, label }),
    }),
  updateBot: (id: string, patch: { label?: string; active?: boolean }) =>
    apiRequest<BotAccountPublic>(`/api/bots/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  updateBotWelcome: (id: string, payload: BotWelcomeConfig) =>
    apiRequest<{ bot: BotAccountPublic; webhookWarning?: string }>(`/api/bots/${encodeURIComponent(id)}/welcome`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  verifyBot: (id: string) =>
    apiRequest<BotAccountPublic>(`/api/bots/${encodeURIComponent(id)}/verify`, { method: 'POST' }),
  discoverChats: (id: string, autoImport = false) =>
    apiRequest<{
      bot: BotAccountPublic;
      discovered: DiscoveredChat[];
      totalUpdates: number;
      importedCount: number;
    }>(`/api/bots/${encodeURIComponent(id)}/discover-chats`, {
      method: 'POST',
      body: JSON.stringify({ autoImport }),
    }),
  syncBotUsers: (id: string) =>
    apiRequest<{ syncedCount: number; totalDetected: number; botUsers: BotUser[] }>(
      `/api/bots/${encodeURIComponent(id)}/sync-users`,
      { method: 'POST' },
    ),
  broadcastBotUsers: (payload: {
    botUserIds: string[];
    text: string;
    parseMode: ParseMode;
    photo: MediaAttachment | null;
    video: MediaAttachment | null;
    audio: MediaAttachment | null;
    buttons: InlineButton[];
    disableWebPreview: boolean;
  }) =>
    apiRequest<{ sent: number; failed: number; total: number }>('/api/bot-users/broadcast', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cronTick: () => apiRequest<{ ok: boolean; checkedAt: string }>('/api/cron/tick', { method: 'POST' }),
  deleteBot: (id: string) => apiRequest<{ ok: boolean }>(`/api/bots/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  addChat: (payload: { chatId: string; title?: string; botId: string; type?: ChatType; verify?: boolean }) =>
    apiRequest<{ chat: TargetChat; updated: boolean }>('/api/chats', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateChat: (id: string, patch: { title?: string; botId?: string; active?: boolean }) =>
    apiRequest<TargetChat>(`/api/chats/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  verifyChat: (id: string) => apiRequest<TargetChat>(`/api/chats/${encodeURIComponent(id)}/verify`, { method: 'POST' }),
  deleteChat: (id: string) => apiRequest<{ ok: boolean }>(`/api/chats/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createMessage: (payload: {
    title: string;
    text: string;
    parseMode: ParseMode;
    days: DayOfWeek[];
    time: string;
    botId: string | 'chat_default';
    chatIds: string[];
    photo: MediaAttachment | null;
    video: MediaAttachment | null;
    audio: MediaAttachment | null;
    buttons: InlineButton[];
    disableWebPreview: boolean;
    active: boolean;
  }) =>
    apiRequest('/api/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMessage: (
    id: string,
    payload: {
      title: string;
      text: string;
      parseMode: ParseMode;
      days: DayOfWeek[];
      time: string;
      botId: string | 'chat_default';
      chatIds: string[];
      photo: MediaAttachment | null;
      video: MediaAttachment | null;
      audio: MediaAttachment | null;
      buttons: InlineButton[];
      disableWebPreview: boolean;
      active: boolean;
    },
  ) =>
    apiRequest(`/api/messages/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  updateSchedule: (id: string, patch: { time?: string; days?: DayOfWeek[]; active?: boolean }) =>
    apiRequest(`/api/messages/${encodeURIComponent(id)}/schedule`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  duplicateMessage: (id: string) =>
    apiRequest(`/api/messages/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  sendMessageNow: (id: string, chatIds?: string[]) =>
    apiRequest<{ sent: number; failed: number; total: number }>(
      `/api/messages/${encodeURIComponent(id)}/send-now`,
      {
        method: 'POST',
        body: JSON.stringify(chatIds ? { chatIds } : {}),
      },
    ),
  deleteMessage: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/messages/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  retryLog: (id: string) =>
    apiRequest<{ sent: number; failed: number; total: number }>(`/api/logs/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),
  clearLogs: () => apiRequest<{ ok: boolean }>('/api/logs', { method: 'DELETE' }),
  updateSettings: (patch: { timezone?: string; schedulerEnabled?: boolean }) =>
    apiRequest('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  changeOwnPassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ ok: boolean }>('/api/settings/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  // Admin User Management
  listUsers: () =>
    apiRequest<{ users: AdminUserSummary[]; registrationEnabled: boolean }>('/api/admin/users'),
  createUser: (payload: { username: string; displayName?: string; password: string; role: UserRole }) =>
    apiRequest<{ users: AdminUserSummary[] }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    patch: { displayName?: string; active?: boolean; role?: UserRole; newPassword?: string },
  ) =>
    apiRequest<{ users: AdminUserSummary[] }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteUser: (id: string) =>
    apiRequest<{ users: AdminUserSummary[] }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  updateAdminSettings: (patch: { registrationEnabled: boolean }) =>
    apiRequest<{ registrationEnabled: boolean }>('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};

export function useLiveEvents(enabled: boolean, onEvent: (event: LiveEvent) => void): boolean {
  const [connected, setConnected] = useState(false);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let cancelled = false;
    let everOpened = false;
    let failedAttempts = 0;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const tokenParam = memorySessionToken ? `?token=${encodeURIComponent(memorySessionToken)}` : '';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws${tokenParam}`);

      ws.onopen = () => {
        everOpened = true;
        failedAttempts = 0;
        if (!cancelled) setConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as LiveEvent;
          handlerRef.current(parsed);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        failedAttempts += 1;
        // On serverless hosts (e.g. Vercel) WebSockets are unsupported; stop retrying after 2 failed handshakes
        if (!everOpened && failedAttempts >= 2) {
          return;
        }
        reconnectTimer = window.setTimeout(connect, 2500);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [enabled]);

  return connected;
}
