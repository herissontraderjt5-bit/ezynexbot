import React, { useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Crown,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  Mic,
  Plus,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { api, mediaUrlWithAuth } from '../api';
import type {
  AudioMode,
  BotAccountPublic,
  BotUser,
  InlineButton,
  MediaAttachment,
  ParseMode,
} from '../types';

interface BotUsersViewProps {
  bots: BotAccountPublic[];
  botUsers: BotUser[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function BotUsersView({ bots, botUsers, onRefresh, onToast }: BotUsersViewProps) {
  const [selectedBotId, setSelectedBotId] = useState<string>(bots[0]?.id || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // PV Broadcast Composer state
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [text, setText] = useState('');
  const [parseMode, setParseMode] = useState<ParseMode>('HTML');
  const [photo, setPhoto] = useState<MediaAttachment | null>(null);
  const [video, setVideo] = useState<MediaAttachment | null>(null);
  const [audio, setAudio] = useState<MediaAttachment | null>(null);
  const [audioMode, setAudioMode] = useState<AudioMode>('audio');
  const [buttons, setButtons] = useState<InlineButton[]>([]);
  const [disableWebPreview, setDisableWebPreview] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);

  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);

  const botMap = useMemo(() => {
    const m = new Map<string, BotAccountPublic>();
    for (const b of bots) m.set(b.id, b);
    return m;
  }, [bots]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return botUsers.filter((u) => {
      if (selectedBotId !== 'all' && u.botId !== selectedBotId) return false;
      if (!q) return true;
      const fullName = `${u.firstName} ${u.lastName || ''}`.toLowerCase();
      return (
        fullName.includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        u.telegramUserId.includes(q) ||
        (u.lastMessageText || '').toLowerCase().includes(q)
      );
    });
  }, [botUsers, selectedBotId, searchQuery]);

  const allFilteredSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedIds.includes(u.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredUsers.map((u) => u.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set(selectedIds);
      for (const u of filteredUsers) merged.add(u.id);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleSync = async () => {
    const targetBotId = selectedBotId !== 'all' ? selectedBotId : bots[0]?.id;
    if (!targetBotId) {
      onToast('Conecte pelo menos um bot antes de sincronizar usuários.', 'error');
      return;
    }
    setSyncing(true);
    try {
      const res = await api.syncBotUsers(targetBotId);
      await onRefresh();
      if (res.totalDetected === 0) {
        onToast('Nenhum usuário encontrado no PV recente. Peça para enviarem /start no bot e tente novamente.', 'error');
      } else {
        onToast(
          res.syncedCount > 0
            ? `${res.syncedCount} novo(s) usuário(s) salvo(s) (${res.totalDetected} detectado(s)).`
            : `${res.totalDetected} usuário(s) atualizado(s).`,
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao sincronizar usuários do PV.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>, expectedKind: 'photo' | 'video' | 'audio') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadMedia(file, expectedKind === 'audio' ? audioMode : undefined);
      if (uploaded.kind !== expectedKind) {
        onToast('Formato de arquivo incompatível com o tipo selecionado.', 'error');
        return;
      }
      if (expectedKind === 'photo') setPhoto(uploaded);
      else if (expectedKind === 'video') setVideo(uploaded);
      else setAudio(uploaded);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar mídia.', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const addButton = () => {
    setButtons((prev) => [
      ...prev,
      { id: crypto.randomUUID(), text: '', url: 'https://', row: prev.length },
    ]);
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) {
      onToast('Selecione pelo menos um usuário para disparar no PV.', 'error');
      return;
    }
    if (!text.trim() && !photo && !video && !audio) {
      onToast('Adicione um texto, foto, vídeo ou áudio antes de enviar.', 'error');
      return;
    }
    setSending(true);
    try {
      const res = await api.broadcastBotUsers({
        botUserIds: selectedIds,
        text,
        parseMode,
        photo,
        video,
        audio: audio ? { ...audio, audioMode } : null,
        buttons,
        disableWebPreview,
      });
      await onRefresh();
      onToast(
        res.failed === 0
          ? `Disparo no PV concluído: ${res.sent}/${res.total} enviados!`
          : `Disparo no PV: ${res.sent} enviados, ${res.failed} falharam.`,
        res.failed > 0 && res.sent === 0 ? 'error' : 'success',
      );
      if (res.sent > 0) {
        setShowBroadcast(false);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao disparar no PV.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#9D94B5]">
            Captação e disparo privado
          </p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold text-[#F4F1FA] mt-1">
            Usuários do Bot (PV)
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={syncing || bots.length === 0}
            className="h-10 px-4 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/45 text-[#E9D5FF] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Sincronizando...' : 'Sincronizar usuários do PV'}
          </button>
          <button
            type="button"
            onClick={() => setShowBroadcast((v) => !v)}
            disabled={selectedIds.length === 0}
            className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Disparar no PV ({selectedIds.length})
          </button>
        </div>
      </div>

      {/* Broadcast composer */}
      {showBroadcast && (
        <form
          onSubmit={(e) => void handleSendBroadcast(e)}
          className="rounded-xl bg-[#0D0A14] border border-[#2C2245] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F4F1FA]">
                Disparo no PV para {selectedIds.length} usuário(s) selecionado(s)
              </h2>
              <p className="text-xs text-[#9D94B5]">
                Envie texto, foto, vídeo, áudio e botões diretamente no chat privado de cada usuário.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBroadcast(false)}
              className="p-1.5 rounded-lg text-[#9D94B5] hover:text-white hover:bg-[#19132A] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={parseMode}
              onChange={(e) => setParseMode(e.target.value as ParseMode)}
              className="h-9 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA]"
            >
              <option value="HTML">Formatação HTML</option>
              <option value="none">Texto puro</option>
            </select>
            <label className="inline-flex items-center gap-2 text-xs text-[#C7BEDD] cursor-pointer">
              <input
                type="checkbox"
                checked={disableWebPreview}
                onChange={(e) => setDisableWebPreview(e.target.checked)}
                className="accent-[#8B5CF6]"
              />
              Desativar prévia de links
            </label>
          </div>

          <textarea
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Digite a mensagem que será enviada no privado..."
            className="w-full p-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
          />

          {/* Media attachments */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleUpload(e, 'photo')}
            />
            <input
              ref={videoRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => void handleUpload(e, 'video')}
            />
            <input
              ref={audioRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => void handleUpload(e, 'audio')}
            />
            <button
              type="button"
              onClick={() => photoRef.current?.click()}
              disabled={uploading}
              className="h-9 px-3 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[#A855F7]" />
              {photo ? `Foto: ${photo.originalName}` : 'Anexar foto'}
            </button>
            {photo && (
              <button type="button" onClick={() => setPhoto(null)} className="text-xs text-[#F43F5E] cursor-pointer">
                Remover foto
              </button>
            )}
            <button
              type="button"
              onClick={() => videoRef.current?.click()}
              disabled={uploading}
              className="h-9 px-3 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Video className="w-3.5 h-3.5 text-[#A855F7]" />
              {video ? `Vídeo: ${video.originalName}` : 'Anexar vídeo'}
            </button>
            {video && (
              <button type="button" onClick={() => setVideo(null)} className="text-xs text-[#F43F5E] cursor-pointer">
                Remover vídeo
              </button>
            )}
            <button
              type="button"
              onClick={() => audioRef.current?.click()}
              disabled={uploading}
              className="h-9 px-3 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5 text-[#A855F7]" />
              {audio ? `Áudio: ${audio.originalName}` : 'Anexar áudio'}
            </button>
            {audio && (
              <select
                value={audioMode}
                onChange={(e) => setAudioMode(e.target.value as AudioMode)}
                className="h-9 px-2 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA]"
              >
                <option value="audio">Áudio</option>
                <option value="voice">Nota de voz</option>
              </select>
            )}
            {audio && (
              <button type="button" onClick={() => setAudio(null)} className="text-xs text-[#F43F5E] cursor-pointer">
                Remover áudio
              </button>
            )}
            <button
              type="button"
              onClick={addButton}
              className="h-9 px-3 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#A855F7]" />
              Adicionar botão URL
            </button>
          </div>

          {buttons.length > 0 && (
            <div className="space-y-2">
              {buttons.map((btn, idx) => (
                <div key={btn.id} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={btn.text}
                    onChange={(e) =>
                      setButtons((prev) => prev.map((b) => (b.id === btn.id ? { ...b, text: e.target.value } : b)))
                    }
                    placeholder={`Texto do botão ${idx + 1}`}
                    className="h-9 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                  />
                  <div className="flex items-center gap-2 flex-1">
                    <Link2 className="w-3.5 h-3.5 text-[#766D91] shrink-0" />
                    <input
                      type="text"
                      value={btn.url}
                      onChange={(e) =>
                        setButtons((prev) => prev.map((b) => (b.id === btn.id ? { ...b, url: e.target.value } : b)))
                      }
                      placeholder="https://..."
                      className="h-9 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => setButtons((prev) => prev.filter((b) => b.id !== btn.id))}
                      className="p-2 text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={sending || uploading}
              className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {sending ? 'Enviando...' : 'Enviar no PV agora'}
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="rounded-xl bg-[#0D0A14] border border-[#241C38] p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-1 gap-3 flex-col sm:flex-row">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#766D91] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nome, @username, ID ou mensagem..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <select
            value={selectedBotId}
            onChange={(e) => setSelectedBotId(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA]"
          >
            <option value="all">Todos os bots ({botUsers.length})</option>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label} (@{b.username})
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={toggleSelectAll}
          disabled={filteredUsers.length === 0}
          className="h-10 px-3.5 rounded-lg border border-[#2C2245] hover:bg-[#19132A] text-xs font-medium text-[#E4DDF5] inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
        >
          {allFilteredSelected ? (
            <CheckSquare className="w-4 h-4 text-[#A855F7]" />
          ) : (
            <Square className="w-4 h-4 text-[#766D91]" />
          )}
          {allFilteredSelected ? 'Desmarcar todos' : `Selecionar todos (${filteredUsers.length})`}
        </button>
      </div>

      {/* Users list */}
      {filteredUsers.length === 0 ? (
        <div className="rounded-xl bg-[#0D0A14] border border-[#241C38] p-10 text-center space-y-2">
          <UserCheck className="w-8 h-8 text-[#8B5CF6] mx-auto" />
          <p className="text-sm font-medium text-[#F4F1FA]">Nenhum usuário do PV registrado ainda.</p>
          <p className="text-xs text-[#9D94B5] max-w-md mx-auto">
            Clique em <strong>Sincronizar usuários do PV</strong> para capturar automaticamente o nome, foto de perfil,
            @username e ID de quem iniciou conversa com seu bot.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredUsers.map((u) => {
            const isSelected = selectedIds.includes(u.id);
            const bot = botMap.get(u.botId);
            const fullName = [u.firstName, u.lastName].filter(Boolean).join(' ');
            const initials = (u.firstName || '?').slice(0, 1).toUpperCase();
            return (
              <div
                key={u.id}
                onClick={() => toggleOne(u.id)}
                className={`rounded-xl border p-4 transition-all cursor-pointer flex gap-3.5 items-start ${
                  isSelected
                    ? 'bg-[#1A1230] border-[#8B5CF6]'
                    : 'bg-[#0D0A14] border-[#241C38] hover:border-[#3A2D5C]'
                }`}
              >
                <div className="relative shrink-0">
                  {u.photoUrl ? (
                    <img
                      src={mediaUrlWithAuth(u.photoUrl)}
                      alt={fullName}
                      className="w-12 h-12 rounded-full object-cover border border-[#352854] bg-[#161024]"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#241942] border border-[#352854] flex items-center justify-center text-sm font-bold text-[#D8B4FE]">
                      {initials}
                    </div>
                  )}
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-[#0D0A14] flex items-center justify-center ${
                      isSelected ? 'bg-[#8B5CF6]' : 'bg-[#241C38]'
                    }`}
                  >
                    {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold text-[#F4F1FA] truncate">{fullName}</p>
                    {u.isPremium && (
                      <span
                        title="Telegram Premium"
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F59E0B]/15 text-[#FBBF24] text-[10px] font-medium"
                      >
                        <Crown className="w-3 h-3" />
                        PRO
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#9D94B5] flex-wrap">
                    <span>{u.username ? `@${u.username}` : 'Sem @username'}</span>
                    <span>•</span>
                    <span className="font-mono text-[11px]">ID {u.telegramUserId}</span>
                    {u.languageCode && (
                      <>
                        <span>•</span>
                        <span className="uppercase text-[10px]">{u.languageCode}</span>
                      </>
                    )}
                  </div>
                  {u.lastMessageText && (
                    <p className="text-xs text-[#C7BEDD] bg-[#06050A] border border-[#1E1730] rounded px-2 py-1 truncate flex items-center gap-1.5">
                      <MessageSquare className="w-3 h-3 text-[#8B5CF6] shrink-0" />
                      <span className="truncate">{u.lastMessageText}</span>
                    </p>
                  )}
                  <div className="flex items-center justify-between text-[11px] text-[#7E7499] pt-1">
                    <span>{bot ? `@${bot.username}` : 'Bot'} • {u.interactionCount}x</span>
                    <span>{new Date(u.lastSeenAt).toLocaleString('pt-BR')}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
