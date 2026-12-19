import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Download,
  FileText,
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
  WelcomeDownloadButton,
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
    pvDownloadButtons: bot?.welcomeConfig?.pvDownloadButtons ?? [],
    groupEnabled: bot?.welcomeConfig?.groupEnabled ?? false,
    groupText: bot?.welcomeConfig?.groupText ?? 'Bem-vindo(a) ao grupo, {nome}! 🎉',
    groupPhoto: bot?.welcomeConfig?.groupPhoto ?? null,
    groupButtons: bot?.welcomeConfig?.groupButtons ?? [],
    groupDownloadButtons: bot?.welcomeConfig?.groupDownloadButtons ?? [],
    webhookActive: bot?.welcomeConfig?.webhookActive ?? false,
  };
}

export function WelcomeView({ bots, onRefresh, onToast, onGoToAccounts }: WelcomeViewProps) {
  const [selectedBotId, setSelectedBotId] = useState<string>(bots[0]?.id ?? '');
  const selectedBot = bots.find((b) => b.id === selectedBotId) ?? bots[0];

  const [draft, setDraft] = useState<BotWelcomeConfig>(() => defaultDraft(selectedBot));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'pv' | 'group' | 'dl' | null>(null);

  const pvPhotoRef = useRef<HTMLInputElement>(null);
  const groupPhotoRef = useRef<HTMLInputElement>(null);
  const dlFileRef = useRef<HTMLInputElement>(null);
  const pendingDlTarget = useRef<{ target: 'pv' | 'group'; label?: string } | null>(null);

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

  const triggerDownloadFileUpload = (target: 'pv' | 'group') => {
    pendingDlTarget.current = { target };
    dlFileRef.current?.click();
  };

  const handleDownloadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const ctx = pendingDlTarget.current;
    if (!file || !ctx) return;
    setUploading('dl');
    try {
      const uploaded = await api.uploadMedia(file);
      const item: WelcomeDownloadButton = {
        id: crypto.randomUUID().slice(0, 12),
        text: `📥 Baixar ${file.name.replace(/\.[^.]+$/, '').slice(0, 28)}`,
        file: uploaded,
      };
      setDraft((prev) => {
        const list = (ctx.target === 'pv' ? prev.pvDownloadButtons : prev.groupDownloadButtons) ?? [];
        const next = [...list, item];
        return ctx.target === 'pv' ? { ...prev, pvDownloadButtons: next } : { ...prev, groupDownloadButtons: next };
      });
      onToast(`Arquivo "${file.name}" anexado ao botão de download!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar arquivo.', 'error');
    } finally {
      setUploading(null);
      pendingDlTarget.current = null;
      e.target.value = '';
    }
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
      <input
        ref={dlFileRef}
        type="file"
        className="hidden"
        onChange={(e) => void handleDownloadFileChange(e)}
      />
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
            <button
              type="button"
              onClick={() => triggerDownloadFileUpload('pv')}
              disabled={uploading === 'dl'}
              className="h-9 px-3.5 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/45 hover:bg-[#8B5CF6]/25 text-xs text-[#E9D5FF] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#C4B5FD]" />
              {uploading === 'dl' ? 'Enviando arquivo...' : 'Adicionar botão de download'}
            </button>
          </div>

          {(draft.pvDownloadButtons ?? []).length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-medium text-[#9D94B5]">
                Botões de Download (ao clicar, o bot envia o arquivo direto no chat):
              </p>
              {(draft.pvDownloadButtons ?? []).map((dl) => (
                <div key={dl.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-lg bg-[#06050A] border border-[#2C2245]">
                  <input
                    type="text"
                    value={dl.text}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        pvDownloadButtons: (p.pvDownloadButtons ?? []).map((b) =>
                          b.id === dl.id ? { ...b, text: e.target.value } : b,
                        ),
                      }))
                    }
                    placeholder="Texto do botão de download"
                    className="h-8 px-2.5 rounded bg-[#0D0A14] border border-[#241C38] text-xs text-[#F4F1FA] flex-1"
                  />
                  <div className="flex items-center justify-between gap-2 text-xs text-[#C4B5FD] bg-[#161024] px-2.5 h-8 rounded border border-[#241C38]">
                    <span className="inline-flex items-center gap-1.5 truncate max-w-[200px]">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      {dl.file.originalName}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          pvDownloadButtons: (p.pvDownloadButtons ?? []).filter((b) => b.id !== dl.id),
                        }))
                      }
                      className="text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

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
            <button
              type="button"
              onClick={() => triggerDownloadFileUpload('group')}
              disabled={uploading === 'dl'}
              className="h-9 px-3.5 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/45 hover:bg-[#8B5CF6]/25 text-xs text-[#E9D5FF] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#C4B5FD]" />
              {uploading === 'dl' ? 'Enviando arquivo...' : 'Adicionar botão de download'}
            </button>
          </div>

          {(draft.groupDownloadButtons ?? []).length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-medium text-[#9D94B5]">
                Botões de Download (ao clicar, o bot envia o arquivo direto no grupo):
              </p>
              {(draft.groupDownloadButtons ?? []).map((dl) => (
                <div key={dl.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-lg bg-[#06050A] border border-[#2C2245]">
                  <input
                    type="text"
                    value={dl.text}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        groupDownloadButtons: (p.groupDownloadButtons ?? []).map((b) =>
                          b.id === dl.id ? { ...b, text: e.target.value } : b,
                        ),
                      }))
                    }
                    placeholder="Texto do botão de download"
                    className="h-8 px-2.5 rounded bg-[#0D0A14] border border-[#241C38] text-xs text-[#F4F1FA] flex-1"
                  />
                  <div className="flex items-center justify-between gap-2 text-xs text-[#C4B5FD] bg-[#161024] px-2.5 h-8 rounded border border-[#241C38]">
                    <span className="inline-flex items-center gap-1.5 truncate max-w-[200px]">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      {dl.file.originalName}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          groupDownloadButtons: (p.groupDownloadButtons ?? []).filter((b) => b.id !== dl.id),
                        }))
                      }
                      className="text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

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
