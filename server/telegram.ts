import type {
  ChatType,
  DiscoveredChat,
  InlineButton,
  MediaAttachment,
  ScheduledMessage,
  WelcomeDownloadButton,
} from '../src/types.ts';
import { readMediaBuffer } from './store.ts';

const TELEGRAM_API_BASE = 'https://api.telegram.org';

interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

export interface VerifiedBotInfo {
  telegramId: number;
  username: string;
  firstName: string;
}

export interface VerifiedChatInfo {
  chatId: string;
  title: string;
  type: ChatType;
  username?: string;
}

export function isValidTelegramTokenFormat(token: string): boolean {
  return /^\d{5,15}:[A-Za-z0-9_-]{25,80}$/.test(token.trim());
}

function buildReplyMarkup(buttons: InlineButton[]): string | undefined {
  const valid = buttons.filter((b) => b.text.trim() && isSafeHttpUrl(b.url));
  if (valid.length === 0) return undefined;

  const rowsMap = new Map<number, { text: string; url: string }[]>();
  for (const btn of valid) {
    const rowIdx = Number.isFinite(btn.row) ? btn.row : 0;
    const list = rowsMap.get(rowIdx) ?? [];
    list.push({ text: btn.text.trim().slice(0, 64), url: btn.url.trim() });
    rowsMap.set(rowIdx, list);
  }
  const inline_keyboard = Array.from(rowsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, row]) => row);

  return JSON.stringify({ inline_keyboard });
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function callTelegramJson<T>(token: string, method: string, body?: Record<string, unknown>): Promise<T> {
  const url = `${TELEGRAM_API_BASE}/bot${token.trim()}/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!data.ok || data.result === undefined) {
      throw new Error(data.description || `Erro da API do Telegram (HTTP ${res.status})`);
    }
    return data.result;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao contatar o Telegram.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function callTelegramMultipart<T>(token: string, method: string, formData: FormData): Promise<T> {
  const url = `${TELEGRAM_API_BASE}/bot${token.trim()}/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!data.ok || data.result === undefined) {
      throw new Error(data.description || `Erro ao enviar mídia ao Telegram (HTTP ${res.status})`);
    }
    return data.result;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao enviar mídia ao Telegram.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyBotToken(token: string): Promise<VerifiedBotInfo> {
  const result = await callTelegramJson<{ id: number; username?: string; first_name?: string; is_bot?: boolean }>(
    token,
    'getMe',
  );
  if (!result.is_bot) {
    throw new Error('Este token não pertence a um bot do Telegram.');
  }
  return {
    telegramId: result.id,
    username: result.username || `bot_${result.id}`,
    firstName: result.first_name || 'Bot Telegram',
  };
}

export async function verifyChat(token: string, chatId: string): Promise<VerifiedChatInfo> {
  const result = await callTelegramJson<{
    id: number;
    title?: string;
    first_name?: string;
    last_name?: string;
    username?: string;
    type?: string;
  }>(token, 'getChat', { chat_id: chatId.trim() });

  const typeMap: Record<string, ChatType> = {
    channel: 'channel',
    supergroup: 'supergroup',
    group: 'group',
    private: 'private',
  };
  const title =
    result.title ||
    [result.first_name, result.last_name].filter(Boolean).join(' ') ||
    (result.username ? `@${result.username}` : String(result.id));

  return {
    chatId: String(result.id),
    title,
    type: typeMap[result.type || 'group'] || 'group',
    username: result.username,
  };
}

interface TelegramRawChat {
  id: number;
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
  type?: string;
}

interface TelegramRawUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
}

interface TelegramRawUpdate {
  update_id: number;
  my_chat_member?: {
    chat: TelegramRawChat;
    date: number;
    new_chat_member?: {
      status?: string;
      user?: { id: number };
    };
  };
  message?: {
    chat: TelegramRawChat;
    from?: TelegramRawUser;
    text?: string;
    caption?: string;
    date: number;
  };
  edited_message?: {
    chat: TelegramRawChat;
    from?: TelegramRawUser;
    text?: string;
    caption?: string;
    date: number;
  };
  callback_query?: {
    from?: TelegramRawUser;
    message?: {
      chat: TelegramRawChat;
    };
    data?: string;
  };
  channel_post?: {
    chat: TelegramRawChat;
    date: number;
  };
  edited_channel_post?: {
    chat: TelegramRawChat;
    date: number;
  };
  chat_member?: {
    chat: TelegramRawChat;
    date: number;
  };
}

function normalizeRawChat(chat: TelegramRawChat): { chatId: string; title: string; type: ChatType; username?: string } {
  const typeMap: Record<string, ChatType> = {
    channel: 'channel',
    supergroup: 'supergroup',
    group: 'group',
    private: 'private',
  };
  const title =
    chat.title ||
    [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
    (chat.username ? `@${chat.username}` : String(chat.id));
  return {
    chatId: String(chat.id),
    title,
    type: typeMap[chat.type || 'group'] || 'group',
    username: chat.username,
  };
}

export async function discoverBotChats(
  token: string,
  botTelegramId: number,
  existingChatIds: Set<string>,
): Promise<{ chats: DiscoveredChat[]; totalUpdates: number }> {
  let updates: TelegramRawUpdate[];
  try {
    updates = await callTelegramJson<TelegramRawUpdate[]>(token, 'getUpdates', {
      limit: 100,
      timeout: 0,
      allowed_updates: ['my_chat_member', 'message', 'edited_message', 'channel_post', 'edited_channel_post', 'chat_member'],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.toLowerCase().includes('webhook')) {
      throw new Error(
        'Este bot está usando um webhook externo ativo no Telegram. Desative o webhook do bot antes de usar a leitura automática.',
      );
    }
    throw err;
  }

  const foundMap = new Map<string, DiscoveredChat>();
  const recordChat = (
    rawChat: TelegramRawChat | undefined,
    unixDate: number | undefined,
    source: DiscoveredChat['source'],
    botStatus?: string,
  ) => {
    if (!rawChat || typeof rawChat.id !== 'number') return;
    const normalized = normalizeRawChat(rawChat);
    const detectedAt = unixDate ? new Date(unixDate * 1000).toISOString() : new Date().toISOString();
    const existing = foundMap.get(normalized.chatId);

    const isAdmin = botStatus === 'administrator' || botStatus === 'creator';
    if (!existing) {
      foundMap.set(normalized.chatId, {
        ...normalized,
        botStatus,
        isAdmin,
        alreadySaved: existingChatIds.has(normalized.chatId),
        source,
        detectedAt,
      });
      return;
    }

    // Update with newer timestamp or explicit my_chat_member status
    const existingTime = new Date(existing.detectedAt).getTime();
    const incomingTime = new Date(detectedAt).getTime();
    if (incomingTime >= existingTime || (source === 'my_chat_member' && botStatus)) {
      existing.title = normalized.title || existing.title;
      existing.type = normalized.type;
      existing.username = normalized.username || existing.username;
      if (botStatus) {
        existing.botStatus = botStatus;
        existing.isAdmin = isAdmin;
      }
      if (source === 'my_chat_member') {
        existing.source = 'my_chat_member';
      }
      if (incomingTime > existingTime) {
        existing.detectedAt = detectedAt;
      }
    }
  };

  for (const upd of updates) {
    if (upd.my_chat_member?.chat) {
      const member = upd.my_chat_member.new_chat_member;
      const status =
        !member?.user || member.user.id === botTelegramId ? member?.status : undefined;
      recordChat(upd.my_chat_member.chat, upd.my_chat_member.date, 'my_chat_member', status);
    }
    if (upd.channel_post?.chat) {
      recordChat(upd.channel_post.chat, upd.channel_post.date, 'channel_post');
    }
    if (upd.edited_channel_post?.chat) {
      recordChat(upd.edited_channel_post.chat, upd.edited_channel_post.date, 'channel_post');
    }
    if (upd.message?.chat) {
      recordChat(upd.message.chat, upd.message.date, 'message');
    }
    if (upd.edited_message?.chat) {
      recordChat(upd.edited_message.chat, upd.edited_message.date, 'message');
    }
    if (upd.chat_member?.chat) {
      recordChat(upd.chat_member.chat, upd.chat_member.date, 'message');
    }
  }

  // Filter out chats where the bot was explicitly removed/kicked
  const candidates = Array.from(foundMap.values()).filter(
    (c) => c.botStatus !== 'left' && c.botStatus !== 'kicked',
  );

  // Confirm live admin status for up to 15 groups/channels where status isn't yet confirmed
  const toVerify = candidates
    .filter((c) => c.type !== 'private' && !c.botStatus)
    .slice(0, 15);

  await Promise.all(
    toVerify.map(async (chat) => {
      try {
        const res = await callTelegramJson<{ status?: string }>(token, 'getChatMember', {
          chat_id: chat.chatId,
          user_id: botTelegramId,
        });
        if (res.status) {
          chat.botStatus = res.status;
          chat.isAdmin = res.status === 'administrator' || res.status === 'creator';
        }
      } catch {
        // Leave status undefined if Telegram doesn't allow querying this member
      }
    }),
  );

  // Exclude chats confirmed as left/kicked after live verification & sort newest first (admins prioritized)
  const finalChats = candidates
    .filter((c) => c.botStatus !== 'left' && c.botStatus !== 'kicked')
    .sort((a, b) => {
      if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
      return new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime();
    });

  return { chats: finalChats, totalUpdates: updates.length };
}

export async function sendScheduledPayloadToChat(
  token: string,
  chatId: string,
  message: ScheduledMessage,
): Promise<{ messageId: number }> {
  const replyMarkupStr = buildReplyMarkup(message.buttons);
  const parseMode = message.parseMode === 'HTML' ? 'HTML' : undefined;
  const text = message.text.trim();

  const mediaQueue: Array<'photo' | 'video' | 'audio'> = [];
  if (message.photo) mediaQueue.push('photo');
  if (message.video) mediaQueue.push('video');
  if (message.audio) mediaQueue.push('audio');

  if (mediaQueue.length > 0) {
    let lastResult: { messageId: number } = { messageId: 0 };
    for (let i = 0; i < mediaQueue.length; i++) {
      const kind = mediaQueue[i];
      const itemCaption = i === 0 ? text : '';
      const itemMarkup = i === mediaQueue.length - 1 ? replyMarkupStr : undefined;
      if (kind === 'photo') {
        lastResult = await sendPhotoAttachment(token, chatId, message, itemCaption, parseMode, itemMarkup);
      } else if (kind === 'video') {
        lastResult = await sendVideoAttachment(token, chatId, message, itemCaption, parseMode, itemMarkup);
      } else {
        lastResult = await sendAudioAttachment(token, chatId, message, itemCaption, parseMode, itemMarkup);
      }
    }
    return lastResult;
  }

  // Text only
  const payload: Record<string, unknown> = {
    chat_id: chatId.trim(),
    text: text || 'Mensagem programada via EZYNEX-BOT',
    disable_web_page_preview: Boolean(message.disableWebPreview),
  };
  if (parseMode) payload.parse_mode = parseMode;
  if (replyMarkupStr) payload.reply_markup = JSON.parse(replyMarkupStr);

  const result = await callTelegramJson<{ message_id: number }>(token, 'sendMessage', payload);
  return { messageId: result.message_id };
}

async function sendPhotoAttachment(
  token: string,
  chatId: string,
  message: ScheduledMessage,
  caption: string,
  parseMode: string | undefined,
  replyMarkupStr: string | undefined,
): Promise<{ messageId: number }> {
  const photo = message.photo!;
  const buffer = await readMediaBuffer(photo.fileName);
  if (!buffer) {
    throw new Error('Arquivo de foto não encontrado no armazenamento.');
  }
  const blob = new Blob([new Uint8Array(buffer)], { type: photo.mimeType || 'image/jpeg' });
  const form = new FormData();
  form.append('chat_id', chatId.trim());
  form.append('photo', blob, photo.originalName || photo.fileName);
  if (caption) {
    form.append('caption', caption.slice(0, 1024));
  }
  if (parseMode && caption) {
    form.append('parse_mode', parseMode);
  }
  if (replyMarkupStr) {
    form.append('reply_markup', replyMarkupStr);
  }
  const result = await callTelegramMultipart<{ message_id: number }>(token, 'sendPhoto', form);
  return { messageId: result.message_id };
}

async function sendVideoAttachment(
  token: string,
  chatId: string,
  message: ScheduledMessage,
  caption: string,
  parseMode: string | undefined,
  replyMarkupStr: string | undefined,
): Promise<{ messageId: number }> {
  const video = message.video!;
  const buffer = await readMediaBuffer(video.fileName);
  if (!buffer) {
    throw new Error('Arquivo de vídeo não encontrado no armazenamento.');
  }
  const blob = new Blob([new Uint8Array(buffer)], { type: video.mimeType || 'video/mp4' });
  const form = new FormData();
  form.append('chat_id', chatId.trim());
  form.append('video', blob, video.originalName || video.fileName);
  form.append('supports_streaming', 'true');
  if (caption) {
    form.append('caption', caption.slice(0, 1024));
  }
  if (parseMode && caption) {
    form.append('parse_mode', parseMode);
  }
  if (replyMarkupStr) {
    form.append('reply_markup', replyMarkupStr);
  }
  const result = await callTelegramMultipart<{ message_id: number }>(token, 'sendVideo', form);
  return { messageId: result.message_id };
}

async function sendAudioAttachment(
  token: string,
  chatId: string,
  message: ScheduledMessage,
  caption: string,
  parseMode: string | undefined,
  replyMarkupStr: string | undefined,
): Promise<{ messageId: number }> {
  const audio = message.audio!;
  const buffer = await readMediaBuffer(audio.fileName);
  if (!buffer) {
    throw new Error('Arquivo de áudio não encontrado no armazenamento.');
  }
  const blob = new Blob([new Uint8Array(buffer)], { type: audio.mimeType || 'audio/mpeg' });
  const isVoice = audio.audioMode === 'voice';
  const method = isVoice ? 'sendVoice' : 'sendAudio';
  const field = isVoice ? 'voice' : 'audio';

  const form = new FormData();
  form.append('chat_id', chatId.trim());
  form.append(field, blob, audio.originalName || audio.fileName);
  if (caption) {
    form.append('caption', caption.slice(0, 1024));
  }
  if (parseMode && caption) {
    form.append('parse_mode', parseMode);
  }
  if (replyMarkupStr) {
    form.append('reply_markup', replyMarkupStr);
  }
  const result = await callTelegramMultipart<{ message_id: number }>(token, method, form);
  return { messageId: result.message_id };
}

export interface DiscoveredPrivateUser {
  telegramUserId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
  isPremium: boolean;
  photoFileId?: string;
  lastMessageText?: string;
  interactionCount: number;
  lastSeenAt: string;
}

export async function getUserProfilePhotoFileId(token: string, telegramUserId: string): Promise<string | undefined> {
  try {
    const res = await callTelegramJson<{
      total_count: number;
      photos?: Array<Array<{ file_id: string; width: number; height: number }>>;
    }>(token, 'getUserProfilePhotos', {
      user_id: Number(telegramUserId),
      limit: 1,
    });
    const sizes = res.photos?.[0];
    if (!sizes || sizes.length === 0) return undefined;
    return sizes[sizes.length - 1].file_id;
  } catch {
    return undefined;
  }
}

export async function fetchTelegramFileBuffer(
  token: string,
  fileId: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const fileInfo = await callTelegramJson<{ file_path?: string }>(token, 'getFile', { file_id: fileId });
    if (!fileInfo.file_path) return null;
    const url = `${TELEGRAM_API_BASE}/file/bot${token.trim()}/${fileInfo.file_path}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    return { buffer: Buffer.from(arrayBuf), contentType };
  } catch {
    return null;
  }
}

export async function discoverBotPrivateUsers(token: string): Promise<DiscoveredPrivateUser[]> {
  let updates: TelegramRawUpdate[];
  try {
    updates = await callTelegramJson<TelegramRawUpdate[]>(token, 'getUpdates', {
      limit: 100,
      timeout: 0,
      allowed_updates: ['message', 'edited_message', 'callback_query'],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.toLowerCase().includes('webhook')) {
      throw new Error(
        'Este bot está usando um webhook externo ativo no Telegram. Desative o webhook antes de sincronizar usuários.',
      );
    }
    throw err;
  }

  const usersMap = new Map<string, DiscoveredPrivateUser>();

  const record = (from: TelegramRawUser | undefined, text: string | undefined, unixDate: number | undefined) => {
    if (!from || from.is_bot || typeof from.id !== 'number') return;
    const uid = String(from.id);
    const seenAt = unixDate ? new Date(unixDate * 1000).toISOString() : new Date().toISOString();
    const existing = usersMap.get(uid);
    if (existing) {
      existing.interactionCount += 1;
      if (seenAt >= existing.lastSeenAt) {
        existing.lastSeenAt = seenAt;
        if (text) existing.lastMessageText = text.slice(0, 200);
        existing.firstName = from.first_name || existing.firstName;
        existing.lastName = from.last_name ?? existing.lastName;
        existing.username = from.username ?? existing.username;
        existing.languageCode = from.language_code ?? existing.languageCode;
        existing.isPremium = Boolean(from.is_premium);
      }
      return;
    }
    usersMap.set(uid, {
      telegramUserId: uid,
      firstName: from.first_name || from.username || `Usuário ${uid}`,
      lastName: from.last_name,
      username: from.username,
      languageCode: from.language_code,
      isPremium: Boolean(from.is_premium),
      lastMessageText: text ? text.slice(0, 200) : undefined,
      interactionCount: 1,
      lastSeenAt: seenAt,
    });
  };

  for (const upd of updates) {
    if (upd.message?.chat?.type === 'private') {
      record(upd.message.from, upd.message.text || upd.message.caption, upd.message.date);
    }
    if (upd.edited_message?.chat?.type === 'private') {
      record(upd.edited_message.from, upd.edited_message.text || upd.edited_message.caption, upd.edited_message.date);
    }
    if (upd.callback_query?.message?.chat?.type === 'private') {
      record(upd.callback_query.from, upd.callback_query.data, undefined);
    }
  }

  const list = Array.from(usersMap.values());
  await Promise.all(
    list.map(async (u) => {
      u.photoFileId = await getUserProfilePhotoFileId(token, u.telegramUserId);
    }),
  );

  return list.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
}

export async function setTelegramWebhook(token: string, webhookUrl: string): Promise<void> {
  await callTelegramJson<boolean>(token, 'setWebhook', {
    url: webhookUrl,
    allowed_updates: ['message', 'edited_message', 'callback_query', 'chat_member', 'my_chat_member'],
  });
}

export async function deleteTelegramWebhook(token: string): Promise<void> {
  await callTelegramJson<boolean>(token, 'deleteWebhook', {
    drop_pending_updates: false,
  });
}

export async function answerCallbackQuery(token: string, callbackQueryId: string, text?: string): Promise<void> {
  await callTelegramJson<boolean>(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export async function sendFileAttachmentToChat(
  token: string,
  chatId: string,
  file: MediaAttachment,
  caption?: string,
): Promise<{ messageId: number }> {
  const buffer = await readMediaBuffer(file.fileName);
  if (!buffer) {
    throw new Error('Arquivo não encontrado no armazenamento.');
  }
  const blob = new Blob([new Uint8Array(buffer)], { type: file.mimeType || 'application/octet-stream' });
  const form = new FormData();
  form.append('chat_id', chatId.trim());
  form.append('document', blob, file.originalName || file.fileName);
  if (caption) {
    form.append('caption', caption.slice(0, 1024));
  }
  const result = await callTelegramMultipart<{ message_id: number }>(token, 'sendDocument', form);
  return { messageId: result.message_id };
}

export async function sendWelcomePayloadToChat(
  token: string,
  chatId: string,
  opts: {
    text: string;
    photo?: MediaAttachment | null;
    urlButtons?: InlineButton[];
    downloadButtons?: WelcomeDownloadButton[];
    scope: 'pv' | 'group';
  },
): Promise<{ messageId: number }> {
  const rows: Array<Array<{ text: string; url?: string; callback_data?: string }>> = [];

  const validUrls = (opts.urlButtons ?? []).filter((b) => b.text.trim() && isSafeHttpUrl(b.url));
  if (validUrls.length > 0) {
    const rowsMap = new Map<number, Array<{ text: string; url: string }>>();
    for (const btn of validUrls) {
      const rowIdx = Number.isFinite(btn.row) ? btn.row : 0;
      const list = rowsMap.get(rowIdx) ?? [];
      list.push({ text: btn.text.trim().slice(0, 64), url: btn.url.trim() });
      rowsMap.set(rowIdx, list);
    }
    for (const [, row] of Array.from(rowsMap.entries()).sort((a, b) => a[0] - b[0])) {
      rows.push(row);
    }
  }

  for (const dl of opts.downloadButtons ?? []) {
    if (!dl.text.trim() || !dl.file?.fileName) continue;
    rows.push([{ text: dl.text.trim().slice(0, 64), callback_data: `dl:${opts.scope}:${dl.id}` }]);
  }

  const replyMarkupStr = rows.length > 0 ? JSON.stringify({ inline_keyboard: rows }) : undefined;
  const text = opts.text.trim();

  if (opts.photo) {
    const buffer = await readMediaBuffer(opts.photo.fileName);
    if (!buffer) {
      throw new Error('Arquivo de foto não encontrado no armazenamento.');
    }
    const blob = new Blob([new Uint8Array(buffer)], { type: opts.photo.mimeType || 'image/jpeg' });
    const form = new FormData();
    form.append('chat_id', chatId.trim());
    form.append('photo', blob, opts.photo.originalName || opts.photo.fileName);
    if (text) {
      form.append('caption', text.slice(0, 1024));
      form.append('parse_mode', 'HTML');
    }
    if (replyMarkupStr) {
      form.append('reply_markup', replyMarkupStr);
    }
    const result = await callTelegramMultipart<{ message_id: number }>(token, 'sendPhoto', form);
    return { messageId: result.message_id };
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId.trim(),
    text: text || 'Bem-vindo(a)!',
    parse_mode: 'HTML',
  };
  if (replyMarkupStr) {
    payload.reply_markup = JSON.parse(replyMarkupStr);
  }
  const result = await callTelegramJson<{ message_id: number }>(token, 'sendMessage', payload);
  return { messageId: result.message_id };
}
