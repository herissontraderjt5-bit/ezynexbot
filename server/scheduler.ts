import crypto from 'node:crypto';
import type { DeliveryLog, LiveEvent, ScheduledMessage } from '../src/types.ts';
import {
  buildTodaySummary,
  enrichMessagesWithToday,
  getStore,
  getUserSettings,
  getZonedParts,
  persistStore,
} from './store.ts';
import { sendScheduledPayloadToChat } from './telegram.ts';

type UserBroadcaster = (userId: string, event: LiveEvent) => void;

let broadcastToUserFn: UserBroadcaster = () => {};
let schedulerTimer: NodeJS.Timeout | null = null;
let isChecking = false;

export function setBroadcaster(fn: UserBroadcaster): void {
  broadcastToUserFn = fn;
}

function summarizeMedia(message: ScheduledMessage): string {
  const parts: string[] = [];
  if (message.photo) parts.push('Foto');
  if (message.video) parts.push('Vídeo');
  if (message.audio) parts.push(message.audio.audioMode === 'voice' ? 'Voz' : 'Áudio');
  if (message.text.trim()) parts.push('Texto');
  if (message.buttons.length > 0) parts.push(`${message.buttons.length} ${message.buttons.length === 1 ? 'botão' : 'botões'}`);
  return parts.length > 0 ? parts.join(' + ') : 'Texto';
}

function emitLogUpdate(ownerId: string, log: DeliveryLog): void {
  const store = getStore();
  broadcastToUserFn(ownerId, {
    type: 'log:upsert',
    payload: log,
    summary: buildTodaySummary(store, ownerId),
    messages: enrichMessagesWithToday(store, ownerId),
  });
}

export async function dispatchMessageNow(
  messageId: string,
  trigger: 'schedule' | 'manual' | 'retry',
  onlyChatRecordIds?: string[],
  expectedOwnerId?: string,
): Promise<{ sent: number; failed: number; total: number }> {
  const store = getStore();
  const message = store.messages.find(
    (m) => m.id === messageId && (!expectedOwnerId || m.ownerId === expectedOwnerId),
  );
  if (!message) {
    throw new Error('Mensagem programada não encontrada.');
  }
  const ownerId = message.ownerId;
  const userSettings = getUserSettings(store, ownerId);
  const { dateKey } = getZonedParts(new Date(), userSettings.timezone);
  const targetIds = (onlyChatRecordIds && onlyChatRecordIds.length > 0 ? onlyChatRecordIds : message.chatIds)
    .filter((id, idx, arr) => arr.indexOf(id) === idx);

  const chats = targetIds
    .map((id) => store.chats.find((c) => c.id === id && c.ownerId === ownerId))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  if (chats.length === 0) {
    throw new Error('Nenhum grupo ou canal válido selecionado para esta mensagem.');
  }

  let sent = 0;
  let failed = 0;
  const total = chats.length;
  const mediaSummary = summarizeMedia(message);

  for (const chat of chats) {
    const botId = message.botId === 'chat_default' ? chat.botId : message.botId;
    const bot = store.bots.find((b) => b.id === botId && b.ownerId === ownerId);
    const nowIso = new Date().toISOString();

    const log: DeliveryLog = {
      id: crypto.randomUUID(),
      ownerId,
      messageId: message.id,
      messageTitle: message.title || 'Mensagem sem título',
      botId: bot?.id || botId || 'unknown',
      botLabel: bot?.label || 'Bot não encontrado',
      botUsername: bot?.username || '',
      chatRecordId: chat.id,
      chatId: chat.chatId,
      chatTitle: chat.title,
      chatType: chat.type,
      trigger,
      mediaSummary,
      scheduledDateKey: dateKey,
      scheduledTime: message.time,
      status: 'sending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.logs.unshift(log);
    persistStore();
    emitLogUpdate(ownerId, log);

    const startedAt = Date.now();
    try {
      if (!bot) {
        throw new Error('Conta de bot vinculada não existe mais.');
      }
      if (!bot.active) {
        throw new Error(`O bot "${bot.label}" está pausado.`);
      }
      if (!chat.active && trigger === 'schedule') {
        throw new Error(`O chat "${chat.title}" está pausado.`);
      }

      const result = await sendScheduledPayloadToChat(bot.token, chat.chatId, message);
      log.status = 'sent';
      log.telegramMessageId = result.messageId;
      log.durationMs = Date.now() - startedAt;
      log.updatedAt = new Date().toISOString();
      sent++;
    } catch (err) {
      log.status = 'failed';
      log.errorMessage = err instanceof Error ? err.message : 'Falha desconhecida ao enviar.';
      log.durationMs = Date.now() - startedAt;
      log.updatedAt = new Date().toISOString();
      failed++;
    }

    message.lastSentAt = new Date().toISOString();
    persistStore();
    emitLogUpdate(ownerId, log);
    broadcastToUserFn(ownerId, {
      type: 'dispatch:progress',
      payload: { messageId: message.id, sent, failed, total },
    });

    if (chats.length > 1) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  return { sent, failed, total };
}

export async function runSchedulerTick(): Promise<void> {
  if (isChecking) return;
  isChecking = true;
  try {
    const store = getStore();
    const now = new Date();
    const serverNow = now.toISOString();

    for (const user of store.users) {
      broadcastToUserFn(user.id, {
        type: 'tick',
        payload: {
          summary: buildTodaySummary(store, user.id),
          serverNow,
        },
      });

      if (!user.active) continue;
      const userSettings = getUserSettings(store, user.id);
      if (!userSettings.schedulerEnabled) continue;

      const { dateKey, weekday, time } = getZonedParts(now, userSettings.timezone);
      const dueMessages = store.messages.filter((msg) => {
        if (msg.ownerId !== user.id) return false;
        if (!msg.active) return false;
        if (!msg.days.includes(weekday)) return false;
        if (msg.time !== time) return false;
        const runKey = `${dateKey}:${msg.id}:${msg.time}`;
        return !store.lastRunKeys[runKey];
      });

      const dispatches: Promise<unknown>[] = [];
      for (const msg of dueMessages) {
        const runKey = `${dateKey}:${msg.id}:${msg.time}`;
        store.lastRunKeys[runKey] = new Date().toISOString();
        persistStore();
        dispatches.push(
          dispatchMessageNow(msg.id, 'schedule', undefined, user.id).catch(() => {
            // Failures are already recorded in delivery logs
          }),
        );
      }
      if (dispatches.length > 0) {
        await Promise.allSettled(dispatches);
      }
    }
  } finally {
    isChecking = false;
  }
}

export function startScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runSchedulerTick();
  }, 15_000);
}
