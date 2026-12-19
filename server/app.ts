import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type {
  AudioMode,
  BotUser,
  BotWelcomeConfig,
  ChatType,
  DayOfWeek,
  DeliveryLog,
  InlineButton,
  MediaAttachment,
  ParseMode,
  ScheduledMessage,
  TargetChat,
  UserRole,
  WelcomeDownloadButton,
} from '../src/types.ts';
import { dispatchMessageNow, runSchedulerTick } from './scheduler.ts';
import { getSupabaseClient } from './supabase.ts';
import {
  buildAppStatePayload,
  buildTodaySummary,
  deleteMediaFileIfUnused,
  getAdminUsersSummary,
  getPublicSettingsForUser,
  getStore,
  getUserSettings,
  getZonedParts,
  hashPassword,
  isValidUsername,
  migrateOrphanDataToUser,
  normalizeUsername,
  persistStore,
  readMediaBuffer,
  resolveUploadPath,
  type StoredUser,
  toPublicBot,
  toPublicUser,
  UPLOADS_DIR,
  uploadMediaToStorage,
  verifyPassword,
} from './store.ts';
import {
  answerCallbackQuery,
  deleteTelegramWebhook,
  discoverBotChats,
  discoverBotPrivateUsers,
  fetchTelegramFileBuffer,
  getUserProfilePhotoFileId,
  isSafeHttpUrl,
  isValidTelegramTokenFormat,
  sendFileAttachmentToChat,
  sendScheduledPayloadToChat,
  sendWelcomePayloadToChat,
  setTelegramWebhook,
  verifyBotToken,
  verifyChat,
} from './telegram.ts';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

interface AuthedRequest extends Request {
  user?: StoredUser;
}

function getEnvAdminConfig(): { username: string; passcode: string } | null {
  const passcode = process.env.ADMIN_PASSCODE?.trim();
  if (!passcode) return null;
  const rawUsername = process.env.ADMIN_USERNAME?.trim() || 'professor';
  const username = normalizeUsername(rawUsername);
  return { username, passcode };
}

function timingSafeStringMatch(input: string, expected: string): boolean {
  const h1 = crypto.createHash('sha256').update(input).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function hasAnyAdminAccount(): boolean {
  const store = getStore();
  return store.users.some((u) => u.role === 'admin');
}

function needsAdminSetup(): boolean {
  if (getEnvAdminConfig()) return false;
  return !hasAnyAdminAccount();
}

function createSessionToken(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const store = getStore();
  store.sessions[token] = {
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  };
  persistStore();
  return token;
}

function revokeUserSessions(userId: string, exceptToken?: string): void {
  const store = getStore();
  let changed = false;
  for (const [tok, rec] of Object.entries(store.sessions)) {
    if (rec.userId === userId && tok !== exceptToken) {
      delete store.sessions[tok];
      changed = true;
    }
  }
  if (changed) persistStore();
}

export function resolveSessionUser(token: string | undefined): StoredUser | null {
  if (!token) return null;
  const store = getStore();
  const record = store.sessions[token];
  if (!record) return null;
  if (Date.now() > Date.parse(record.expiresAt)) {
    delete store.sessions[token];
    persistStore();
    return null;
  }
  const user = store.users.find((u) => u.id === record.userId);
  if (!user || !user.active) {
    delete store.sessions[token];
    persistStore();
    return null;
  }
  return user;
}

function extractBearerToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return undefined;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = resolveSessionUser(token);
  if (!user) {
    res.status(401).json({ error: 'Sessão expirada ou não autenticada.' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Acesso restrito ao administrador.' });
    return;
  }
  next();
}

// Strict MIME -> safe extension allowlist for local photo, video & audio uploads
const ALLOWED_PHOTO_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/mpeg': '.mpeg',
};

const ALLOWED_AUDIO_MIMES: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/ogg': '.ogg',
  'audio/opus': '.ogg',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/webm': '.webm',
};

const ALLOWED_DOCUMENT_MIMES: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',
  'application/x-7z-compressed': '.7z',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/json': '.json',
  'application/vnd.android.package-archive': '.apk',
  'application/octet-stream': '.bin',
};

function resolveUploadExtension(file: Express.Multer.File): string | null {
  const byMime =
    ALLOWED_PHOTO_MIMES[file.mimetype] ||
    ALLOWED_VIDEO_MIMES[file.mimetype] ||
    ALLOWED_AUDIO_MIMES[file.mimetype] ||
    ALLOWED_DOCUMENT_MIMES[file.mimetype];
  if (byMime && byMime !== '.bin') return byMime;
  const origExt = file.originalname.split('.').pop()?.toLowerCase() || '';
  if (/^[a-z0-9]{1,8}$/.test(origExt)) {
    return `.${origExt}`;
  }
  return byMime ?? null;
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = resolveUploadExtension(file);
    if (!ext) {
      cb(new Error('Formato de arquivo não suportado.'), '');
      return;
    }
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB (Telegram Bot API limit)
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (resolveUploadExtension(file)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Formato de arquivo não suportado. Envie imagens, vídeos, áudios ou documentos (PDF, ZIP, DOCX, XLSX, TXT, APK).',
        ),
      );
    }
  },
});

function sanitizeDays(input: unknown): DayOfWeek[] {
  if (!Array.isArray(input)) return [];
  const valid = new Set<DayOfWeek>();
  for (const d of input) {
    const n = Number(d);
    if (Number.isInteger(n) && n >= 0 && n <= 6) {
      valid.add(n as DayOfWeek);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function sanitizeButtons(input: unknown): InlineButton[] {
  if (!Array.isArray(input)) return [];
  const result: InlineButton[] = [];
  for (const raw of input.slice(0, 24)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const text = typeof item.text === 'string' ? item.text.trim().slice(0, 64) : '';
    let url = typeof item.url === 'string' ? item.url.trim() : '';
    if (url && !/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    if (!text || !isSafeHttpUrl(url)) continue;
    const row = Number.isInteger(Number(item.row)) ? Math.max(0, Math.min(23, Number(item.row))) : result.length;
    result.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : crypto.randomUUID(),
      text,
      url,
      row,
    });
  }
  return result;
}

function sanitizeMedia(
  input: unknown,
  kind: 'photo' | 'video' | 'audio' | 'document',
  userId: string,
): MediaAttachment | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const fileName = typeof raw.fileName === 'string' ? raw.fileName.trim() : '';
  const resolved = resolveUploadPath(fileName);
  if (!resolved) return null;
  const store = getStore();
  const recordedOwner = store.mediaOwners[fileName];
  if (recordedOwner && recordedOwner !== userId) {
    return null;
  }
  store.mediaOwners[fileName] = userId;
  const audioMode: AudioMode = raw.audioMode === 'voice' ? 'voice' : 'audio';
  const defaultMime =
    kind === 'photo'
      ? 'image/jpeg'
      : kind === 'video'
        ? 'video/mp4'
        : kind === 'audio'
          ? 'audio/mpeg'
          : 'application/octet-stream';
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    kind,
    fileName,
    originalName: typeof raw.originalName === 'string' ? raw.originalName.slice(0, 120) : fileName,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : defaultMime,
    sizeBytes: Number.isFinite(Number(raw.sizeBytes)) ? Number(raw.sizeBytes) : 0,
    url: `/api/media/${encodeURIComponent(fileName)}`,
    ...(kind === 'audio' ? { audioMode } : {}),
    uploadedAt: typeof raw.uploadedAt === 'string' ? raw.uploadedAt : new Date().toISOString(),
  };
}

function sanitizeErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : 'Erro interno no servidor.';
  return msg.replace(/\d{5,15}:[A-Za-z0-9_-]{25,80}/g, '[TOKEN_OCULTO]');
}

export function createApiApp(hooks?: {
  broadcastUserState?: (userId: string) => void;
  disconnectUserSockets?: (userId: string) => void;
}): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const broadcastUserState = hooks?.broadcastUserState ?? (() => {});
  const disconnectUserSockets = hooks?.disconnectUserSockets ?? (() => {});

  let lastRecordedBaseUrl = '';
  app.use((req, _res, next) => {
    const forwardedHost = req.headers['x-forwarded-host'];
    const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host || '';
    const proto = req.headers['x-forwarded-proto'] || req.protocol;
    if (host && !host.includes('localhost') && !host.includes('127.0.0.1') && proto === 'https') {
      const url = `https://${host}`;
      if (url !== lastRecordedBaseUrl) {
        lastRecordedBaseUrl = url;
        void getSupabaseClient()
          .from('app_config')
          .upsert({ key: 'app_base_url', value: { url } }, { onConflict: 'key' })
          .then(({ error }) => {
            if (error) console.error('[app_base_url sync]', error.message);
          });
      }
    }
    next();
  });

  // Public health & auth status routes
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/status', (req, res) => {
    const store = getStore();
    const envAdmin = getEnvAdminConfig();
    const user = resolveSessionUser(extractBearerToken(req));
    res.json({
      authenticated: Boolean(user),
      needsAdminSetup: needsAdminSetup(),
      registrationEnabled: store.registrationEnabled,
      envAdminActive: Boolean(envAdmin),
      envAdminUsername: envAdmin?.username,
      user: user ? toPublicUser(user) : undefined,
    });
  });

  // One-time first-run admin setup (locks permanently once an admin exists or env passcode is active)
  app.post('/api/auth/setup-admin', (req, res) => {
    if (getEnvAdminConfig()) {
      res.status(400).json({ error: 'O acesso de administrador já está configurado via Secrets do servidor.' });
      return;
    }
    if (hasAnyAdminAccount()) {
      res.status(409).json({ error: 'A conta de administrador já foi configurada.' });
      return;
    }
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 60) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const username = normalizeUsername(rawUsername);

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Use um nome de usuário entre 3 e 32 caracteres (apenas letras, números, ponto, traço ou sublinhado).',
      });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
      return;
    }

    const store = getStore();
    if (store.users.some((u) => u.username === username)) {
      res.status(409).json({ error: 'Este nome de usuário já existe.' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    const adminUser: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName: displayName || rawUsername.trim() || username,
      role: 'admin',
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    store.users.push(adminUser);
    store.userSettings[adminUser.id] = {
      timezone: store.settings.timezone || 'America/Sao_Paulo',
      schedulerEnabled: store.settings.schedulerEnabled ?? true,
    };
    persistStore();
    migrateOrphanDataToUser(adminUser.id);

    const token = createSessionToken(adminUser.id);
    res.status(201).json({ token, user: toPublicUser(adminUser) });
  });

  // Public self-signup for standard users (each gets their own isolated workspace)
  app.post('/api/auth/register', (req, res) => {
    const store = getStore();
    if (needsAdminSetup()) {
      res.status(400).json({ error: 'Configure primeiro a conta de administrador.' });
      return;
    }
    if (!store.registrationEnabled) {
      res.status(403).json({ error: 'O cadastro aberto está desativado. Solicite acesso ao administrador.' });
      return;
    }
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 60) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const username = normalizeUsername(rawUsername);

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Usuário inválido. Use 3 a 32 caracteres (letras, números, ponto, traço ou sublinhado).',
      });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });
      return;
    }
    const envAdmin = getEnvAdminConfig();
    if ((envAdmin && envAdmin.username === username) || store.users.some((u) => u.username === username)) {
      res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName: displayName || rawUsername.trim() || username,
      role: 'user',
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);
    store.userSettings[newUser.id] = {
      timezone: 'America/Sao_Paulo',
      schedulerEnabled: true,
    };
    persistStore();

    const token = createSessionToken(newUser.id);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const username = normalizeUsername(rawUsername);

    if (!username || !password) {
      res.status(400).json({ error: 'Informe nome de usuário e senha.' });
      return;
    }

    const store = getStore();
    const envAdmin = getEnvAdminConfig();

    // Env-configured admin passcode always overrides any stored fallback password
    if (envAdmin && username === envAdmin.username) {
      if (!timingSafeStringMatch(password, envAdmin.passcode)) {
        res.status(401).json({ error: 'Usuário ou senha incorretos.' });
        return;
      }
      let adminUser = store.users.find((u) => u.username === envAdmin.username);
      if (!adminUser) {
        const { salt, hash } = hashPassword(envAdmin.passcode);
        adminUser = {
          id: crypto.randomUUID(),
          username: envAdmin.username,
          displayName: rawUsername.trim() || envAdmin.username,
          role: 'admin',
          active: true,
          passwordSalt: salt,
          passwordHash: hash,
          createdAt: new Date().toISOString(),
        };
        store.users.push(adminUser);
        store.userSettings[adminUser.id] = {
          timezone: store.settings.timezone || 'America/Sao_Paulo',
          schedulerEnabled: store.settings.schedulerEnabled ?? true,
        };
        persistStore();
        migrateOrphanDataToUser(adminUser.id);
      } else if (adminUser.role !== 'admin' || !adminUser.active) {
        adminUser.role = 'admin';
        adminUser.active = true;
        persistStore();
      }
      const token = createSessionToken(adminUser.id);
      res.json({ token, user: toPublicUser(adminUser) });
      return;
    }

    const user = store.users.find((u) => u.username === username);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Usuário ou senha incorretos.' });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'Esta conta foi pausada pelo administrador.' });
      return;
    }

    const token = createSessionToken(user.id);
    res.json({ token, user: toPublicUser(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      const store = getStore();
      if (store.sessions[token]) {
        delete store.sessions[token];
        persistStore();
      }
    }
    res.json({ ok: true });
  });

  // Cron / serverless scheduler tick endpoint
  app.all('/api/cron/tick', async (_req, res) => {
    try {
      await runSchedulerTick();
      res.json({ ok: true, checkedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ error: sanitizeErrorMessage(err) });
    }
  });

  // Media preview route (strictly scoped to owner or admin)
  app.get('/api/media/:fileName', async (req, res) => {
    const token = extractBearerToken(req) || (typeof req.query.token === 'string' ? req.query.token : undefined);
    const user = resolveSessionUser(token);
    if (!user) {
      res.status(401).json({ error: 'Não autorizado.' });
      return;
    }
    const rawName = String(req.params.fileName || '');
    const resolved = resolveUploadPath(rawName);
    if (!resolved) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const store = getStore();
    const owner = store.mediaOwners[rawName];
    if (owner && owner !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'Acesso negado a este arquivo.' });
      return;
    }
    const buffer = await readMediaBuffer(rawName);
    if (!buffer) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const ext = rawName.split('.').pop()?.toLowerCase() || '';
    const mimeMap: Record<string, string> = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      mp4: 'video/mp4',
      mov: 'video/quicktime',
      webm: 'video/webm',
      mkv: 'video/x-matroska',
      mpeg: 'video/mpeg',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg',
      wav: 'audio/wav',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
    };
    res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buffer);
  });

  // Protected user workspace routes
  app.get('/api/state', requireAuth, (req: AuthedRequest, res) => {
    res.json(buildAppStatePayload(req.user!.id));
  });

  // Direct-to-Supabase Storage signed upload URL (supports up to 50 MB without Vercel body limits)
  app.post('/api/upload/signed-url', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const originalName = typeof req.body?.originalName === 'string' ? req.body.originalName.trim() : 'arquivo';
      const mimeType = typeof req.body?.mimeType === 'string' && req.body.mimeType.trim()
        ? req.body.mimeType.trim()
        : 'application/octet-stream';
      const sizeBytes = Number(req.body?.sizeBytes || 0);
      const audioMode: AudioMode = req.body?.audioMode === 'voice' ? 'voice' : 'audio';

      if (sizeBytes > 50 * 1024 * 1024) {
        res.status(400).json({ error: 'O arquivo excede o limite de 50 MB do Telegram.' });
        return;
      }

      const ext = resolveUploadExtension({
        mimetype: mimeType,
        originalname: originalName,
      } as Express.Multer.File);
      if (!ext) {
        res.status(400).json({ error: 'Formato de arquivo não suportado.' });
        return;
      }

      const fileName = `${crypto.randomUUID()}${ext}`;
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.storage.from('media').createSignedUploadUrl(fileName);
      if (error || !data?.signedUrl) {
        res.status(500).json({ error: error?.message || 'Falha ao gerar URL de upload.' });
        return;
      }

      const isPhoto = Boolean(ALLOWED_PHOTO_MIMES[mimeType]);
      const isVideo = Boolean(ALLOWED_VIDEO_MIMES[mimeType]);
      const isAudio = Boolean(ALLOWED_AUDIO_MIMES[mimeType]);
      const kind: 'photo' | 'video' | 'audio' | 'document' = isPhoto
        ? 'photo'
        : isVideo
          ? 'video'
          : isAudio
            ? 'audio'
            : 'document';

      const store = getStore();
      store.mediaOwners[fileName] = req.user!.id;
      persistStore();

      const attachment: MediaAttachment = {
        id: crypto.randomUUID(),
        kind,
        fileName,
        originalName: originalName.slice(0, 120),
        mimeType,
        sizeBytes,
        url: `/api/media/${encodeURIComponent(fileName)}`,
        ...(kind === 'audio' ? { audioMode } : {}),
        uploadedAt: new Date().toISOString(),
      };

      res.status(201).json({
        signedUrl: data.signedUrl,
        attachment,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeErrorMessage(err) });
    }
  });

  // Upload local photo, video or audio file (tracked to authenticated user & stored in Supabase Storage)
  app.post('/api/upload', requireAuth, (req: AuthedRequest, res) => {
    uploadMiddleware.single('file')(req, res, async (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Falha ao enviar arquivo.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Nenhum arquivo recebido.' });
        return;
      }
      try {
        const buffer = fs.readFileSync(req.file.path);
        await uploadMediaToStorage(req.file.filename, buffer, req.file.mimetype);
      } catch (uploadErr) {
        res.status(500).json({ error: sanitizeErrorMessage(uploadErr) });
        return;
      }

      const isPhoto = Boolean(ALLOWED_PHOTO_MIMES[req.file.mimetype]);
      const isVideo = Boolean(ALLOWED_VIDEO_MIMES[req.file.mimetype]);
      const isAudio = Boolean(ALLOWED_AUDIO_MIMES[req.file.mimetype]);
      const kind: 'photo' | 'video' | 'audio' | 'document' = isPhoto
        ? 'photo'
        : isVideo
          ? 'video'
          : isAudio
            ? 'audio'
            : 'document';
      const audioMode: AudioMode = req.body?.audioMode === 'voice' ? 'voice' : 'audio';

      const store = getStore();
      store.mediaOwners[req.file.filename] = req.user!.id;
      persistStore();

      const attachment: MediaAttachment = {
        id: crypto.randomUUID(),
        kind,
        fileName: req.file.filename,
        originalName: req.file.originalname.slice(0, 120),
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        url: `/api/media/${encodeURIComponent(req.file.filename)}`,
        ...(kind === 'audio' ? { audioMode } : {}),
        uploadedAt: new Date().toISOString(),
      };
      res.status(201).json(attachment);
    });
  });

  // Bots CRUD (scoped per user)
  app.post('/api/bots', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const customLabel = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 60) : '';
      if (!isValidTelegramTokenFormat(token)) {
        res.status(400).json({ error: 'Formato de token inválido. Cole o token fornecido pelo @BotFather.' });
        return;
      }
      const info = await verifyBotToken(token);
      const store = getStore();
      const existing = store.bots.find((b) => b.ownerId === userId && b.telegramId === info.telegramId);
      if (existing) {
        existing.token = token;
        existing.username = info.username;
        existing.firstName = info.firstName;
        if (customLabel) existing.label = customLabel;
        existing.verifiedAt = new Date().toISOString();
        existing.active = true;
        persistStore();
        broadcastUserState(userId);
        res.json({ bot: toPublicBot(existing), updated: true });
        return;
      }

      const newBot = {
        id: crypto.randomUUID(),
        ownerId: userId,
        label: customLabel || info.firstName,
        token,
        telegramId: info.telegramId,
        username: info.username,
        firstName: info.firstName,
        active: true,
        verifiedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      store.bots.push(newBot);
      persistStore();
      broadcastUserState(userId);
      res.status(201).json({ bot: toPublicBot(newBot), updated: false });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  app.patch('/api/bots/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const bot = store.bots.find((b) => b.id === req.params.id && b.ownerId === userId);
    if (!bot) {
      res.status(404).json({ error: 'Bot não encontrado.' });
      return;
    }
    if (typeof req.body?.label === 'string' && req.body.label.trim()) {
      bot.label = req.body.label.trim().slice(0, 60);
    }
    if (typeof req.body?.active === 'boolean') {
      bot.active = req.body.active;
    }
    persistStore();
    broadcastUserState(userId);
    res.json(toPublicBot(bot));
  });

  app.post('/api/bots/:id/verify', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const bot = store.bots.find((b) => b.id === req.params.id && b.ownerId === userId);
      if (!bot) {
        res.status(404).json({ error: 'Bot não encontrado.' });
        return;
      }
      const info = await verifyBotToken(bot.token);
      bot.username = info.username;
      bot.firstName = info.firstName;
      bot.verifiedAt = new Date().toISOString();
      persistStore();
      broadcastUserState(userId);
      res.json(toPublicBot(bot));
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  app.post('/api/bots/:id/discover-chats', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const bot = store.bots.find((b) => b.id === req.params.id && b.ownerId === userId);
      if (!bot) {
        res.status(404).json({ error: 'Bot não encontrado.' });
        return;
      }
      const autoImport = Boolean(req.body?.autoImport);
      const existingIds = new Set(
        store.chats.filter((c) => c.ownerId === userId && c.botId === bot.id).map((c) => c.chatId),
      );
      const { chats: discovered, totalUpdates } = await discoverBotChats(
        bot.token,
        bot.telegramId,
        existingIds,
      );

      let importedCount = 0;
      if (autoImport && discovered.length > 0) {
        const nowIso = new Date().toISOString();
        for (const item of discovered) {
          if (existingIds.has(item.chatId)) continue;
          const newChat: TargetChat = {
            id: crypto.randomUUID(),
            ownerId: userId,
            title: item.title,
            chatId: item.chatId,
            type: item.type,
            botId: bot.id,
            username: item.username,
            active: true,
            verifiedAt: nowIso,
            createdAt: nowIso,
          };
          store.chats.push(newChat);
          existingIds.add(item.chatId);
          item.alreadySaved = true;
          importedCount++;
        }
        if (importedCount > 0) {
          persistStore();
          broadcastUserState(userId);
        }
      }

      res.json({
        bot: toPublicBot(bot),
        discovered,
        totalUpdates,
        importedCount,
      });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  // Sync private chat users who interacted with this bot
  app.post('/api/bots/:id/sync-users', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const bot = store.bots.find((b) => b.id === req.params.id && b.ownerId === userId);
      if (!bot) {
        res.status(404).json({ error: 'Bot não encontrado.' });
        return;
      }
      const discovered = await discoverBotPrivateUsers(bot.token);
      const nowIso = new Date().toISOString();
      let syncedCount = 0;

      for (const item of discovered) {
        const recordId = `${userId}:${bot.id}:${item.telegramUserId}`;
        const existing = store.botUsers.find((u) => u.id === recordId);
        if (existing) {
          existing.firstName = item.firstName;
          existing.lastName = item.lastName;
          existing.username = item.username;
          existing.languageCode = item.languageCode;
          existing.isPremium = item.isPremium;
          if (item.photoFileId) {
            existing.photoFileId = item.photoFileId;
            existing.photoUrl = `/api/bot-users/${encodeURIComponent(recordId)}/photo`;
          }
          if (item.lastMessageText) {
            existing.lastMessageText = item.lastMessageText;
          }
          if (new Date(item.lastSeenAt).getTime() > new Date(existing.lastSeenAt).getTime()) {
            existing.lastSeenAt = item.lastSeenAt;
            existing.interactionCount += item.interactionCount;
          }
        } else {
          const created: BotUser = {
            id: recordId,
            ownerId: userId,
            botId: bot.id,
            telegramUserId: item.telegramUserId,
            firstName: item.firstName,
            lastName: item.lastName,
            username: item.username,
            languageCode: item.languageCode,
            isPremium: item.isPremium,
            photoFileId: item.photoFileId,
            photoUrl: item.photoFileId ? `/api/bot-users/${encodeURIComponent(recordId)}/photo` : undefined,
            lastMessageText: item.lastMessageText,
            interactionCount: item.interactionCount,
            firstSeenAt: item.lastSeenAt || nowIso,
            lastSeenAt: item.lastSeenAt || nowIso,
          };
          store.botUsers.unshift(created);
          syncedCount++;
        }
      }

      persistStore();
      broadcastUserState(userId);
      const botUsers = store.botUsers
        .filter((u) => u.ownerId === userId)
        .sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());

      res.json({
        syncedCount,
        totalDetected: discovered.length,
        botUsers,
      });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  // Stream a bot user's Telegram profile photo securely
  app.get('/api/bot-users/:id/photo', async (req, res) => {
    const token = extractBearerToken(req) || (typeof req.query.token === 'string' ? req.query.token : undefined);
    const user = resolveSessionUser(token);
    if (!user) {
      res.status(401).json({ error: 'Não autorizado.' });
      return;
    }
    const store = getStore();
    const target = store.botUsers.find((u) => u.id === req.params.id && (u.ownerId === user.id || user.role === 'admin'));
    if (!target) {
      res.status(404).json({ error: 'Usuário do bot não encontrado.' });
      return;
    }
    const bot = store.bots.find((b) => b.id === target.botId && b.ownerId === target.ownerId);
    if (!bot) {
      res.status(404).json({ error: 'Bot não encontrado.' });
      return;
    }

    let fileId = target.photoFileId;
    if (!fileId) {
      fileId = await getUserProfilePhotoFileId(bot.token, target.telegramUserId);
      if (fileId) {
        target.photoFileId = fileId;
        target.photoUrl = `/api/bot-users/${encodeURIComponent(target.id)}/photo`;
        persistStore();
      }
    }
    if (!fileId) {
      res.status(404).json({ error: 'Usuário sem foto de perfil.' });
      return;
    }

    let fetched = await fetchTelegramFileBuffer(bot.token, fileId);
    if (!fetched) {
      // Refresh file_id in case it expired
      const freshId = await getUserProfilePhotoFileId(bot.token, target.telegramUserId);
      if (freshId) {
        target.photoFileId = freshId;
        persistStore();
        fetched = await fetchTelegramFileBuffer(bot.token, freshId);
      }
    }
    if (!fetched) {
      res.status(404).json({ error: 'Foto indisponível.' });
      return;
    }

    res.setHeader('Content-Type', fetched.contentType);
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.send(fetched.buffer);
  });

  // Immediate PV broadcast to selected bot users
  app.post('/api/bot-users/broadcast', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const body = req.body ?? {};
      const botUserIds = Array.isArray(body.botUserIds)
        ? body.botUserIds.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      const text = typeof body.text === 'string' ? body.text.slice(0, 4096) : '';
      const parseMode: ParseMode = body.parseMode === 'HTML' ? 'HTML' : 'none';
      const photo = sanitizeMedia(body.photo, 'photo', userId);
      const video = sanitizeMedia(body.video, 'video', userId);
      const audio = sanitizeMedia(body.audio, 'audio', userId);
      const buttons = sanitizeButtons(body.buttons);
      const disableWebPreview = Boolean(body.disableWebPreview);

      if (!text.trim() && !photo && !video && !audio) {
        res.status(400).json({ error: 'Adicione um texto, foto, vídeo ou áudio para enviar no PV.' });
        return;
      }

      const targets = store.botUsers.filter((u) => u.ownerId === userId && botUserIds.includes(u.id));
      if (targets.length === 0) {
        res.status(400).json({ error: 'Selecione pelo menos um usuário para disparo no PV.' });
        return;
      }

      const userSettings = getUserSettings(store, userId);
      const { dateKey, time } = getZonedParts(new Date(), userSettings.timezone);
      const nowIso = new Date().toISOString();
      const tempMessage: ScheduledMessage = {
        id: crypto.randomUUID(),
        ownerId: userId,
        title: `Disparo PV (${targets.length})`,
        text,
        parseMode,
        days: [],
        time,
        botId: 'chat_default',
        chatIds: [],
        photo,
        video,
        audio,
        buttons,
        disableWebPreview,
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const mediaParts: string[] = [];
      if (photo) mediaParts.push('Foto');
      if (video) mediaParts.push('Vídeo');
      if (audio) mediaParts.push(audio.audioMode === 'voice' ? 'Voz' : 'Áudio');
      if (text.trim()) mediaParts.push('Texto');
      if (buttons.length > 0) mediaParts.push(`${buttons.length} ${buttons.length === 1 ? 'botão' : 'botões'}`);
      const mediaSummary = mediaParts.join(' + ') || 'Texto';

      let sent = 0;
      let failed = 0;
      const total = targets.length;

      for (const target of targets) {
        const bot = store.bots.find((b) => b.id === target.botId && b.ownerId === userId);
        const logNow = new Date().toISOString();
        const displayName = [target.firstName, target.lastName].filter(Boolean).join(' ');
        const log: DeliveryLog = {
          id: crypto.randomUUID(),
          ownerId: userId,
          messageId: tempMessage.id,
          messageTitle: `PV: ${displayName}${target.username ? ` (@${target.username})` : ''}`,
          botId: bot?.id || target.botId,
          botLabel: bot?.label || 'Bot não encontrado',
          botUsername: bot?.username || '',
          chatRecordId: target.id,
          chatId: target.telegramUserId,
          chatTitle: displayName,
          chatType: 'private',
          trigger: 'manual',
          mediaSummary,
          scheduledDateKey: dateKey,
          scheduledTime: time,
          status: 'sending',
          createdAt: logNow,
          updatedAt: logNow,
        };
        store.logs.unshift(log);

        const startedAt = Date.now();
        try {
          if (!bot) throw new Error('Bot vinculado não encontrado.');
          if (!bot.active) throw new Error(`O bot "${bot.label}" está pausado.`);
          const result = await sendScheduledPayloadToChat(bot.token, target.telegramUserId, tempMessage);
          log.status = 'sent';
          log.telegramMessageId = result.messageId;
          log.durationMs = Date.now() - startedAt;
          log.updatedAt = new Date().toISOString();
          sent++;
        } catch (err) {
          log.status = 'failed';
          log.errorMessage = err instanceof Error ? err.message : 'Falha ao enviar no PV.';
          log.durationMs = Date.now() - startedAt;
          log.updatedAt = new Date().toISOString();
          failed++;
        }

        if (targets.length > 1) {
          await new Promise((r) => setTimeout(r, 80));
        }
      }

      persistStore();
      broadcastUserState(userId);
      res.json({ sent, failed, total });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  // Save welcome / greeting config for a bot and register/remove Telegram webhook
  app.put('/api/bots/:id/welcome', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const bot = store.bots.find((b) => b.id === req.params.id && b.ownerId === userId);
      if (!bot) {
        res.status(404).json({ error: 'Bot não encontrado.' });
        return;
      }

      const sanitizeDownloadButtons = (input: unknown): WelcomeDownloadButton[] => {
        if (!Array.isArray(input)) return [];
        const out: WelcomeDownloadButton[] = [];
        for (const raw of input.slice(0, 10)) {
          if (!raw || typeof raw !== 'object') continue;
          const item = raw as Record<string, unknown>;
          const text = typeof item.text === 'string' ? item.text.trim().slice(0, 64) : '';
          const rawFile = item.file as Record<string, unknown> | undefined;
          const rawKind = rawFile?.kind;
          const kind: 'photo' | 'video' | 'audio' | 'document' =
            rawKind === 'photo' || rawKind === 'video' || rawKind === 'audio' ? rawKind : 'document';
          const file = sanitizeMedia(rawFile, kind, userId);
          if (!text || !file) continue;
          out.push({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 32) : crypto.randomUUID(),
            text,
            file,
          });
        }
        return out;
      };

      const body = req.body ?? {};
      const pvEnabled = Boolean(body.pvEnabled);
      const pvText = typeof body.pvText === 'string' ? body.pvText.slice(0, 4096) : '';
      const pvPhoto = sanitizeMedia(body.pvPhoto, 'photo', userId);
      const pvButtons = sanitizeButtons(body.pvButtons);
      const pvDownloadButtons = sanitizeDownloadButtons(body.pvDownloadButtons);

      const groupEnabled = Boolean(body.groupEnabled);
      const groupText = typeof body.groupText === 'string' ? body.groupText.slice(0, 4096) : '';
      const groupPhoto = sanitizeMedia(body.groupPhoto, 'photo', userId);
      const groupButtons = sanitizeButtons(body.groupButtons);
      const groupDownloadButtons = sanitizeDownloadButtons(body.groupDownloadButtons);

      if (pvEnabled && !pvText.trim() && !pvPhoto) {
        res.status(400).json({ error: 'Informe um texto ou foto para a saudação no PV.' });
        return;
      }
      if (groupEnabled && !groupText.trim() && !groupPhoto) {
        res.status(400).json({ error: 'Informe um texto ou foto para a saudação no grupo.' });
        return;
      }

      let webhookActive = false;
      let webhookWarning: string | undefined;

      if (pvEnabled || groupEnabled) {
        const forwardedHost = req.headers['x-forwarded-host'];
        const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host || '';
        const baseUrl = process.env.APP_URL?.trim() || (host ? `https://${host}` : '');
        if (baseUrl.startsWith('https://') && !baseUrl.includes('localhost')) {
          const webhookUrl = `${baseUrl.replace(/\/$/, '')}/api/telegram/webhook/${encodeURIComponent(bot.id)}`;
          await setTelegramWebhook(bot.token, webhookUrl);
          webhookActive = true;
        } else {
          webhookWarning =
            'Saudação salva! O webhook automático do Telegram requer um domínio HTTPS público (como na Vercel).';
        }
      } else {
        try {
          await deleteTelegramWebhook(bot.token);
        } catch {
          // ignore if already unset
        }
        webhookActive = false;
      }

      const config: BotWelcomeConfig = {
        pvEnabled,
        pvText,
        pvPhoto,
        pvButtons,
        pvDownloadButtons,
        groupEnabled,
        groupText,
        groupPhoto,
        groupButtons,
        groupDownloadButtons,
        webhookActive,
      };
      bot.welcomeConfig = config;
      persistStore();
      broadcastUserState(userId);
      res.json({ bot: toPublicBot(bot), webhookWarning });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  // Public Telegram Webhook endpoint for instant PV & Group welcome greetings
  app.post('/api/telegram/webhook/:botId', async (req, res) => {
    try {
      const store = getStore();
      const bot = store.bots.find((b) => b.id === req.params.botId);
      if (!bot || !bot.active) {
        res.json({ ok: true });
        return;
      }

      const update = req.body ?? {};
      const welcome = bot.welcomeConfig;
      const nowIso = new Date().toISOString();

      const formatGreeting = (
        template: string,
        person?: { first_name?: string; last_name?: string; username?: string },
      ) => {
        const fullName =
          [person?.first_name, person?.last_name].filter(Boolean).join(' ') ||
          (person?.username ? `@${person.username}` : 'amigo(a)');
        const usernameTag = person?.username ? `@${person.username}` : fullName;
        return template.replace(/\{nome\}/gi, fullName).replace(/\{username\}/gi, usernameTag);
      };

      const buildWelcomeMsg = (
        text: string,
        photo: MediaAttachment | null | undefined,
        buttons: InlineButton[] | undefined,
      ): ScheduledMessage => ({
        id: crypto.randomUUID(),
        ownerId: bot.ownerId,
        title: 'Saudação automática',
        text,
        parseMode: 'HTML',
        days: [],
        time: '00:00',
        botId: bot.id,
        chatIds: [],
        photo: photo ?? null,
        video: null,
        audio: null,
        buttons: buttons ?? [],
        disableWebPreview: false,
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      // 1. Private chat interaction (/start or first message)
      const msg = update.message;
      if (msg?.chat?.type === 'private' && msg.from && !msg.from.is_bot) {
        const tgUserId = String(msg.from.id);
        const recordId = `${bot.ownerId}:${bot.id}:${tgUserId}`;
        const existing = store.botUsers.find((u) => u.id === recordId);
        const isNewUser = !existing;
        const msgText = typeof msg.text === 'string' ? msg.text : typeof msg.caption === 'string' ? msg.caption : '';

        if (existing) {
          existing.firstName = msg.from.first_name || existing.firstName;
          existing.lastName = msg.from.last_name ?? existing.lastName;
          existing.username = msg.from.username ?? existing.username;
          existing.languageCode = msg.from.language_code ?? existing.languageCode;
          existing.isPremium = Boolean(msg.from.is_premium);
          if (msgText) existing.lastMessageText = msgText.slice(0, 200);
          existing.interactionCount += 1;
          existing.lastSeenAt = nowIso;
        } else {
          const photoFileId = await getUserProfilePhotoFileId(bot.token, tgUserId);
          store.botUsers.unshift({
            id: recordId,
            ownerId: bot.ownerId,
            botId: bot.id,
            telegramUserId: tgUserId,
            firstName: msg.from.first_name || msg.from.username || `Usuário ${tgUserId}`,
            lastName: msg.from.last_name,
            username: msg.from.username,
            languageCode: msg.from.language_code,
            isPremium: Boolean(msg.from.is_premium),
            photoFileId,
            photoUrl: photoFileId ? `/api/bot-users/${encodeURIComponent(recordId)}/photo` : undefined,
            lastMessageText: msgText ? msgText.slice(0, 200) : undefined,
            interactionCount: 1,
            firstSeenAt: nowIso,
            lastSeenAt: nowIso,
          });
        }
        persistStore();

        if (welcome?.pvEnabled && (msgText.trim().startsWith('/start') || isNewUser)) {
          const finalText = formatGreeting(welcome.pvText || 'Olá {nome}! Seja bem-vindo(a)!', msg.from);
          await sendWelcomePayloadToChat(bot.token, tgUserId, {
            text: finalText,
            photo: welcome.pvPhoto,
            urlButtons: welcome.pvButtons,
            downloadButtons: welcome.pvDownloadButtons,
            scope: 'pv',
          }).catch((e) => console.error('[Welcome PV error]', e));
        }
      }

      // 2. Group join via new_chat_members
      if (
        welcome?.groupEnabled &&
        msg?.chat &&
        (msg.chat.type === 'group' || msg.chat.type === 'supergroup') &&
        Array.isArray(msg.new_chat_members)
      ) {
        for (const member of msg.new_chat_members) {
          if (!member || member.is_bot) continue;
          const finalText = formatGreeting(welcome.groupText || 'Bem-vindo(a) ao grupo, {nome}!', member);
          await sendWelcomePayloadToChat(bot.token, String(msg.chat.id), {
            text: finalText,
            photo: welcome.groupPhoto,
            urlButtons: welcome.groupButtons,
            downloadButtons: welcome.groupDownloadButtons,
            scope: 'group',
          }).catch((e) => console.error('[Welcome Group error]', e));
        }
      }

      // 3. Group/Channel join via chat_member update
      const cm = update.chat_member;
      if (
        welcome?.groupEnabled &&
        cm?.chat &&
        (cm.chat.type === 'group' || cm.chat.type === 'supergroup') &&
        cm.new_chat_member?.user &&
        !cm.new_chat_member.user.is_bot
      ) {
        const oldStatus = cm.old_chat_member?.status;
        const newStatus = cm.new_chat_member?.status;
        if ((oldStatus === 'left' || oldStatus === 'kicked') && newStatus === 'member') {
          const finalText = formatGreeting(
            welcome.groupText || 'Bem-vindo(a) ao grupo, {nome}!',
            cm.new_chat_member.user,
          );
          await sendWelcomePayloadToChat(bot.token, String(cm.chat.id), {
            text: finalText,
            photo: welcome.groupPhoto,
            urlButtons: welcome.groupButtons,
            downloadButtons: welcome.groupDownloadButtons,
            scope: 'group',
          }).catch((e) => console.error('[Welcome chat_member error]', e));
        }
      }

      // 4. Download button click via callback_query (dl:pv:<id> or dl:group:<id>)
      const cq = update.callback_query;
      if (cq?.id && typeof cq.data === 'string' && cq.data.startsWith('dl:')) {
        const parts = cq.data.split(':');
        const scope = parts[1];
        const btnId = parts.slice(2).join(':');
        const list = scope === 'group' ? welcome?.groupDownloadButtons : welcome?.pvDownloadButtons;
        const found = list?.find((b) => b.id === btnId);
        const targetChatId = cq.message?.chat?.id ?? cq.from?.id;

        if (found?.file && targetChatId) {
          await answerCallbackQuery(bot.token, cq.id, 'Enviando arquivo...').catch(() => {});
          await sendFileAttachmentToChat(bot.token, String(targetChatId), found.file, found.text).catch((e) =>
            console.error('[Download callback error]', e),
          );
        } else {
          await answerCallbackQuery(bot.token, cq.id, 'Arquivo não disponível no momento.').catch(() => {});
        }
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[Telegram webhook error]', err);
      res.json({ ok: true });
    }
  });

  app.delete('/api/bots/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const idx = store.bots.findIndex((b) => b.id === req.params.id && b.ownerId === userId);
    if (idx === -1) {
      res.status(404).json({ error: 'Bot não encontrado.' });
      return;
    }
    const [removed] = store.bots.splice(idx, 1);
    const fallbackBot = store.bots.find((b) => b.ownerId === userId);
    for (const chat of store.chats) {
      if (chat.ownerId === userId && chat.botId === removed.id) {
        chat.botId = fallbackBot ? fallbackBot.id : '';
      }
    }
    for (const msg of store.messages) {
      if (msg.ownerId === userId && msg.botId === removed.id) {
        msg.botId = 'chat_default';
      }
    }
    persistStore();
    broadcastUserState(userId);
    res.json({ ok: true });
  });

  // Chats (Groups & Channels) CRUD (scoped per user)
  app.post('/api/chats', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const rawChatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
      const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
      const botId = typeof req.body?.botId === 'string' ? req.body.botId.trim() : '';
      const requestedType = req.body?.type as ChatType | undefined;
      const shouldVerify = req.body?.verify !== false;

      if (!rawChatId) {
        res.status(400).json({ error: 'Informe o ID do grupo/canal ou @username.' });
        return;
      }
      const userBots = store.bots.filter((b) => b.ownerId === userId);
      const bot = userBots.find((b) => b.id === botId) || userBots[0];
      if (!bot) {
        res.status(400).json({ error: 'Cadastre pelo menos um bot antes de adicionar chats.' });
        return;
      }

      let resolvedChatId = rawChatId;
      let resolvedTitle = customTitle || rawChatId;
      let resolvedType: ChatType =
        requestedType === 'channel' || requestedType === 'supergroup' || requestedType === 'private'
          ? requestedType
          : 'group';
      let username: string | undefined;
      let verifiedAt: string | undefined;

      if (shouldVerify) {
        const info = await verifyChat(bot.token, rawChatId);
        resolvedChatId = info.chatId;
        resolvedTitle = customTitle || info.title;
        resolvedType = info.type;
        username = info.username;
        verifiedAt = new Date().toISOString();
      }

      const duplicate = store.chats.find(
        (c) => c.ownerId === userId && c.chatId === resolvedChatId && c.botId === bot.id,
      );
      if (duplicate) {
        duplicate.title = resolvedTitle;
        duplicate.type = resolvedType;
        if (username) duplicate.username = username;
        if (verifiedAt) duplicate.verifiedAt = verifiedAt;
        duplicate.active = true;
        persistStore();
        broadcastUserState(userId);
        res.json({ chat: duplicate, updated: true });
        return;
      }

      const newChat: TargetChat = {
        id: crypto.randomUUID(),
        ownerId: userId,
        title: resolvedTitle,
        chatId: resolvedChatId,
        type: resolvedType,
        botId: bot.id,
        username,
        active: true,
        verifiedAt,
        createdAt: new Date().toISOString(),
      };
      store.chats.push(newChat);
      persistStore();
      broadcastUserState(userId);
      res.status(201).json({ chat: newChat, updated: false });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  app.patch('/api/chats/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const chat = store.chats.find((c) => c.id === req.params.id && c.ownerId === userId);
    if (!chat) {
      res.status(404).json({ error: 'Chat não encontrado.' });
      return;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      chat.title = req.body.title.trim().slice(0, 80);
    }
    if (
      typeof req.body?.botId === 'string' &&
      store.bots.some((b) => b.id === req.body.botId && b.ownerId === userId)
    ) {
      chat.botId = req.body.botId;
    }
    if (typeof req.body?.active === 'boolean') {
      chat.active = req.body.active;
    }
    persistStore();
    broadcastUserState(userId);
    res.json(chat);
  });

  app.post('/api/chats/:id/verify', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const chat = store.chats.find((c) => c.id === req.params.id && c.ownerId === userId);
      if (!chat) {
        res.status(404).json({ error: 'Chat não encontrado.' });
        return;
      }
      const bot = store.bots.find((b) => b.id === chat.botId && b.ownerId === userId);
      if (!bot) {
        res.status(400).json({ error: 'Vincule um bot válido a este chat.' });
        return;
      }
      const info = await verifyChat(bot.token, chat.chatId);
      chat.chatId = info.chatId;
      chat.type = info.type;
      chat.username = info.username;
      if (!chat.title || chat.title === chat.chatId) {
        chat.title = info.title;
      }
      chat.verifiedAt = new Date().toISOString();
      persistStore();
      broadcastUserState(userId);
      res.json(chat);
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  app.delete('/api/chats/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const idx = store.chats.findIndex((c) => c.id === req.params.id && c.ownerId === userId);
    if (idx === -1) {
      res.status(404).json({ error: 'Chat não encontrado.' });
      return;
    }
    const [removed] = store.chats.splice(idx, 1);
    for (const msg of store.messages) {
      if (msg.ownerId === userId) {
        msg.chatIds = msg.chatIds.filter((id) => id !== removed.id);
      }
    }
    persistStore();
    broadcastUserState(userId);
    res.json({ ok: true });
  });

  // Scheduled Messages CRUD (scoped per user)
  app.post('/api/messages', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
    const text = typeof body.text === 'string' ? body.text.slice(0, 4096) : '';
    const parseMode: ParseMode = body.parseMode === 'HTML' ? 'HTML' : 'none';
    const days = sanitizeDays(body.days);
    const time = isValidTime(body.time) ? body.time : '09:00';
    const photo = sanitizeMedia(body.photo, 'photo', userId);
    const video = sanitizeMedia(body.video, 'video', userId);
    const audio = sanitizeMedia(body.audio, 'audio', userId);
    const buttons = sanitizeButtons(body.buttons);
    const chatIds = Array.isArray(body.chatIds)
      ? body.chatIds.filter(
          (id: unknown): id is string =>
            typeof id === 'string' && store.chats.some((c) => c.id === id && c.ownerId === userId),
        )
      : [];
    const botId =
      typeof body.botId === 'string' &&
      (body.botId === 'chat_default' || store.bots.some((b) => b.id === body.botId && b.ownerId === userId))
        ? body.botId
        : 'chat_default';

    if (!text.trim() && !photo && !video && !audio) {
      res.status(400).json({ error: 'Adicione um texto, uma foto, um vídeo ou um áudio na mensagem.' });
      return;
    }
    if (days.length === 0) {
      res.status(400).json({ error: 'Selecione pelo menos um dia da semana (Seg a Dom).' });
      return;
    }
    if (chatIds.length === 0) {
      res.status(400).json({ error: 'Selecione pelo menos um grupo ou canal de destino.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const message: ScheduledMessage = {
      id: crypto.randomUUID(),
      ownerId: userId,
      title:
        title ||
        text.trim().slice(0, 42) ||
        (photo ? 'Foto programada' : video ? 'Vídeo programado' : 'Áudio programado'),
      text,
      parseMode,
      days,
      time,
      botId,
      chatIds,
      photo,
      video,
      audio,
      buttons,
      disableWebPreview: Boolean(body.disableWebPreview),
      active: body.active !== false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.messages.unshift(message);
    persistStore();
    broadcastUserState(userId);
    res.status(201).json(message);
  });

  app.put('/api/messages/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const msg = store.messages.find((m) => m.id === req.params.id && m.ownerId === userId);
    if (!msg) {
      res.status(404).json({ error: 'Mensagem programada não encontrada.' });
      return;
    }
    const body = req.body ?? {};
    const prevPhoto = msg.photo;
    const prevVideo = msg.video;
    const prevAudio = msg.audio;

    if (typeof body.title === 'string') {
      msg.title = body.title.trim().slice(0, 100) || msg.title;
    }
    if (typeof body.text === 'string') {
      msg.text = body.text.slice(0, 4096);
    }
    if (body.parseMode === 'HTML' || body.parseMode === 'none') {
      msg.parseMode = body.parseMode;
    }
    if (body.days !== undefined) {
      const days = sanitizeDays(body.days);
      if (days.length === 0) {
        res.status(400).json({ error: 'Selecione pelo menos um dia da semana.' });
        return;
      }
      msg.days = days;
    }
    if (body.time !== undefined) {
      if (!isValidTime(body.time)) {
        res.status(400).json({ error: 'Horário inválido. Use o formato HH:MM.' });
        return;
      }
      msg.time = body.time;
    }
    if (body.botId !== undefined && typeof body.botId === 'string') {
      if (body.botId === 'chat_default' || store.bots.some((b) => b.id === body.botId && b.ownerId === userId)) {
        msg.botId = body.botId;
      }
    }
    if (Array.isArray(body.chatIds)) {
      const validIds = body.chatIds.filter(
        (id: unknown): id is string =>
          typeof id === 'string' && store.chats.some((c) => c.id === id && c.ownerId === userId),
      );
      if (validIds.length === 0) {
        res.status(400).json({ error: 'Selecione pelo menos um grupo ou canal.' });
        return;
      }
      msg.chatIds = validIds;
    }
    if (body.photo !== undefined) {
      msg.photo = sanitizeMedia(body.photo, 'photo', userId);
    }
    if (body.video !== undefined) {
      msg.video = sanitizeMedia(body.video, 'video', userId);
    }
    if (body.audio !== undefined) {
      msg.audio = sanitizeMedia(body.audio, 'audio', userId);
    }
    if (body.buttons !== undefined) {
      msg.buttons = sanitizeButtons(body.buttons);
    }
    if (typeof body.disableWebPreview === 'boolean') {
      msg.disableWebPreview = body.disableWebPreview;
    }
    if (typeof body.active === 'boolean') {
      msg.active = body.active;
    }

    if (!msg.text.trim() && !msg.photo && !msg.video && !msg.audio) {
      res.status(400).json({ error: 'A mensagem precisa ter texto, foto, vídeo ou áudio.' });
      return;
    }

    msg.updatedAt = new Date().toISOString();
    persistStore();

    if (prevPhoto && prevPhoto.fileName !== msg.photo?.fileName) {
      deleteMediaFileIfUnused(prevPhoto, msg.id);
    }
    if (prevVideo && prevVideo.fileName !== msg.video?.fileName) {
      deleteMediaFileIfUnused(prevVideo, msg.id);
    }
    if (prevAudio && prevAudio.fileName !== msg.audio?.fileName) {
      deleteMediaFileIfUnused(prevAudio, msg.id);
    }

    broadcastUserState(userId);
    res.json(msg);
  });

  app.patch('/api/messages/:id/schedule', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const msg = store.messages.find((m) => m.id === req.params.id && m.ownerId === userId);
    if (!msg) {
      res.status(404).json({ error: 'Mensagem programada não encontrada.' });
      return;
    }
    if (req.body?.time !== undefined) {
      if (!isValidTime(req.body.time)) {
        res.status(400).json({ error: 'Horário inválido. Use o formato HH:MM.' });
        return;
      }
      msg.time = req.body.time;
    }
    if (req.body?.days !== undefined) {
      const days = sanitizeDays(req.body.days);
      if (days.length === 0) {
        res.status(400).json({ error: 'Selecione pelo menos um dia da semana.' });
        return;
      }
      msg.days = days;
    }
    if (typeof req.body?.active === 'boolean') {
      msg.active = req.body.active;
    }
    msg.updatedAt = new Date().toISOString();
    persistStore();
    broadcastUserState(userId);
    res.json(msg);
  });

  app.post('/api/messages/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const original = store.messages.find((m) => m.id === req.params.id && m.ownerId === userId);
    if (!original) {
      res.status(404).json({ error: 'Mensagem não encontrada.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const copy: ScheduledMessage = {
      ...structuredClone(original),
      id: crypto.randomUUID(),
      ownerId: userId,
      title: `${original.title} (cópia)`.slice(0, 100),
      buttons: original.buttons.map((b) => ({ ...b, id: crypto.randomUUID() })),
      lastSentAt: undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.messages.unshift(copy);
    persistStore();
    broadcastUserState(userId);
    res.status(201).json(copy);
  });

  app.post('/api/messages/:id/send-now', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const onlyChatIds = Array.isArray(req.body?.chatIds)
        ? req.body.chatIds.filter((id: unknown): id is string => typeof id === 'string')
        : undefined;
      const result = await dispatchMessageNow(String(req.params.id), 'manual', onlyChatIds, userId);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  app.delete('/api/messages/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const idx = store.messages.findIndex((m) => m.id === req.params.id && m.ownerId === userId);
    if (idx === -1) {
      res.status(404).json({ error: 'Mensagem não encontrada.' });
      return;
    }
    const [removed] = store.messages.splice(idx, 1);
    persistStore();
    deleteMediaFileIfUnused(removed.photo);
    deleteMediaFileIfUnused(removed.video);
    deleteMediaFileIfUnused(removed.audio);
    broadcastUserState(userId);
    res.json({ ok: true });
  });

  // Delivery Logs & Retry (scoped per user)
  app.post('/api/logs/:id/retry', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userId = req.user!.id;
      const store = getStore();
      const log = store.logs.find((l) => l.id === req.params.id && l.ownerId === userId);
      if (!log) {
        res.status(404).json({ error: 'Registro não encontrado.' });
        return;
      }
      const result = await dispatchMessageNow(log.messageId, 'retry', [log.chatRecordId], userId);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  });

  app.delete('/api/logs', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    store.logs = store.logs.filter((l) => l.ownerId !== userId);
    persistStore();
    broadcastUserState(userId);
    res.json({ ok: true });
  });

  // Per-user Settings & Password Change
  app.patch('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const store = getStore();
    const current = { ...getUserSettings(store, userId) };
    if (typeof req.body?.timezone === 'string') {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: req.body.timezone });
        current.timezone = req.body.timezone;
      } catch {
        res.status(400).json({ error: 'Fuso horário inválido.' });
        return;
      }
    }
    if (typeof req.body?.schedulerEnabled === 'boolean') {
      current.schedulerEnabled = req.body.schedulerEnabled;
    }
    store.userSettings[userId] = current;
    persistStore();
    broadcastUserState(userId);
    res.json({
      settings: getPublicSettingsForUser(store, userId),
      summary: buildTodaySummary(store, userId),
    });
  });

  app.post('/api/settings/password', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const envAdmin = getEnvAdminConfig();
    if (envAdmin && user.username === envAdmin.username) {
      res.status(400).json({ error: 'A senha desta conta admin é gerenciada pelas variáveis do servidor.' });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!verifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Senha atual incorreta.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'A nova senha precisa ter pelo menos 6 caracteres.' });
      return;
    }
    const { salt, hash } = hashPassword(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    persistStore();
    revokeUserSessions(user.id, extractBearerToken(req));
    res.json({ ok: true });
  });

  // Admin-only User Management Routes
  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const store = getStore();
    res.json({
      users: getAdminUsersSummary(store),
      registrationEnabled: store.registrationEnabled,
    });
  });

  app.patch('/api/admin/settings', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const store = getStore();
    if (typeof req.body?.registrationEnabled === 'boolean') {
      store.registrationEnabled = req.body.registrationEnabled;
      persistStore();
      for (const u of store.users) {
        broadcastUserState(u.id);
      }
    }
    res.json({ registrationEnabled: store.registrationEnabled });
  });

  app.post('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
    const store = getStore();
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 60) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'user';
    const username = normalizeUsername(rawUsername);

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Usuário inválido. Use 3 a 32 caracteres (letras, números, ponto, traço ou sublinhado).',
      });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
      return;
    }
    if (store.users.some((u) => u.username === username)) {
      res.status(409).json({ error: 'Este nome de usuário já existe.' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    const created: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName: displayName || rawUsername.trim() || username,
      role,
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    store.users.push(created);
    store.userSettings[created.id] = {
      timezone: 'America/Sao_Paulo',
      schedulerEnabled: true,
    };
    persistStore();
    res.status(201).json({ users: getAdminUsersSummary(store) });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const store = getStore();
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
      target.displayName = req.body.displayName.trim().slice(0, 60);
    }
    if (typeof req.body?.active === 'boolean') {
      if (target.id === req.user!.id && !req.body.active) {
        res.status(400).json({ error: 'Você não pode pausar sua própria conta de administrador.' });
        return;
      }
      target.active = req.body.active;
      if (!target.active) {
        revokeUserSessions(target.id);
        disconnectUserSockets(target.id);
      }
    }
    if (req.body?.role === 'admin' || req.body?.role === 'user') {
      if (target.id === req.user!.id && req.body.role !== 'admin') {
        res.status(400).json({ error: 'Você não pode remover seu próprio papel de administrador.' });
        return;
      }
      target.role = req.body.role;
    }
    if (typeof req.body?.newPassword === 'string' && req.body.newPassword.trim()) {
      if (req.body.newPassword.length < 6) {
        res.status(400).json({ error: 'A nova senha precisa ter pelo menos 6 caracteres.' });
        return;
      }
      const { salt, hash } = hashPassword(req.body.newPassword);
      target.passwordSalt = salt;
      target.passwordHash = hash;
      revokeUserSessions(target.id, target.id === req.user!.id ? extractBearerToken(req) : undefined);
    }
    persistStore();
    res.json({ users: getAdminUsersSummary(store) });
  });

  app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const store = getStore();
    const idx = store.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const target = store.users[idx];
    if (target.id === req.user!.id) {
      res.status(400).json({ error: 'Você não pode excluir sua própria conta.' });
      return;
    }
    const removedMessages = store.messages.filter((m) => m.ownerId === target.id);
    store.users.splice(idx, 1);
    delete store.userSettings[target.id];
    store.bots = store.bots.filter((b) => b.ownerId !== target.id);
    store.chats = store.chats.filter((c) => c.ownerId !== target.id);
    store.messages = store.messages.filter((m) => m.ownerId !== target.id);
    store.logs = store.logs.filter((l) => l.ownerId !== target.id);
    persistStore();
    for (const msg of removedMessages) {
      deleteMediaFileIfUnused(msg.photo);
      deleteMediaFileIfUnused(msg.video);
      deleteMediaFileIfUnused(msg.audio);
    }
    revokeUserSessions(target.id);
    disconnectUserSockets(target.id);
    res.json({ users: getAdminUsersSummary(store) });
  });

  return app;
}

