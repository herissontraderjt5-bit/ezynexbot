export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Dom, 1 = Seg, ..., 6 = Sáb

export const DAY_LABELS: { value: DayOfWeek; short: string; full: string }[] = [
  { value: 1, short: 'Seg', full: 'Segunda-feira' },
  { value: 2, short: 'Ter', full: 'Terça-feira' },
  { value: 3, short: 'Qua', full: 'Quarta-feira' },
  { value: 4, short: 'Qui', full: 'Quinta-feira' },
  { value: 5, short: 'Sex', full: 'Sexta-feira' },
  { value: 6, short: 'Sáb', full: 'Sábado' },
  { value: 0, short: 'Dom', full: 'Domingo' },
];

export type ChatType = 'group' | 'supergroup' | 'channel' | 'private';
export type ParseMode = 'none' | 'HTML';
export type AudioMode = 'audio' | 'voice';
export type DeliveryStatus = 'sending' | 'sent' | 'failed';
export type ScheduleTodayStatus = 'sent' | 'pending' | 'failed' | 'sending' | 'not_scheduled';
export type UserRole = 'admin' | 'user';

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export interface AdminUserSummary extends PublicUser {
  botsCount: number;
  chatsCount: number;
  messagesCount: number;
  sentToday: number;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  needsAdminSetup: boolean;
  registrationEnabled: boolean;
  envAdminActive: boolean;
  envAdminUsername?: string;
  user?: PublicUser;
}

export interface WelcomeDownloadButton {
  id: string;
  text: string;
  file: MediaAttachment;
}

export interface BotWelcomeConfig {
  pvEnabled: boolean;
  pvText: string;
  pvPhoto?: MediaAttachment | null;
  pvButtons?: InlineButton[];
  pvDownloadButtons?: WelcomeDownloadButton[];
  groupEnabled: boolean;
  groupText: string;
  groupPhoto?: MediaAttachment | null;
  groupButtons?: InlineButton[];
  groupDownloadButtons?: WelcomeDownloadButton[];
  webhookActive?: boolean;
}

export interface BotAccountPublic {
  id: string;
  ownerId: string;
  label: string;
  telegramId: number;
  username: string;
  firstName: string;
  tokenMask: string;
  active: boolean;
  welcomeConfig?: BotWelcomeConfig;
  verifiedAt: string;
  createdAt: string;
}

export interface TargetChat {
  id: string;
  ownerId: string;
  title: string;
  chatId: string;
  type: ChatType;
  botId: string;
  username?: string;
  active: boolean;
  verifiedAt?: string;
  createdAt: string;
}

export interface DiscoveredChat {
  chatId: string;
  title: string;
  type: ChatType;
  username?: string;
  botStatus?: string;
  isAdmin: boolean;
  alreadySaved: boolean;
  source: 'my_chat_member' | 'channel_post' | 'message';
  detectedAt: string;
}

export interface InlineButton {
  id: string;
  text: string;
  url: string;
  row: number;
}

export interface MediaAttachment {
  id: string;
  kind: 'photo' | 'video' | 'audio' | 'document';
  fileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  audioMode?: AudioMode;
  uploadedAt: string;
}

export interface ScheduledMessage {
  id: string;
  ownerId: string;
  title: string;
  text: string;
  parseMode: ParseMode;
  days: DayOfWeek[];
  time: string; // HH:MM
  botId: string | 'chat_default';
  chatIds: string[];
  photo: MediaAttachment | null;
  video?: MediaAttachment | null;
  audio: MediaAttachment | null;
  buttons: InlineButton[];
  disableWebPreview: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastSentAt?: string;
  todayStatus?: ScheduleTodayStatus;
  todayCounts?: {
    sent: number;
    failed: number;
    sending: number;
    total: number;
  };
}

export interface DeliveryLog {
  id: string;
  ownerId: string;
  messageId: string;
  messageTitle: string;
  botId: string;
  botLabel: string;
  botUsername: string;
  chatRecordId: string;
  chatId: string;
  chatTitle: string;
  chatType: ChatType;
  trigger: 'schedule' | 'manual' | 'retry';
  mediaSummary: string;
  scheduledDateKey: string;
  scheduledTime: string;
  status: DeliveryStatus;
  telegramMessageId?: number;
  errorMessage?: string;
  durationMs?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  timezone: string;
  schedulerEnabled: boolean;
  registrationEnabled: boolean;
  envPasswordActive: boolean;
}

export interface TodaySummary {
  dateKey: string;
  weekday: DayOfWeek;
  currentTime: string;
  sentToday: number;
  failedToday: number;
  sendingToday: number;
  pendingToday: number;
  scheduledMessagesToday: number;
  completedMessagesToday: number;
  totalTargetsToday: number;
  deliveryRate: number;
  hourlySeries: { hour: string; enviadas: number; falhas: number }[];
  botBreakdown: { botId: string; name: string; enviadas: number; falhas: number }[];
}

export interface BotUser {
  id: string;
  ownerId: string;
  botId: string;
  telegramUserId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
  isPremium: boolean;
  photoFileId?: string;
  photoUrl?: string;
  lastMessageText?: string;
  interactionCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface AppStatePayload {
  user: PublicUser;
  bots: BotAccountPublic[];
  chats: TargetChat[];
  botUsers: BotUser[];
  messages: ScheduledMessage[];
  logs: DeliveryLog[];
  settings: AppSettings;
  summary: TodaySummary;
  serverNow: string;
}

export type LiveEvent =
  | { type: 'state:sync'; payload: AppStatePayload }
  | { type: 'log:upsert'; payload: DeliveryLog; summary: TodaySummary; messages: ScheduledMessage[] }
  | { type: 'dispatch:progress'; payload: { messageId: string; sent: number; failed: number; total: number } }
  | { type: 'tick'; payload: { summary: TodaySummary; serverNow: string } };
