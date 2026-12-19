import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, mediaUrlWithAuth } from '../api';
import type {
  BotAccountPublic,
  BotWelcomeConfig,
  InlineButton,
  MediaAttachment,
} from '../types';

interface WelcomeViewProps {
  bots: BotAccountPublic[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error') => void;
  onGoToAccounts: () => void;
}

function defaultDraft(bot?: BotAccountPublic): BotWelcomeConfig {
  return {
    pvEnabled: bot?.welcomeConfig?.pvEnabled ?? false,
    pvText: bot?.welcomeConfig?.pvText ?? 'Olá {nome}! 👋 Seja bem-vindo(a)!',
    pvPhoto: bot?.welcomeConfig?.pvPhoto ?? null,
    pvButtons: bot?.welcomeConfig?.pvButtons ?? [],
    groupEnabled: bot?.welcomeConfig?.groupEnabled ?? false,
    groupText: bot?.welcomeConfig?.groupText ?? 'Bem-vindo(a) ao grupo, {nome}! 🎉',
    groupPhoto: bot?.welcomeConfig?.groupPhoto ?? null,
    groupButtons: bot?.welcomeConfig?.groupButtons ?? [],
    webhookActive: bot?.welcomeConfig?.webhookActive ?? false,
  };
}

export function WelcomeView({ bots, onRefresh, onToast, onGoToAccounts }: WelcomeViewProps) {
  const [selectedBotId, setSelectedBotId] = useState<string>(bots[0]?.id ?? '');
  const selectedBot = bots.find((b) => b.id === selectedBotId) ?? bots[0];

  const [draft, setDraft] = useState<BotWelcomeConfig>(() => defaultDraft(selectedBot));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'pv' | 'group' | null>(null);

  const pvPhotoRef = useRef<HTMLInputElement>(null);
  const groupPhotoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedBot && bots.length > 0) {
      setSelectedBotId(bots[0].id);
      return;
    }
    setDraft(defaultDraft(selectedBot));
  }, [selectedBot?.id, bots.length]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, target: 'pv' | 'group') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(target);
    try {
      const uploaded: MediaAttachment = await api.uploadMedia(file);
      if (uploaded.kind !== 'photo') {
        onToast('Envie uma imagem válida (JPG, PNG, WEBP ou GIF).', 'error');
        return;
      }
      setDraft((prev) => (target === 'pv' ? { ...prev, pvPhoto: uploaded } : { ...prev, groupPhoto: uploaded }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar imagem.', 'error');
    } finally {
      setUploading(null);
      e.target.value = '';
    }
  };

  const addButton = (target: 'pv' | 'group') => {
    setDraft((prev) => {
      const list = (target === 'pv' ? prev.pvButtons : prev.groupButtons) ?? [];
      const next: InlineButton[] = [
        ...list,
        { id: crypto.randomUUID(), text: '', url: 'https://', row: list.length },
      ];
      return target === 'pv' ? { ...prev, pvButtons: next } : { ...prev, groupButtons: next };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBot) return;
    setSaving(true);
    try {
      const res = await api.updateBotWelcome(selectedBot.id, draft);
      await onRefresh();
      if (res.webhookWarning) {
        onToast(res.webhookWarning, 'error');
      } else {
        onToast('Saudação automática salva e aplicada no bot!');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar saudação.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (bots.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#9D94B5]">Boas-vindas automáticas</p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold text-[#F4F1FA] mt-1">Saudação</h1>
        </div>
        <div className="rounded-xl bg-[#0D0A14] border border-[#241C38] p-10 text-center space-y-3">
          <Bot className="w-8 h-8 text-[#8B5CF6] mx-auto" />
          <p className="text-sm font-medium text-[#F4F1FA]">Nenhum bot conectado ainda.</p>
          <p className="text-xs text-[#9D94B5]">Conecte um bot primeiro para ativar a saudação automática.</p>
          <button
            type="button"
            onClick={onGoToAccounts}
            className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold cursor-pointer"
          >
            Ir para Contas e Chats
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#9D94B5]">Boas-vindas automáticas</p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold text-[#F4F1FA] mt-1 flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-[#A855F7]" />
            Saudação
          </h1>
          <p className="text-xs text-[#9D94B5] mt-1">
            Envie mensagem, imagem e botões na hora em que alguém iniciar o bot no PV ou entrar em um grupo. Use{' '}
            <code className="text-[#D8B4FE]">{'{nome}'}</code> ou{' '}
            <code className="text-[#D8B4FE]">{'{username}'}</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedBot?.id ?? ''}
            onChange={(e) => setSelectedBotId(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-sm text-[#F4F1FA]"
          >
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label} (@{b.username})
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={saving || uploading !== null}
            className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            Salvar saudação
          </button>
        </div>
      </div>

      {/* PV Welcome Card */}
      <section className="rounded-xl bg-[#0D0A14] border border-[#241C38] p-5 space-y-4">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA]">Saudação no Privado (PV)</h2>
            <p className="text-xs text-[#9D94B5] mt-0.5">
              Dispara automaticamente quando a pessoa clica em Começar (/start) ou envia a primeira mensagem ao bot.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-xs font-medium ${draft.pvEnabled ? 'text-emerald-400' : 'text-[#766D91]'}`}>
              {draft.pvEnabled ? 'Ativada' : 'Desativada'}
            </span>
            <input
              type="checkbox"
              checked={draft.pvEnabled}
              onChange={(e) => setDraft((p) => ({ ...p, pvEnabled: e.target.checked }))}
              className="w-5 h-5 accent-[#8B5CF6] cursor-pointer"
            />
          </div>
        </label>

        <div className="space-y-3 pt-3 border-t border-[#1D162E]">
          <textarea
            rows={4}
            value={draft.pvText}
            onChange={(e) => setDraft((p) => ({ ...p, pvText: e.target.value }))}
            placeholder="Olá {nome}! 👋 Seja bem-vindo(a)!"
            className="w-full p-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
          />

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={pvPhotoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handlePhotoUpload(e, 'pv')}
            />
            <button
              type="button"
              onClick={() => pvPhotoRef.current?.click()}
              disabled={uploading === 'pv'}
              className="h-9 px-3.5 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-[#A855F7]" />
              {uploading === 'pv'
                ? 'Enviando imagem...'
                : draft.pvPhoto
                  ? `Imagem: ${draft.pvPhoto.originalName}`
                  : 'Anexar imagem'}
            </button>
            {draft.pvPhoto && (
              <>
                <img
                  src={mediaUrlWithAuth(draft.pvPhoto.url)}
                  alt="Prévia PV"
                  className="h-10 w-10 rounded object-cover border border-[#2C2245]"
                />
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, pvPhoto: null }))}
                  className="text-xs text-[#F43F5E] cursor-pointer"
                >
                  Remover imagem
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => addButton('pv')}
              className="h-9 px-3.5 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#A855F7]" />
              Adicionar botão URL
            </button>
          </div>

          {(draft.pvButtons ?? []).map((btn, idx) => (
            <div key={btn.id} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={btn.text}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    pvButtons: (p.pvButtons ?? []).map((b) => (b.id === btn.id ? { ...b, text: e.target.value } : b)),
                  }))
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
                    setDraft((p) => ({
                      ...p,
                      pvButtons: (p.pvButtons ?? []).map((b) => (b.id === btn.id ? { ...b, url: e.target.value } : b)),
                    }))
                  }
                  placeholder="https://..."
                  className="h-9 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                />
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      pvButtons: (p.pvButtons ?? []).filter((b) => b.id !== btn.id),
                    }))
                  }
                  className="p-2 text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Group Welcome Card */}
      <section className="rounded-xl bg-[#0D0A14] border border-[#241C38] p-5 space-y-4">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA]">Saudação no Grupo</h2>
            <p className="text-xs text-[#9D94B5] mt-0.5">
              Envia boas-vindas automaticamente no grupo quando um novo membro entra.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-xs font-medium ${draft.groupEnabled ? 'text-emerald-400' : 'text-[#766D91]'}`}>
              {draft.groupEnabled ? 'Ativada' : 'Desativada'}
            </span>
            <input
              type="checkbox"
              checked={draft.groupEnabled}
              onChange={(e) => setDraft((p) => ({ ...p, groupEnabled: e.target.checked }))}
              className="w-5 h-5 accent-[#8B5CF6] cursor-pointer"
            />
          </div>
        </label>

        <div className="space-y-3 pt-3 border-t border-[#1D162E]">
          <textarea
            rows={4}
            value={draft.groupText}
            onChange={(e) => setDraft((p) => ({ ...p, groupText: e.target.value }))}
            placeholder="Bem-vindo(a) ao grupo, {nome}! 🎉"
            className="w-full p-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
          />

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={groupPhotoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handlePhotoUpload(e, 'group')}
            />
            <button
              type="button"
              onClick={() => groupPhotoRef.current?.click()}
              disabled={uploading === 'group'}
              className="h-9 px-3.5 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-[#A855F7]" />
              {uploading === 'group'
                ? 'Enviando imagem...'
                : draft.groupPhoto
                  ? `Imagem: ${draft.groupPhoto.originalName}`
                  : 'Anexar imagem'}
            </button>
            {draft.groupPhoto && (
              <>
                <img
                  src={mediaUrlWithAuth(draft.groupPhoto.url)}
                  alt="Prévia Grupo"
                  className="h-10 w-10 rounded object-cover border border-[#2C2245]"
                />
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, groupPhoto: null }))}
                  className="text-xs text-[#F43F5E] cursor-pointer"
                >
                  Remover imagem
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => addButton('group')}
              className="h-9 px-3.5 rounded-lg bg-[#161024] border border-[#2C2245] hover:border-[#8B5CF6] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#A855F7]" />
              Adicionar botão URL
            </button>
          </div>

          {(draft.groupButtons ?? []).map((btn, idx) => (
            <div key={btn.id} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={btn.text}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    groupButtons: (p.groupButtons ?? []).map((b) =>
                      b.id === btn.id ? { ...b, text: e.target.value } : b,
                    ),
                  }))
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
                    setDraft((p) => ({
                      ...p,
                      groupButtons: (p.groupButtons ?? []).map((b) =>
                        b.id === btn.id ? { ...b, url: e.target.value } : b,
                      ),
                    }))
                  }
                  placeholder="https://..."
                  className="h-9 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                />
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      groupButtons: (p.groupButtons ?? []).filter((b) => b.id !== btn.id),
                    }))
                  }
                  className="p-2 text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </form>
  );
}
