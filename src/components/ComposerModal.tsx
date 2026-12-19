import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Film,
  ImagePlus,
  Link2,
  Mic,
  Minus,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, mediaUrlWithAuth } from '../api';
import {
  DAY_LABELS,
  type AudioMode,
  type BotAccountPublic,
  type DayOfWeek,
  type InlineButton,
  type MediaAttachment,
  type ParseMode,
  type ScheduledMessage,
  type TargetChat,
} from '../types';

interface ComposerModalProps {
  open: boolean;
  editing: ScheduledMessage | null;
  bots: BotAccountPublic[];
  chats: TargetChat[];
  onClose: () => void;
  onSaved: (sendImmediately?: boolean) => Promise<void>;
  onGoToAccounts: () => void;
}

export function ComposerModal({
  open,
  editing,
  bots,
  chats,
  onClose,
  onSaved,
  onGoToAccounts,
}: ComposerModalProps) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [parseMode, setParseMode] = useState<ParseMode>('none');
  const [days, setDays] = useState<DayOfWeek[]>([1, 2, 3, 4, 5]);
  const [time, setTime] = useState('09:00');
  const [botId, setBotId] = useState<string | 'chat_default'>('chat_default');
  const [chatIds, setChatIds] = useState<string[]>([]);
  const [photo, setPhoto] = useState<MediaAttachment | null>(null);
  const [video, setVideo] = useState<MediaAttachment | null>(null);
  const [audio, setAudio] = useState<MediaAttachment | null>(null);
  const [audioMode, setAudioMode] = useState<AudioMode>('audio');
  const [buttons, setButtons] = useState<InlineButton[]>([]);
  const [disableWebPreview, setDisableWebPreview] = useState(false);
  const [active, setActive] = useState(true);

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;

  useEffect(() => {
    if (!open) return;
    const currentChats = chatsRef.current;
    setError('');
    if (editing) {
      setTitle(editing.title);
      setText(editing.text);
      setParseMode(editing.parseMode);
      setDays(editing.days);
      setTime(editing.time);
      setBotId(editing.botId);
      setChatIds(editing.chatIds.filter((id) => currentChats.some((c) => c.id === id)));
      setPhoto(editing.photo);
      setVideo(editing.video ?? null);
      setAudio(editing.audio);
      setAudioMode(editing.audio?.audioMode ?? 'audio');
      setButtons(editing.buttons.map((b) => ({ ...b })));
      setDisableWebPreview(editing.disableWebPreview);
      setActive(editing.active);
    } else {
      setTitle('');
      setText('');
      setParseMode('none');
      setDays([1, 2, 3, 4, 5]);
      setTime('09:00');
      setBotId('chat_default');
      setChatIds(currentChats.map((c) => c.id));
      setPhoto(null);
      setVideo(null);
      setAudio(null);
      setAudioMode('audio');
      setButtons([]);
      setDisableWebPreview(false);
      setActive(true);
    }
    // Only re-initialize form when modal opens or editing target changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id]);

  if (!open) return null;

  const toggleDay = (day: DayOfWeek) => {
    setDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const toggleChat = (id: string) => {
    setChatIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingPhoto(true);
    try {
      const uploaded = await api.uploadMedia(file);
      if (uploaded.kind !== 'photo') {
        setError('Selecione um arquivo de imagem válido (JPG, PNG, WEBP ou GIF).');
        return;
      }
      setPhoto(uploaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar foto.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (file.size > 50 * 1024 * 1024) {
      setError('O vídeo deve ter no máximo 50 MB (limite oficial da API do Telegram).');
      e.target.value = '';
      return;
    }
    setUploadingVideo(true);
    try {
      const uploaded = await api.uploadMedia(file);
      if (uploaded.kind !== 'video') {
        setError('Selecione um arquivo de vídeo válido (MP4, MOV, WEBM, MKV ou MPEG).');
        return;
      }
      setVideo(uploaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar vídeo.');
    } finally {
      setUploadingVideo(false);
      e.target.value = '';
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingAudio(true);
    try {
      const uploaded = await api.uploadMedia(file, audioMode);
      if (uploaded.kind !== 'audio') {
        setError('Selecione um arquivo de áudio válido (MP3, OGG, WAV, M4A ou WEBM).');
        return;
      }
      setAudio({ ...uploaded, audioMode });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar áudio.');
    } finally {
      setUploadingAudio(false);
      e.target.value = '';
    }
  };

  const addButton = () => {
    setButtons((prev) => {
      if (prev.length >= 24) return prev;
      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          text: '',
          url: 'https://',
          row: prev.length,
        },
      ];
    });
  };

  const setButtonCount = (nextCount: number) => {
    const clamped = Math.max(0, Math.min(24, Number.isFinite(nextCount) ? Math.floor(nextCount) : 0));
    setButtons((prev) => {
      if (clamped === prev.length) return prev;
      if (clamped < prev.length) return prev.slice(0, clamped);
      const next = [...prev];
      while (next.length < clamped) {
        next.push({
          id: crypto.randomUUID(),
          text: '',
          url: 'https://',
          row: next.length,
        });
      }
      return next;
    });
  };

  const applyButtonsPerRow = (perRow: 1 | 2 | 3) => {
    setButtons((prev) =>
      prev.map((btn, idx) => ({
        ...btn,
        row: Math.floor(idx / perRow),
      })),
    );
  };

  const normalizeButtonUrl = (rawUrl: string): string => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  };

  const updateButton = (id: string, patch: Partial<InlineButton>) => {
    setButtons((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const removeButton = (id: string) => {
    setButtons((prev) => prev.filter((b) => b.id !== id));
  };

  const handleSave = async (sendNowAfter: boolean) => {
    setError('');
    if (!text.trim() && !photo && !video && !audio) {
      setError('Adicione um texto, uma foto, um vídeo ou um áudio local.');
      return;
    }
    if (days.length === 0) {
      setError('Selecione pelo menos um dia da semana (Seg a Dom).');
      return;
    }
    if (chatIds.length === 0) {
      setError('Selecione pelo menos um grupo ou canal para disparo.');
      return;
    }

    const cleanedButtons: InlineButton[] = [];
    for (const btn of buttons) {
      if (!btn.text.trim() && (!btn.url.trim() || btn.url.trim() === 'https://')) continue;
      if (!btn.text.trim()) {
        setError('Preencha o texto de todos os botões de link ou apague-os na lixeira.');
        return;
      }
      const normalizedUrl = normalizeButtonUrl(btn.url);
      try {
        const parsed = new URL(normalizedUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error('invalid');
        }
        if (!parsed.hostname || !parsed.hostname.includes('.')) {
          throw new Error('invalid');
        }
      } catch {
        setError(`Link inválido no botão "${btn.text}". Exemplo: https://t.me/seucanal`);
        return;
      }
      cleanedButtons.push({ ...btn, text: btn.text.trim(), url: normalizedUrl });
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        text,
        parseMode,
        days,
        time,
        botId,
        chatIds,
        photo,
        video,
        audio: audio ? { ...audio, audioMode } : null,
        buttons: cleanedButtons,
        disableWebPreview,
        active,
      };
      let savedId = editing?.id ?? '';
      if (editing) {
        await api.updateMessage(editing.id, payload);
      } else {
        const created = (await api.createMessage(payload)) as { id: string };
        savedId = created.id;
      }
      if (sendNowAfter && savedId) {
        await api.sendMessageNow(savedId);
      }
      await onSaved(sendNowAfter);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar mensagem.');
    } finally {
      setSaving(false);
    }
  };

  // Group preview buttons by row
  const previewRows = Array.from(
    buttons
      .filter((b) => b.text.trim())
      .reduce((map, btn) => {
        const row = map.get(btn.row) ?? [];
        row.push(btn);
        map.set(btn.row, row);
        return map;
      }, new Map<number, InlineButton[]>())
      .entries(),
  )
    .sort((a, b) => a[0] - b[0])
    .map(([, row]) => row);

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="composer-title"
        className="w-full max-w-5xl bg-[#0D0A14] border border-[#2C2245] rounded-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Top bar */}
        <div className="h-14 px-6 border-b border-[#241C38] flex items-center justify-between shrink-0">
          <h2 id="composer-title" className="font-[Outfit] text-lg font-bold text-[#F4F1FA]">
            {editing ? 'Editar mensagem programada' : 'Nova mensagem programada'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="w-8 h-8 rounded-lg text-[#9D94B5] hover:text-white hover:bg-[#19132A] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content split: Editor + Live Telegram Preview */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Left editor */}
          <div className="lg:col-span-7 p-6 space-y-6 lg:border-r border-[#241C38]">
            {/* Title & Active */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
                  Título interno (identificação no painel)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Sinal da manhã / Aviso VIP"
                  maxLength={100}
                  className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
                />
              </div>
              <button
                type="button"
                onClick={() => setActive((v) => !v)}
                className={`h-10 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#8B5CF6]/15 border-[#8B5CF6]/50 text-[#D8B4FE]'
                    : 'bg-[#06050A] border-[#2C2245] text-[#9D94B5]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${active ? 'bg-emerald-400' : 'bg-[#5A5270]'}`} />
                {active ? 'Agenda ativa' : 'Agenda pausada'}
              </button>
            </div>

            {/* Text editor */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#A9A0C2]">Texto ou legenda</label>
                <div className="flex items-center gap-1 bg-[#06050A] border border-[#241C38] rounded-md p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setParseMode('none')}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      parseMode === 'none' ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5]'
                    }`}
                  >
                    Texto simples
                  </button>
                  <button
                    type="button"
                    onClick={() => setParseMode('HTML')}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      parseMode === 'HTML' ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5]'
                    }`}
                  >
                    HTML
                  </button>
                </div>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={4}
                maxLength={photo || video || audio ? 1024 : 4096}
                placeholder={
                  parseMode === 'HTML'
                    ? 'Digite a mensagem. Suporta <b>negrito</b>, <i>itálico</i> e <a href="https://...">links</a>.'
                    : 'Digite a mensagem que será enviada para seus grupos e canais...'
                }
                className="w-full p-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] resize-y"
              />
              <div className="flex items-center justify-between mt-1 text-[11px] text-[#766D91]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disableWebPreview}
                    onChange={(e) => setDisableWebPreview(e.target.checked)}
                    className="accent-[#8B5CF6]"
                  />
                  Ocultar prévia de links
                </label>
                <span className="font-mono tabular-nums">
                  {text.length}/{photo || video || audio ? 1024 : 4096}
                </span>
              </div>
            </div>

            {/* Local Media Uploads: Photo, Video & Audio */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Photo upload */}
              <div className="bg-[#06050A] border border-[#241C38] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#D6D0E8] flex items-center gap-1.5">
                    <ImagePlus className="w-3.5 h-3.5 text-[#A855F7]" />
                    Foto local
                  </span>
                  {photo && (
                    <button
                      type="button"
                      onClick={() => setPhoto(null)}
                      title="Remover foto"
                      aria-label="Remover foto"
                      className="text-[#9D94B5] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />

                {photo ? (
                  <div className="space-y-2">
                    <img
                      src={mediaUrlWithAuth(photo.url)}
                      alt={photo.originalName}
                      className="w-full h-28 object-cover rounded-lg border border-[#241C38]"
                    />
                    <p className="text-[11px] text-[#9D94B5] truncate">
                      {photo.originalName} · {formatBytes(photo.sizeBytes)}
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="w-full h-24 rounded-lg border border-dashed border-[#352854] hover:border-[#8B5CF6] text-[#9D94B5] hover:text-[#F4F1FA] text-xs flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[#A855F7]" />
                    <span>{uploadingPhoto ? 'Enviando foto...' : 'Selecionar foto do dispositivo'}</span>
                    <span className="text-[10px] text-[#766D91]">JPG, PNG, WEBP ou GIF</span>
                  </button>
                )}
              </div>

              {/* Video upload */}
              <div className="bg-[#06050A] border border-[#241C38] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#D6D0E8] flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-[#A855F7]" />
                    Vídeo local
                  </span>
                  {video && (
                    <button
                      type="button"
                      onClick={() => setVideo(null)}
                      title="Remover vídeo"
                      aria-label="Remover vídeo"
                      className="text-[#9D94B5] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/mpeg"
                  onChange={handleVideoUpload}
                  className="hidden"
                />

                {video ? (
                  <div className="space-y-2">
                    <video
                      controls
                      src={mediaUrlWithAuth(video.url)}
                      className="w-full h-28 object-cover rounded-lg border border-[#241C38] bg-black"
                    />
                    <p className="text-[11px] text-[#9D94B5] truncate">
                      {video.originalName} · {formatBytes(video.sizeBytes)}
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingVideo}
                    onClick={() => videoInputRef.current?.click()}
                    className="w-full h-24 rounded-lg border border-dashed border-[#352854] hover:border-[#8B5CF6] text-[#9D94B5] hover:text-[#F4F1FA] text-xs flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer px-2 text-center"
                  >
                    <Upload className="w-4 h-4 text-[#A855F7]" />
                    <span>{uploadingVideo ? 'Enviando vídeo...' : 'Selecionar vídeo'}</span>
                    <span className="text-[10px] text-[#766D91]">MP4, MOV, WEBM · até 50 MB</span>
                  </button>
                )}
              </div>

              {/* Audio upload */}
              <div className="bg-[#06050A] border border-[#241C38] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#D6D0E8] flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-[#A855F7]" />
                    Áudio local
                  </span>
                  {audio && (
                    <button
                      type="button"
                      onClick={() => setAudio(null)}
                      title="Remover áudio"
                      aria-label="Remover áudio"
                      className="text-[#9D94B5] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/aac,audio/webm"
                  onChange={handleAudioUpload}
                  className="hidden"
                />

                {audio ? (
                  <div className="space-y-2">
                    <audio controls src={mediaUrlWithAuth(audio.url)} className="w-full h-9" />
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#9D94B5] truncate">
                        {audio.originalName} · {formatBytes(audio.sizeBytes)}
                      </span>
                      <select
                        value={audioMode}
                        onChange={(e) => setAudioMode(e.target.value as AudioMode)}
                        className="bg-[#0D0A14] border border-[#2C2245] rounded px-1.5 py-0.5 text-[#D6D0E8] focus:outline-none"
                      >
                        <option value="audio">Arquivo áudio</option>
                        <option value="voice">Nota de voz</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingAudio}
                    onClick={() => audioInputRef.current?.click()}
                    className="w-full h-24 rounded-lg border border-dashed border-[#352854] hover:border-[#8B5CF6] text-[#9D94B5] hover:text-[#F4F1FA] text-xs flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[#A855F7]" />
                    <span>{uploadingAudio ? 'Enviando áudio...' : 'Selecionar áudio do dispositivo'}</span>
                    <span className="text-[10px] text-[#766D91]">MP3, OGG, WAV, M4A ou WEBM</span>
                  </button>
                )}
              </div>
            </div>

            {/* Dynamic Inline Buttons with quantity selector, row layout presets & individual Trash buttons */}
            <div className="space-y-3 pt-2 border-t border-[#1E1730]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#D6D0E8] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#A855F7]" />
                  Botões com link do Telegram
                </label>
                <div className="flex items-center gap-2">
                  {/* Explicit quantity stepper */}
                  <div className="inline-flex items-center h-8 rounded-lg bg-[#06050A] border border-[#2C2245] overflow-hidden">
                    <span className="px-2 text-[11px] text-[#9D94B5] border-r border-[#241C38]">Qtd</span>
                    <button
                      type="button"
                      onClick={() => setButtonCount(buttons.length - 1)}
                      disabled={buttons.length === 0}
                      aria-label="Diminuir quantidade de botões"
                      className="w-7 h-full flex items-center justify-center text-[#D6D0E8] hover:bg-[#19132A] disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={buttons.length}
                      onChange={(e) => setButtonCount(Number(e.target.value))}
                      aria-label="Quantidade de botões"
                      className="w-10 h-full bg-transparent text-center font-mono text-xs tabular-nums text-[#F4F1FA] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      onClick={() => setButtonCount(buttons.length + 1)}
                      disabled={buttons.length >= 24}
                      aria-label="Aumentar quantidade de botões"
                      className="w-7 h-full flex items-center justify-center text-[#D6D0E8] hover:bg-[#19132A] disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={addButton}
                    disabled={buttons.length >= 24}
                    className="h-8 px-2.5 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/30 text-[#D8B4FE] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar botão
                  </button>
                </div>
              </div>

              {/* Quick quantity & Telegram layout controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 text-[#9D94B5]">
                  <span>Rápido:</span>
                  {[1, 2, 3, 4, 6].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setButtonCount(qty)}
                      className={`px-2 py-0.5 rounded border cursor-pointer tabular-nums transition-colors ${
                        buttons.length === qty
                          ? 'bg-[#8B5CF6] border-[#8B5CF6] text-white font-semibold'
                          : 'bg-[#06050A] border-[#241C38] text-[#A9A0C2] hover:text-white'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>

                {buttons.length > 1 && (
                  <div className="flex items-center gap-1.5 text-[#9D94B5]">
                    <span>Organizar:</span>
                    {([1, 2, 3] as const).map((cols) => (
                      <button
                        key={cols}
                        type="button"
                        onClick={() => applyButtonsPerRow(cols)}
                        className="px-2 py-0.5 rounded bg-[#06050A] border border-[#241C38] hover:border-[#8B5CF6]/60 text-[#C4B5FD] cursor-pointer whitespace-nowrap"
                      >
                        {cols}/linha
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setButtons([])}
                      className="ml-1 text-rose-400/90 hover:text-rose-300 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Apagar todos
                    </button>
                  </div>
                )}
              </div>

              {buttons.length === 0 ? (
                <p className="text-xs text-[#766D91]">
                  Escolha a quantidade de botões acima (até 24) ou clique em "Adicionar botão" para incluir links clicáveis abaixo da mensagem.
                </p>
              ) : (
                <div className="space-y-2">
                  {buttons.map((btn, idx) => (
                    <div
                      key={btn.id}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-lg bg-[#06050A] border border-[#241C38]"
                    >
                      <span className="hidden sm:inline-block font-mono text-[11px] tabular-nums text-[#766D91] w-5 text-center shrink-0">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={btn.text}
                        onChange={(e) => updateButton(btn.id, { text: e.target.value })}
                        placeholder={`Texto do botão ${idx + 1} (ex: Acessar VIP)`}
                        maxLength={64}
                        className="h-9 px-2.5 rounded-md bg-[#0D0A14] border border-[#2C2245] text-xs text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] sm:w-44"
                      />
                      <input
                        type="text"
                        value={btn.url}
                        onChange={(e) => updateButton(btn.id, { url: e.target.value })}
                        placeholder="https://t.me/seucanal ou site.com"
                        className="h-9 px-2.5 rounded-md bg-[#0D0A14] border border-[#2C2245] text-xs text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] flex-1"
                      />
                      <div className="flex items-center gap-2">
                        <select
                          value={btn.row}
                          onChange={(e) => updateButton(btn.id, { row: Number(e.target.value) })}
                          aria-label="Linha do botão"
                          className="h-9 px-2 rounded-md bg-[#0D0A14] border border-[#2C2245] text-xs text-[#D6D0E8] focus:outline-none"
                        >
                          {Array.from({ length: Math.max(4, buttons.length) }).map((_, r) => (
                            <option key={r} value={r}>
                              Linha {r + 1}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeButton(btn.id)}
                          title="Apagar este botão"
                          aria-label={`Apagar botão ${btn.text || idx + 1}`}
                          className="w-9 h-9 rounded-md border border-[#2C2245] hover:border-rose-500/50 hover:bg-rose-500/10 text-[#9D94B5] hover:text-rose-400 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Schedule: Days of Week (SEG a DOM) + Time */}
            <div className="space-y-3 pt-2 border-t border-[#1E1730]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#A9A0C2]">
                  Dias da semana (Seg a Dom) e horário
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}
                    className="text-[#C4B5FD] hover:underline cursor-pointer"
                  >
                    Todos os dias
                  </button>
                  <span className="text-[#352854]">·</span>
                  <button
                    type="button"
                    onClick={() => setDays([1, 2, 3, 4, 5])}
                    className="text-[#C4B5FD] hover:underline cursor-pointer"
                  >
                    Seg–Sex
                  </button>
                  <span className="text-[#352854]">·</span>
                  <button
                    type="button"
                    onClick={() => setDays([0, 6])}
                    className="text-[#C4B5FD] hover:underline cursor-pointer"
                  >
                    Fim de semana
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {DAY_LABELS.map((d) => {
                  const selected = days.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => toggleDay(d.value)}
                      className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#8B5CF6] border-[#8B5CF6] text-white'
                          : 'bg-[#06050A] border-[#2C2245] text-[#9D94B5] hover:text-white'
                      }`}
                    >
                      {d.short}
                    </button>
                  );
                })}

                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  required
                  aria-label="Horário do envio"
                  className="h-9 px-3 rounded-lg bg-[#06050A] border border-[#8B5CF6]/60 text-[#F4F1FA] font-mono text-sm tabular-nums focus:outline-none focus:border-[#A855F7] ml-auto"
                />
              </div>
            </div>

            {/* Targets (Multi-bot & Mass dispatch to groups/channels) */}
            <div className="space-y-3 pt-2 border-t border-[#1E1730]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#A9A0C2]">
                  Destinos (grupos e canais) · {chatIds.length} selecionado(s)
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setChatIds(chats.map((c) => c.id))}
                    className="text-[#C4B5FD] hover:underline cursor-pointer"
                  >
                    Selecionar todos
                  </button>
                  <span className="text-[#352854]">·</span>
                  <button
                    type="button"
                    onClick={() => setChatIds([])}
                    className="text-[#9D94B5] hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#766D91] mb-1">Conta de bot para disparo</label>
                <select
                  value={botId}
                  onChange={(e) => setBotId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
                >
                  <option value="chat_default">Usar o bot padrão vinculado a cada chat (multi-contas)</option>
                  {bots.map((b) => (
                    <option key={b.id} value={b.id}>
                      Forçar: {b.label} (@{b.username})
                    </option>
                  ))}
                </select>
              </div>

              {chats.length === 0 ? (
                <div className="p-4 rounded-lg bg-[#06050A] border border-dashed border-[#352854] flex items-center justify-between gap-3">
                  <span className="text-xs text-[#9D94B5]">
                    Você ainda não adicionou nenhum grupo ou canal.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToAccounts();
                    }}
                    className="text-xs font-semibold text-[#C4B5FD] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Adicionar chats
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                  {chats.map((chat) => {
                    const selected = chatIds.includes(chat.id);
                    const linkedBot = bots.find((b) => b.id === chat.botId);
                    const typeText =
                      chat.type === 'channel' ? 'Canal' : chat.type === 'private' ? 'Privado' : 'Grupo';
                    return (
                      <button
                        key={chat.id}
                        type="button"
                        onClick={() => toggleChat(chat.id)}
                        className={`p-2.5 rounded-lg border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6]/60'
                            : 'bg-[#06050A] border-[#241C38] hover:border-[#352854]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            selected ? 'bg-[#8B5CF6] border-[#8B5CF6] text-white' : 'border-[#3D315C]'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-[#F4F1FA] truncate">
                            {chat.title}
                          </span>
                          <span className="block text-[11px] text-[#766D91] truncate">
                            {typeText} · {linkedBot ? `@${linkedBot.username}` : 'Sem bot'}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Live Telegram Preview */}
          <div className="lg:col-span-5 p-6 bg-[#07050C] flex flex-col justify-between">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-[#D6D0E8]">Prévia no Telegram</p>
                <p className="text-[11px] text-[#766D91]">
                  Visual aproximado de como a mensagem aparecerá no grupo ou canal
                </p>
              </div>

              <div className="rounded-xl bg-[#0E0B18] border border-[#241C38] p-4 space-y-2">
                <div className="max-w-full rounded-xl bg-[#1A152A] border border-[#2C2346] overflow-hidden">
                  {photo && (
                    <img
                      src={mediaUrlWithAuth(photo.url)}
                      alt="Prévia da foto"
                      className="w-full max-h-56 object-cover"
                    />
                  )}
                  {video && (
                    <video
                      controls
                      src={mediaUrlWithAuth(video.url)}
                      className="w-full max-h-56 bg-black"
                    />
                  )}
                  <div className="p-3 space-y-2">
                    {audio && (
                      <div className="bg-[#120E1E] border border-[#2C2245] rounded-lg p-2.5 space-y-1.5">
                        <p className="text-[11px] text-[#C4B5FD] font-medium truncate">
                          {audioMode === 'voice' ? 'Mensagem de voz' : audio.originalName}
                        </p>
                        <audio controls src={mediaUrlWithAuth(audio.url)} className="w-full h-8" />
                      </div>
                    )}
                    <p className="text-[13px] text-[#F1ECF9] whitespace-pre-wrap break-words leading-relaxed">
                      {text.trim() || (photo || video || audio ? '' : 'Sua mensagem aparecerá aqui...')}
                    </p>
                    <p className="text-[10px] text-[#8E84A9] text-right font-mono tabular-nums">
                      {time}
                    </p>
                  </div>
                </div>

                {/* Preview inline keyboard buttons */}
                {previewRows.length > 0 && (
                  <div className="space-y-1.5">
                    {previewRows.map((row, rIdx) => (
                      <div key={rIdx} className="flex gap-1.5">
                        {row.map((btn) => {
                          const candidateUrl = normalizeButtonUrl(btn.url);
                          let safeHref = '';
                          try {
                            const u = new URL(candidateUrl);
                            if (u.protocol === 'https:' || u.protocol === 'http:') safeHref = u.href;
                          } catch {
                            safeHref = '';
                          }
                          return safeHref ? (
                            <a
                              key={btn.id}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#231C3A] hover:bg-[#2F254E] border border-[#3B2E61] text-[#E4DCFA] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <span className="truncate">{btn.text}</span>
                              <ExternalLink className="w-3 h-3 text-[#A855F7] shrink-0" />
                            </a>
                          ) : (
                            <div
                              key={btn.id}
                              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#231C3A] border border-[#3B2E61] text-[#E4DCFA] text-xs font-medium flex items-center justify-center gap-1.5"
                            >
                              <span className="truncate">{btn.text}</span>
                              <ExternalLink className="w-3 h-3 text-[#766D91] shrink-0" />
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="text-xs text-[#9D94B5] space-y-1 pt-2 border-t border-[#1D162E]">
                <p>
                  Dias:{' '}
                  <span className="text-[#F4F1FA]">
                    {days.length > 0
                      ? DAY_LABELS.filter((d) => days.includes(d.value))
                          .map((d) => d.short)
                          .join(', ')
                      : 'Nenhum'}
                  </span>
                </p>
                <p>
                  Horário: <span className="font-mono tabular-nums text-[#C4B5FD]">{time}</span>
                </p>
                <p>
                  Alcance: <span className="font-mono tabular-nums text-[#F4F1FA]">{chatIds.length}</span>{' '}
                  chat(s)
                </p>
              </div>
            </div>

            {error && (
              <p className="mt-4 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-[#241C38] bg-[#0A0810] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-[#2C2245] text-[#D6D0E8] hover:text-white hover:bg-[#141020] text-sm font-medium cursor-pointer"
          >
            Cancelar
          </button>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              disabled={saving || uploadingPhoto || uploadingVideo || uploadingAudio}
              onClick={() => void handleSave(true)}
              className="h-10 px-4 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/45 text-[#E9D5FF] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Salvar e enviar agora
            </button>
            <button
              type="button"
              disabled={saving || uploadingPhoto || uploadingVideo || uploadingAudio}
              onClick={() => void handleSave(false)}
              className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Salvar programação'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
