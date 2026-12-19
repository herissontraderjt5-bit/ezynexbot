import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AdminUserSummary,
  AppSettings,
  AppStatePayload,
  BotAccountPublic,
  BotUser,
  BotWelcomeConfig,
  DayOfWeek,
  DeliveryLog,
  MediaAttachment,
  PublicUser,
  ScheduledMessage,
  ScheduleTodayStatus,
  TargetChat,
  TodaySummary,
  UserRole,
} from '../src/types.ts';
import { getSupabaseClient } from './supabase.ts';

export interface StoredUser {
  id: string;
  username: string; // normalized lowercase
  displayName: string;
  role: UserRole;
  active: boolean;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

export interface StoredUserSettings {
  timezone: string;
  schedulerEnabled: boolean;
}

export interface StoredBotAccount {
  id: string;
  ownerId: string;
  label: string;
  token: string;
  telegramId: number;
  username: string;
  firstName: string;
  active: boolean;
  welcomeConfig?: BotWelcomeConfig;
  verifiedAt: string;
  createdAt: string;
}

export interface StoredSession {
  userId: string;
  expiresAt: string;
}

export interface StoreSchema {
  users: StoredUser[];
  userSettings: Record<string, StoredUserSettings>;
  mediaOwners: Record<string, string>; // fileName -> userId
  registrationEnabled: boolean;
  bots: StoredBotAccount[];
  chats: TargetChat[];
  botUsers: BotUser[];
  messages: ScheduledMessage[];
  logs: DeliveryLog[];
  lastRunKeys: Record<string, string>; // key: `${dateKey}:${messageId}:${time}` -> ISO
  sessions: Record<string, StoredSession>; // token -> session
  settings: {
    timezone: string;
    schedulerEnabled: boolean;
  };
}

export const DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'ezynex-data')
  : path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const LEGACY_STORE_PATH = path.join(path.resolve(process.cwd(), 'data'), 'store.json');

const DEFAULT_USER_SETTINGS: StoredUserSettings = {
  timezone: 'America/Sao_Paulo',
  schedulerEnabled: true,
};

const DEFAULT_STORE: StoreSchema = {
  users: [],
  userSettings: {},
  mediaOwners: {},
  registrationEnabled: false,
  bots: [],
  chats: [],
  botUsers: [],
  messages: [],
  logs: [],
  lastRunKeys: {},
  sessions: {},
  settings: {
    timezone: 'America/Sao_Paulo',
    schedulerEnabled: true,
  },
};

function ensureDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

let cachedStore: StoreSchema | null = null;
let lastSyncedSnapshot: StoreSchema | null = null;
let persistChain: Promise<void> = Promise.resolve();

function rowToUser(row: Record<string, unknown>): StoredUser {
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role === 'admin' ? 'admin' : 'user',
    active: Boolean(row.active),
    passwordSalt: String(row.password_salt),
    passwordHash: String(row.password_hash),
    createdAt: String(row.created_at),
  };
}

function userToRow(u: StoredUser) {
  return {
    id: u.id,
    username: u.username,
    display_name: u.displayName,
    role: u.role,
    active: u.active,
    password_salt: u.passwordSalt,
    password_hash: u.passwordHash,
    created_at: u.createdAt,
  };
}

function rowToBot(row: Record<string, unknown>): StoredBotAccount {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    label: String(row.label),
    token: String(row.token),
    telegramId: Number(row.telegram_id),
    username: String(row.username),
    firstName: String(row.first_name),
    active: Boolean(row.active),
    welcomeConfig: (row.welcome_config as BotWelcomeConfig | null) ?? undefined,
    verifiedAt: String(row.verified_at),
    createdAt: String(row.created_at),
  };
}

function botToRow(b: StoredBotAccount) {
  return {
    id: b.id,
    owner_id: b.ownerId,
    label: b.label,
    token: b.token,
    telegram_id: b.telegramId,
    username: b.username,
    first_name: b.firstName,
    active: b.active,
    welcome_config: b.welcomeConfig ?? null,
    verified_at: b.verifiedAt,
    created_at: b.createdAt,
  };
}

function rowToChat(row: Record<string, unknown>): TargetChat {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    chatId: String(row.chat_id),
    type: row.type as TargetChat['type'],
    botId: String(row.bot_id),
    username: row.username ? String(row.username) : undefined,
    active: Boolean(row.active),
    verifiedAt: row.verified_at ? String(row.verified_at) : undefined,
    createdAt: String(row.created_at),
  };
}

function chatToRow(c: TargetChat) {
  return {
    id: c.id,
    owner_id: c.ownerId,
    title: c.title,
    chat_id: c.chatId,
    type: c.type,
    bot_id: c.botId,
    username: c.username ?? null,
    active: c.active,
    verified_at: c.verifiedAt ?? null,
    created_at: c.createdAt,
  };
}

function rowToBotUser(row: Record<string, unknown>): BotUser {
  const id = String(row.id);
  const photoFileId = row.photo_file_id ? String(row.photo_file_id) : undefined;
  return {
    id,
    ownerId: String(row.owner_id),
    botId: String(row.bot_id),
    telegramUserId: String(row.telegram_user_id),
    firstName: String(row.first_name),
    lastName: row.last_name ? String(row.last_name) : undefined,
    username: row.username ? String(row.username) : undefined,
    languageCode: row.language_code ? String(row.language_code) : undefined,
    isPremium: Boolean(row.is_premium),
    photoFileId,
    photoUrl: photoFileId ? `/api/bot-users/${encodeURIComponent(id)}/photo` : undefined,
    lastMessageText: row.last_message_text ? String(row.last_message_text) : undefined,
    interactionCount: Number(row.interaction_count ?? 1),
    firstSeenAt: String(row.first_seen_at),
    lastSeenAt: String(row.last_seen_at),
  };
}

function botUserToRow(u: BotUser) {
  return {
    id: u.id,
    owner_id: u.ownerId,
    bot_id: u.botId,
    telegram_user_id: u.telegramUserId,
    first_name: u.firstName,
    last_name: u.lastName ?? null,
    username: u.username ?? null,
    language_code: u.languageCode ?? null,
    is_premium: u.isPremium,
    photo_file_id: u.photoFileId ?? null,
    last_message_text: u.lastMessageText ?? null,
    interaction_count: u.interactionCount,
    first_seen_at: u.firstSeenAt,
    last_seen_at: u.lastSeenAt,
  };
}

function rowToMessage(row: Record<string, unknown>): ScheduledMessage {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    text: String(row.text),
    parseMode: row.parse_mode === 'HTML' ? 'HTML' : 'none',
    days: Array.isArray(row.days) ? (row.days as DayOfWeek[]) : [],
    time: String(row.time),
    botId: String(row.bot_id),
    chatIds: Array.isArray(row.chat_ids) ? (row.chat_ids as string[]) : [],
    photo: (row.photo as MediaAttachment | null) ?? null,
    video: (row.video as MediaAttachment | null) ?? null,
    audio: (row.audio as MediaAttachment | null) ?? null,
    buttons: Array.isArray(row.buttons) ? (row.buttons as ScheduledMessage['buttons']) : [],
    disableWebPreview: Boolean(row.disable_web_preview),
    active: Boolean(row.active),
    lastSentAt: row.last_sent_at ? String(row.last_sent_at) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function messageToRow(m: ScheduledMessage) {
  return {
    id: m.id,
    owner_id: m.ownerId,
    title: m.title,
    text: m.text,
    parse_mode: m.parseMode,
    days: m.days,
    time: m.time,
    bot_id: m.botId,
    chat_ids: m.chatIds,
    photo: m.photo ?? null,
    video: m.video ?? null,
    audio: m.audio ?? null,
    buttons: m.buttons,
    disable_web_preview: m.disableWebPreview,
    active: m.active,
    last_sent_at: m.lastSentAt ?? null,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  };
}

function rowToLog(row: Record<string, unknown>): DeliveryLog {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    messageId: String(row.message_id),
    messageTitle: String(row.message_title),
    botId: String(row.bot_id),
    botLabel: String(row.bot_label),
    botUsername: String(row.bot_username),
    chatRecordId: String(row.chat_record_id),
    chatId: String(row.chat_id),
    chatTitle: String(row.chat_title),
    chatType: row.chat_type as DeliveryLog['chatType'],
    trigger: row.trigger as DeliveryLog['trigger'],
    mediaSummary: String(row.media_summary),
    scheduledDateKey: String(row.scheduled_date_key),
    scheduledTime: String(row.scheduled_time),
    status: row.status as DeliveryLog['status'],
    telegramMessageId: row.telegram_message_id != null ? Number(row.telegram_message_id) : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
    durationMs: row.duration_ms != null ? Number(row.duration_ms) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function logToRow(l: DeliveryLog) {
  return {
    id: l.id,
    owner_id: l.ownerId,
    message_id: l.messageId,
    message_title: l.messageTitle,
    bot_id: l.botId,
    bot_label: l.botLabel,
    bot_username: l.botUsername,
    chat_record_id: l.chatRecordId,
    chat_id: l.chatId,
    chat_title: l.chatTitle,
    chat_type: l.chatType,
    trigger: l.trigger,
    media_summary: l.mediaSummary,
    scheduled_date_key: l.scheduledDateKey,
    scheduled_time: l.scheduledTime,
    status: l.status,
    telegram_message_id: l.telegramMessageId ?? null,
    error_message: l.errorMessage ?? null,
    duration_ms: l.durationMs ?? null,
    created_at: l.createdAt,
    updated_at: l.updatedAt,
  };
}

async function syncTableRows(
  table: string,
  keyCol: string,
  prevRows: Record<string, unknown>[],
  nextRows: Record<string, unknown>[],
): Promise<void> {
  const supabase = getSupabaseClient();
  const prevMap = new Map<string, string>();
  for (const r of prevRows) {
    prevMap.set(String(r[keyCol]), JSON.stringify(r));
  }

  const nextKeys = new Set<string>();
  const toUpsert: Record<string, unknown>[] = [];
  for (const r of nextRows) {
    const k = String(r[keyCol]);
    nextKeys.add(k);
    if (prevMap.get(k) !== JSON.stringify(r)) {
      toUpsert.push(r);
    }
  }

  const toDelete: string[] = [];
  for (const k of prevMap.keys()) {
    if (!nextKeys.has(k)) {
      toDelete.push(k);
    }
  }

  if (toDelete.length > 0) {
    for (let i = 0; i < toDelete.length; i += 200) {
      const chunk = toDelete.slice(i, i + 200);
      const { error } = await supabase.from(table).delete().in(keyCol, chunk);
      if (error) throw new Error(`Supabase delete ${table}: ${error.message}`);
    }
  }

  if (toUpsert.length > 0) {
    for (let i = 0; i < toUpsert.length; i += 200) {
      const chunk = toUpsert.slice(i, i + 200);
      const { error } = await supabase.from(table).upsert(chunk, { onConflict: keyCol });
      if (error) throw new Error(`Supabase upsert ${table}: ${error.message}`);
    }
  }
}

async function syncSnapshotToSupabase(next: StoreSchema): Promise<void> {
  const prev = lastSyncedSnapshot ?? structuredClone(DEFAULT_STORE);
  const supabase = getSupabaseClient();

  if (
    prev.registrationEnabled !== next.registrationEnabled ||
    JSON.stringify(prev.settings) !== JSON.stringify(next.settings)
  ) {
    const { error } = await supabase.from('app_config').upsert(
      [
        { key: 'registration_enabled', value: { enabled: next.registrationEnabled } },
        { key: 'default_settings', value: next.settings },
      ],
      { onConflict: 'key' },
    );
    if (error) throw new Error(`Supabase upsert app_config: ${error.message}`);
  }

  await syncTableRows('users', 'id', prev.users.map(userToRow), next.users.map(userToRow));

  const toUserSettingsRows = (map: Record<string, StoredUserSettings>) =>
    Object.entries(map).map(([userId, s]) => ({
      user_id: userId,
      timezone: s.timezone,
      scheduler_enabled: s.schedulerEnabled,
    }));
  await syncTableRows(
    'user_settings',
    'user_id',
    toUserSettingsRows(prev.userSettings),
    toUserSettingsRows(next.userSettings),
  );

  await syncTableRows('bots', 'id', prev.bots.map(botToRow), next.bots.map(botToRow));
  await syncTableRows('chats', 'id', prev.chats.map(chatToRow), next.chats.map(chatToRow));
  await syncTableRows('bot_users', 'id', prev.botUsers.map(botUserToRow), next.botUsers.map(botUserToRow));
  await syncTableRows('messages', 'id', prev.messages.map(messageToRow), next.messages.map(messageToRow));
  await syncTableRows('delivery_logs', 'id', prev.logs.map(logToRow), next.logs.map(logToRow));

  const toMediaOwnerRows = (map: Record<string, string>) =>
    Object.entries(map).map(([fileName, ownerId]) => ({
      file_name: fileName,
      owner_id: ownerId,
    }));
  await syncTableRows(
    'media_owners',
    'file_name',
    toMediaOwnerRows(prev.mediaOwners),
    toMediaOwnerRows(next.mediaOwners),
  );

  const toRunKeyRows = (map: Record<string, string>) =>
    Object.entries(map).map(([runKey, executedAt]) => ({
      run_key: runKey,
      executed_at: executedAt,
    }));
  await syncTableRows(
    'scheduler_run_keys',
    'run_key',
    toRunKeyRows(prev.lastRunKeys),
    toRunKeyRows(next.lastRunKeys),
  );

  const toSessionRows = (map: Record<string, StoredSession>) =>
    Object.entries(map).map(([token, s]) => ({
      token,
      user_id: s.userId,
      expires_at: s.expiresAt,
    }));
  await syncTableRows(
    'user_sessions',
    'token',
    toSessionRows(prev.sessions),
    toSessionRows(next.sessions),
  );

  lastSyncedSnapshot = next;
}

function loadLegacyFileIfAny(): Partial<StoreSchema> | null {
  if (!fs.existsSync(LEGACY_STORE_PATH)) return null;
  try {
    const raw = fs.readFileSync(LEGACY_STORE_PATH, 'utf8');
    return JSON.parse(raw) as Partial<StoreSchema>;
  } catch {
    return null;
  }
}

export async function initStore(forceRefresh = false): Promise<StoreSchema> {
  if (cachedStore && !forceRefresh) return cachedStore;
  ensureDirs();
  const supabase = getSupabaseClient();

  const [
    configRes,
    usersRes,
    userSettingsRes,
    botsRes,
    chatsRes,
    botUsersRes,
    messagesRes,
    logsRes,
    mediaOwnersRes,
    runKeysRes,
    sessionsRes,
  ] = await Promise.all([
    supabase.from('app_config').select('*'),
    supabase.from('users').select('*'),
    supabase.from('user_settings').select('*'),
    supabase.from('bots').select('*'),
    supabase.from('chats').select('*'),
    supabase.from('bot_users').select('*').order('last_seen_at', { ascending: false }),
    supabase.from('messages').select('*').order('created_at', { ascending: false }),
    supabase.from('delivery_logs').select('*').order('created_at', { ascending: false }).limit(3000),
    supabase.from('media_owners').select('*'),
    supabase.from('scheduler_run_keys').select('*'),
    supabase.from('user_sessions').select('*'),
  ]);

  const errors = [
    configRes.error,
    usersRes.error,
    userSettingsRes.error,
    botsRes.error,
    chatsRes.error,
    botUsersRes.error,
    messagesRes.error,
    logsRes.error,
    mediaOwnersRes.error,
    runKeysRes.error,
    sessionsRes.error,
  ].filter(Boolean);

  if (errors.length > 0) {
    throw new Error(`Falha ao carregar banco Supabase: ${errors[0]!.message}`);
  }

  const configMap = new Map<string, unknown>();
  for (const row of configRes.data ?? []) {
    configMap.set(String(row.key), row.value);
  }
  const regVal = configMap.get('registration_enabled') as { enabled?: boolean } | undefined;
  const defSettings = configMap.get('default_settings') as { timezone?: string; schedulerEnabled?: boolean } | undefined;

  const userSettings: Record<string, StoredUserSettings> = {};
  for (const row of userSettingsRes.data ?? []) {
    userSettings[String(row.user_id)] = {
      timezone: String(row.timezone || DEFAULT_USER_SETTINGS.timezone),
      schedulerEnabled: Boolean(row.scheduler_enabled),
    };
  }

  const mediaOwners: Record<string, string> = {};
  for (const row of mediaOwnersRes.data ?? []) {
    mediaOwners[String(row.file_name)] = String(row.owner_id);
  }

  const lastRunKeys: Record<string, string> = {};
  for (const row of runKeysRes.data ?? []) {
    lastRunKeys[String(row.run_key)] = String(row.executed_at);
  }

  const sessions: Record<string, StoredSession> = {};
  const nowMs = Date.now();
  for (const row of sessionsRes.data ?? []) {
    const expiresAt = String(row.expires_at);
    if (Date.parse(expiresAt) > nowMs) {
      sessions[String(row.token)] = {
        userId: String(row.user_id),
        expiresAt,
      };
    }
  }

  const loaded: StoreSchema = {
    users: (usersRes.data ?? []).map(rowToUser),
    userSettings,
    mediaOwners,
    registrationEnabled: typeof regVal?.enabled === 'boolean' ? regVal.enabled : false,
    bots: (botsRes.data ?? []).map(rowToBot),
    chats: (chatsRes.data ?? []).map(rowToChat),
    botUsers: (botUsersRes.data ?? []).map(rowToBotUser),
    messages: (messagesRes.data ?? []).map(rowToMessage),
    logs: (logsRes.data ?? []).map(rowToLog),
    lastRunKeys,
    sessions,
    settings: {
      timezone: defSettings?.timezone || 'America/Sao_Paulo',
      schedulerEnabled: typeof defSettings?.schedulerEnabled === 'boolean' ? defSettings.schedulerEnabled : true,
    },
  };

  lastSyncedSnapshot = structuredClone(loaded);

  // One-time auto-migration if Supabase is empty and legacy data/store.json has records
  const isSupabaseEmpty =
    loaded.users.length === 0 &&
    loaded.bots.length === 0 &&
    loaded.chats.length === 0 &&
    loaded.messages.length === 0;
  if (isSupabaseEmpty) {
    const legacy = loadLegacyFileIfAny();
    if (
      legacy &&
      ((legacy.users && legacy.users.length > 0) ||
        (legacy.bots && legacy.bots.length > 0) ||
        (legacy.chats && legacy.chats.length > 0) ||
        (legacy.messages && legacy.messages.length > 0))
    ) {
      cachedStore = {
        users: Array.isArray(legacy.users) ? legacy.users : [],
        userSettings: legacy.userSettings && typeof legacy.userSettings === 'object' ? legacy.userSettings : {},
        mediaOwners: legacy.mediaOwners && typeof legacy.mediaOwners === 'object' ? legacy.mediaOwners : {},
        registrationEnabled: typeof legacy.registrationEnabled === 'boolean' ? legacy.registrationEnabled : false,
        bots: Array.isArray(legacy.bots) ? legacy.bots : [],
        chats: Array.isArray(legacy.chats) ? legacy.chats : [],
        botUsers: [],
        messages: Array.isArray(legacy.messages) ? legacy.messages : [],
        logs: Array.isArray(legacy.logs) ? legacy.logs : [],
        lastRunKeys: legacy.lastRunKeys && typeof legacy.lastRunKeys === 'object' ? legacy.lastRunKeys : {},
        sessions: {},
        settings: {
          timezone: legacy.settings?.timezone || 'America/Sao_Paulo',
          schedulerEnabled: typeof legacy.settings?.schedulerEnabled === 'boolean' ? legacy.settings.schedulerEnabled : true,
        },
      };
      persistStore();
      await flushStore();
      return cachedStore;
    }
  }

  cachedStore = loaded;
  return cachedStore;
}

export function getStore(): StoreSchema {
  if (!cachedStore) {
    throw new Error('Store não inicializado. Chame initStore() antes de acessar getStore().');
  }
  return cachedStore;
}

export function persistStore(): void {
  const data = cachedStore ?? structuredClone(DEFAULT_STORE);
  if (data.logs.length > 3000) {
    data.logs = data.logs.slice(0, 3000);
  }
  const runEntries = Object.entries(data.lastRunKeys);
  if (runEntries.length > 4000) {
    data.lastRunKeys = Object.fromEntries(runEntries.slice(-2000));
  }
  const snapshot = structuredClone(data);
  persistChain = persistChain
    .then(() => syncSnapshotToSupabase(snapshot))
    .catch((err) => {
      console.error('[Supabase sync error]', err instanceof Error ? err.message : err);
    });
}

export async function flushStore(): Promise<void> {
  await persistChain;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

export function isValidUsername(raw: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(normalizeUsername(raw));
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    active: user.active,
    createdAt: user.createdAt,
  };
}

export function getUserSettings(store: StoreSchema, userId: string): StoredUserSettings {
  const existing = store.userSettings[userId];
  if (existing) return existing;
  return {
    timezone: store.settings.timezone || DEFAULT_USER_SETTINGS.timezone,
    schedulerEnabled:
      typeof store.settings.schedulerEnabled === 'boolean'
        ? store.settings.schedulerEnabled
        : DEFAULT_USER_SETTINGS.schedulerEnabled,
  };
}

export function migrateOrphanDataToUser(userId: string): void {
  const store = getStore();
  let changed = false;
  for (const bot of store.bots) {
    if (!bot.ownerId) {
      bot.ownerId = userId;
      changed = true;
    }
  }
  for (const chat of store.chats) {
    if (!chat.ownerId) {
      chat.ownerId = userId;
      changed = true;
    }
  }
  for (const msg of store.messages) {
    if (!msg.ownerId) {
      msg.ownerId = userId;
      changed = true;
    }
    if (msg.photo?.fileName && !store.mediaOwners[msg.photo.fileName]) {
      store.mediaOwners[msg.photo.fileName] = userId;
      changed = true;
    }
    if (msg.video?.fileName && !store.mediaOwners[msg.video.fileName]) {
      store.mediaOwners[msg.video.fileName] = userId;
      changed = true;
    }
    if (msg.audio?.fileName && !store.mediaOwners[msg.audio.fileName]) {
      store.mediaOwners[msg.audio.fileName] = userId;
      changed = true;
    }
  }
  for (const log of store.logs) {
    if (!log.ownerId) {
      log.ownerId = userId;
      changed = true;
    }
  }
  if (!store.userSettings[userId]) {
    store.userSettings[userId] = {
      timezone: store.settings.timezone || 'America/Sao_Paulo',
      schedulerEnabled: store.settings.schedulerEnabled ?? true,
    };
    changed = true;
  }
  if (changed) persistStore();
}

export function maskToken(token: string): string {
  const clean = token.trim();
  if (clean.length <= 12) return '••••••••';
  const [botId, secret] = clean.split(':');
  if (secret && secret.length > 8) {
    return `${botId}:${secret.slice(0, 4)}••••${secret.slice(-4)}`;
  }
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

export function toPublicBot(bot: StoredBotAccount): BotAccountPublic {
  return {
    id: bot.id,
    ownerId: bot.ownerId,
    label: bot.label,
    telegramId: bot.telegramId,
    username: bot.username,
    firstName: bot.firstName,
    tokenMask: maskToken(bot.token),
    active: bot.active,
    welcomeConfig: bot.welcomeConfig,
    verifiedAt: bot.verifiedAt,
    createdAt: bot.createdAt,
  };
}

export function resolveUploadPath(fileName: string): string | null {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, fileName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export async function uploadMediaToStorage(fileName: string, buffer: Buffer, contentType: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.storage.from('media').upload(fileName, buffer, {
    contentType,
    upsert: true,
  });
  if (error) {
    throw new Error(`Falha ao salvar mídia no Supabase Storage: ${error.message}`);
  }
}

export async function readMediaBuffer(fileName: string): Promise<Buffer | null> {
  const localPath = resolveUploadPath(fileName);
  if (localPath && fs.existsSync(localPath)) {
    return fs.readFileSync(localPath);
  }
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.storage.from('media').download(fileName);
  if (error || !data) {
    return null;
  }
  const arrayBuf = await data.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (localPath) {
    try {
      ensureDirs();
      fs.writeFileSync(localPath, buffer);
    } catch {
      // Ignore local cache write errors on read-only environments
    }
  }
  return buffer;
}

export function deleteMediaFileIfUnused(media: MediaAttachment | null | undefined, excludeMessageId?: string): void {
  if (!media?.fileName) return;
  const store = getStore();
  const stillUsed = store.messages.some(
    (m) =>
      m.id !== excludeMessageId &&
      (m.photo?.fileName === media.fileName ||
        m.video?.fileName === media.fileName ||
        m.audio?.fileName === media.fileName),
  );
  if (stillUsed) return;
  delete store.mediaOwners[media.fileName];
  persistStore();
  const fullPath = resolveUploadPath(media.fileName);
  if (fullPath && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }
  const supabase = getSupabaseClient();
  void supabase.storage.from('media').remove([media.fileName]).catch(() => {});
}

export function getZonedParts(date: Date, timeZone: string): {
  dateKey: string;
  weekday: DayOfWeek;
  time: string;
  hour: number;
  minute: number;
} {
  let safeTz = timeZone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: safeTz }).format(date);
  } catch {
    safeTz = 'America/Sao_Paulo';
  }
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const rawHour = get('hour');
  const hourNum = rawHour === '24' ? 0 : Number(rawHour);
  const minuteNum = Number(get('minute'));
  const weekdayMap: Record<string, DayOfWeek> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekday = weekdayMap[get('weekday')] ?? (date.getDay() as DayOfWeek);
  const hour = String(hourNum).padStart(2, '0');
  const minute = String(minuteNum).padStart(2, '0');
  return {
    dateKey: `${year}-${month}-${day}`,
    weekday,
    time: `${hour}:${minute}`,
    hour: hourNum,
    minute: minuteNum,
  };
}

export function enrichMessagesWithToday(store: StoreSchema, userId: string): ScheduledMessage[] {
  const userSettings = getUserSettings(store, userId);
  const { dateKey, weekday } = getZonedParts(new Date(), userSettings.timezone);
  const userChats = store.chats.filter((c) => c.ownerId === userId);
  const userMessages = store.messages.filter((m) => m.ownerId === userId);
  const todayLogs = store.logs.filter((l) => l.ownerId === userId && l.scheduledDateKey === dateKey);

  return userMessages.map((msg) => {
    const isScheduledToday = msg.active && msg.days.includes(weekday);
    const msgLogs = todayLogs.filter((l) => l.messageId === msg.id);
    const latestByChat = new Map<string, DeliveryLog>();
    for (const log of msgLogs) {
      if (!latestByChat.has(log.chatRecordId)) {
        latestByChat.set(log.chatRecordId, log);
      }
    }
    const targetIds = msg.chatIds.filter((cid) => userChats.some((c) => c.id === cid));
    let sent = 0;
    let failed = 0;
    let sending = 0;
    for (const log of latestByChat.values()) {
      if (log.status === 'sent') sent++;
      else if (log.status === 'failed') failed++;
      else if (log.status === 'sending') sending++;
    }
    const total = targetIds.length;
    let todayStatus: ScheduleTodayStatus = 'not_scheduled';
    if (!isScheduledToday) {
      if (sending > 0) todayStatus = 'sending';
      else if (sent > 0 && failed === 0) todayStatus = 'sent';
      else if (failed > 0) todayStatus = 'failed';
      else todayStatus = 'not_scheduled';
    } else if (sending > 0) {
      todayStatus = 'sending';
    } else if (total > 0 && sent >= total) {
      todayStatus = 'sent';
    } else if (failed > 0) {
      todayStatus = 'failed';
    } else {
      todayStatus = 'pending';
    }

    return {
      ...msg,
      todayStatus,
      todayCounts: {
        sent,
        failed,
        sending,
        total,
      },
    };
  });
}

export function buildTodaySummary(store: StoreSchema, userId: string): TodaySummary {
  const userSettings = getUserSettings(store, userId);
  const { dateKey, weekday, time } = getZonedParts(new Date(), userSettings.timezone);
  const enriched = enrichMessagesWithToday(store, userId);
  const todayLogs = store.logs.filter((l) => l.ownerId === userId && l.scheduledDateKey === dateKey);
  const userBots = store.bots.filter((b) => b.ownerId === userId);

  let sentToday = 0;
  let failedToday = 0;
  let sendingToday = 0;
  for (const log of todayLogs) {
    if (log.status === 'sent') sentToday++;
    else if (log.status === 'failed') failedToday++;
    else if (log.status === 'sending') sendingToday++;
  }

  const scheduledToday = enriched.filter((m) => m.active && m.days.includes(weekday));
  let completedMessagesToday = 0;
  let pendingToday = 0;
  let totalTargetsToday = 0;

  for (const m of scheduledToday) {
    const counts = m.todayCounts ?? { sent: 0, failed: 0, sending: 0, total: 0 };
    totalTargetsToday += counts.total;
    if (counts.total > 0 && counts.sent >= counts.total) {
      completedMessagesToday++;
    } else {
      pendingToday++;
    }
  }

  const finishedCount = sentToday + failedToday;
  const deliveryRate = finishedCount > 0 ? Math.round((sentToday / finishedCount) * 1000) / 10 : 0;

  const hourlyMap = new Map<string, { hour: string; enviadas: number; falhas: number }>();
  for (let h = 0; h < 24; h++) {
    const label = `${String(h).padStart(2, '0')}:00`;
    hourlyMap.set(label, { hour: label, enviadas: 0, falhas: 0 });
  }
  for (const log of todayLogs) {
    const parts = getZonedParts(new Date(log.createdAt), userSettings.timezone);
    const label = `${String(parts.hour).padStart(2, '0')}:00`;
    const bucket = hourlyMap.get(label);
    if (bucket) {
      if (log.status === 'sent') bucket.enviadas++;
      else if (log.status === 'failed') bucket.falhas++;
    }
  }

  const botMap = new Map<string, { botId: string; name: string; enviadas: number; falhas: number }>();
  for (const b of userBots) {
    botMap.set(b.id, { botId: b.id, name: b.label || `@${b.username}`, enviadas: 0, falhas: 0 });
  }
  for (const log of todayLogs) {
    const bucket = botMap.get(log.botId) ?? {
      botId: log.botId,
      name: log.botLabel || `@${log.botUsername}`,
      enviadas: 0,
      falhas: 0,
    };
    if (log.status === 'sent') bucket.enviadas++;
    else if (log.status === 'failed') bucket.falhas++;
    botMap.set(log.botId, bucket);
  }

  return {
    dateKey,
    weekday,
    currentTime: time,
    sentToday,
    failedToday,
    sendingToday,
    pendingToday,
    scheduledMessagesToday: scheduledToday.length,
    completedMessagesToday,
    totalTargetsToday,
    deliveryRate,
    hourlySeries: Array.from(hourlyMap.values()),
    botBreakdown: Array.from(botMap.values()),
  };
}

export function getPublicSettingsForUser(store: StoreSchema, userId: string): AppSettings {
  const userSettings = getUserSettings(store, userId);
  return {
    timezone: userSettings.timezone,
    schedulerEnabled: userSettings.schedulerEnabled,
    registrationEnabled: store.registrationEnabled,
    envPasswordActive: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0),
  };
}

export function buildAppStatePayload(userId: string): AppStatePayload {
  const store = getStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) {
    throw new Error('Usuário não encontrado.');
  }
  return {
    user: toPublicUser(user),
    bots: store.bots.filter((b) => b.ownerId === userId).map(toPublicBot),
    chats: store.chats.filter((c) => c.ownerId === userId),
    botUsers: store.botUsers
      .filter((u) => u.ownerId === userId)
      .sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime()),
    messages: enrichMessagesWithToday(store, userId),
    logs: store.logs.filter((l) => l.ownerId === userId).slice(0, 300),
    settings: getPublicSettingsForUser(store, userId),
    summary: buildTodaySummary(store, userId),
    serverNow: new Date().toISOString(),
  };
}

export function getAdminUsersSummary(store: StoreSchema): AdminUserSummary[] {
  return store.users.map((u) => {
    const userSettings = getUserSettings(store, u.id);
    const { dateKey } = getZonedParts(new Date(), userSettings.timezone);
    const sentToday = store.logs.filter(
      (l) => l.ownerId === u.id && l.scheduledDateKey === dateKey && l.status === 'sent',
    ).length;
    return {
      ...toPublicUser(u),
      botsCount: store.bots.filter((b) => b.ownerId === u.id).length,
      chatsCount: store.chats.filter((c) => c.ownerId === u.id).length,
      messagesCount: store.messages.filter((m) => m.ownerId === u.id).length,
      sentToday,
    };
  });
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}
