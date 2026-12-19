import React, { useRef, useState } from 'react';
import {
  Bot,
  Check,
  Hash,
  Image as ImageIcon,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  BotAccountPublic,
  BotWelcomeConfig,
  ChatType,
  DiscoveredChat,
  InlineButton,
  MediaAttachment,
  TargetChat,
} from '../types';

interface AccountsChatsViewProps {
  bots: BotAccountPublic[];
  chats: TargetChat[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error') => void;
}

export function AccountsChatsView({ bots, chats, onRefresh, onToast }: AccountsChatsViewProps) {
  // Bot form
  const [token, setToken] = useState('');
  const [botLabel, setBotLabel] = useState('');
  const [addingBot, setAddingBot] = useState(false);

  // Chat form
  const [showChatForm, setShowChatForm] = useState(true);
  const [chatId, setChatId] = useState('');
  const [chatTitle, setChatTitle] = useState('');
  const [chatType, setChatType] = useState<ChatType>('group');
  const [chatBotId, setChatBotId] = useState('');
  const [verifyBeforeSave, setVerifyBeforeSave] = useState(true);
  const [addingChat, setAddingChat] = useState(false);

  // Auto-discovery state
  const [discovering, setDiscovering] = useState(false);
  const [discoveryBotId, setDiscoveryBotId] = useState<string | null>(null);
  const [discoveredChats, setDiscoveredChats] = useState<DiscoveredChat[] | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [importingAll, setImportingAll] = useState(false);

  // Welcome / Saudação modal state
  const [welcomeBot, setWelcomeBot] = useState<BotAccountPublic | null>(null);
  const [welcomeDraft, setWelcomeDraft] = useState<BotWelcomeConfig>({
    pvEnabled: false,
    pvText: 'Olá {nome}! 👋 Seja bem-vindo(a)!',
    pvPhoto: null,
    pvButtons: [],
    groupEnabled: false,
    groupText: 'Bem-vindo(a) ao grupo, {nome}! 🎉',
    groupPhoto: null,
    groupButtons: [],
  });
  const [savingWelcome, setSavingWelcome] = useState(false);
  const [uploadingWelcomePhoto, setUploadingWelcomePhoto] = useState<'pv' | 'group' | null>(null);
  const pvPhotoRef = useRef<HTMLInputElement>(null);
  const groupPhotoRef = useRef<HTMLInputElement>(null);

  const openWelcomeModal = (bot: BotAccountPublic) => {
    setWelcomeBot(bot);
    setWelcomeDraft({
      pvEnabled: bot.welcomeConfig?.pvEnabled ?? false,
      pvText: bot.welcomeConfig?.pvText ?? 'Olá {nome}! 👋 Seja bem-vindo(a)!',
      pvPhoto: bot.welcomeConfig?.pvPhoto ?? null,
      pvButtons: bot.welcomeConfig?.pvButtons ?? [],
      groupEnabled: bot.welcomeConfig?.groupEnabled ?? false,
      groupText: bot.welcomeConfig?.groupText ?? 'Bem-vindo(a) ao grupo, {nome}! 🎉',
      groupPhoto: bot.welcomeConfig?.groupPhoto ?? null,
      groupButtons: bot.welcomeConfig?.groupButtons ?? [],
    });
  };

  const handleWelcomePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'pv' | 'group',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingWelcomePhoto(target);
    try {
      const uploaded: MediaAttachment = await api.uploadMedia(file);
      if (uploaded.kind !== 'photo') {
        onToast('Envie uma imagem válida (JPG, PNG, WEBP ou GIF).', 'error');
        return;
      }
      setWelcomeDraft((prev) =>
        target === 'pv' ? { ...prev, pvPhoto: uploaded } : { ...prev, groupPhoto: uploaded },
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar foto.', 'error');
    } finally {
      setUploadingWelcomePhoto(null);
      e.target.value = '';
    }
  };

  const addWelcomeButton = (target: 'pv' | 'group') => {
    setWelcomeDraft((prev) => {
      const list = (target === 'pv' ? prev.pvButtons : prev.groupButtons) ?? [];
      const next: InlineButton[] = [
        ...list,
        { id: crypto.randomUUID(), text: '', url: 'https://', row: list.length },
      ];
      return target === 'pv' ? { ...prev, pvButtons: next } : { ...prev, groupButtons: next };
    });
  };

  const handleSaveWelcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!welcomeBot) return;
    setSavingWelcome(true);
    try {
      const res = await api.updateBotWelcome(welcomeBot.id, welcomeDraft);
      await onRefresh();
      setWelcomeBot(null);
      if (res.webhookWarning) {
        onToast(res.webhookWarning, 'error');
      } else {
        onToast('Saudação automática salva e ativada no bot!');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar saudação.', 'error');
    } finally {
      setSavingWelcome(false);
    }
  };

  const [busyId, setBusyId] = useState<string | null>(null);

  const effectiveBotId = chatBotId && bots.some((b) => b.id === chatBotId) ? chatBotId : bots[0]?.id || '';

  const handleAddBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setAddingBot(true);
    try {
      const res = await api.addBot(token.trim(), botLabel.trim() || undefined);
      setToken('');
      setBotLabel('');
      await onRefresh();
      onToast(
        res.updated
          ? `Token do bot @${res.bot.username} atualizado com sucesso.`
          : `Bot @${res.bot.username} conectado e pronto para uso.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao conectar bot.', 'error');
    } finally {
      setAddingBot(false);
    }
  };

  const handleAddChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatId.trim()) return;
    if (!effectiveBotId) {
      onToast('Conecte um bot primeiro antes de adicionar grupos ou canais.', 'error');
      return;
    }
    setAddingChat(true);
    try {
      const res = await api.addChat({
        chatId: chatId.trim(),
        title: chatTitle.trim() || undefined,
        botId: effectiveBotId,
        type: chatType,
        verify: verifyBeforeSave,
      });
      setChatId('');
      setChatTitle('');
      await onRefresh();
      onToast(
        res.updated
          ? `Chat "${res.chat.title}" atualizado.`
          : `Chat "${res.chat.title}" adicionado com sucesso.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao adicionar chat.', 'error');
    } finally {
      setAddingChat(false);
    }
  };

  const handleDiscoverChats = async (targetBotId?: string) => {
    const botIdToScan = targetBotId || effectiveBotId;
    if (!botIdToScan) {
      onToast('Conecte pelo menos um bot antes de ler os chats automaticamente.', 'error');
      return;
    }
    setDiscovering(true);
    setDiscoveryBotId(botIdToScan);
    try {
      const res = await api.discoverChats(botIdToScan, false);
      setDiscoveredChats(res.discovered);
      if (res.discovered.length === 0) {
        onToast(
          'Nenhum chat novo detectado ainda. Adicione o bot como ADM no grupo/canal (ou envie uma mensagem lá) e tente novamente.',
          'error',
        );
      } else {
        const novos = res.discovered.filter((c) => !c.alreadySaved).length;
        onToast(
          novos > 0
            ? `${res.discovered.length} chat(s) encontrado(s) (${novos} novo(s)).`
            : `${res.discovered.length} chat(s) encontrado(s) (todos já adicionados).`,
        );
      }
    } catch (err) {
      setDiscoveredChats(null);
      onToast(err instanceof Error ? err.message : 'Falha ao ler chats automaticamente.', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  const handleImportSingleChat = async (item: DiscoveredChat) => {
    const targetBotId = discoveryBotId || effectiveBotId;
    if (!targetBotId) return;
    setImportingId(item.chatId);
    try {
      await api.addChat({
        chatId: item.chatId,
        title: item.title,
        botId: targetBotId,
        type: item.type,
        verify: false,
      });
      setDiscoveredChats((prev) =>
        prev ? prev.map((c) => (c.chatId === item.chatId ? { ...c, alreadySaved: true } : c)) : prev,
      );
      await onRefresh();
      onToast(`Chat "${item.title}" importado com sucesso.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao importar chat.', 'error');
    } finally {
      setImportingId(null);
    }
  };

  const handleImportAllDiscovered = async () => {
    const targetBotId = discoveryBotId || effectiveBotId;
    if (!targetBotId) return;
    setImportingAll(true);
    try {
      const res = await api.discoverChats(targetBotId, true);
      setDiscoveredChats(res.discovered);
      await onRefresh();
      onToast(
        res.importedCount > 0
          ? `${res.importedCount} grupo(s)/canal(is) importado(s) automaticamente.`
          : 'Todos os chats detectados já estavam cadastrados.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao importar chats.', 'error');
    } finally {
      setImportingAll(false);
    }
  };

  const handleVerifyBot = async (id: string) => {
    setBusyId(id);
    try {
      const bot = await api.verifyBot(id);
      await onRefresh();
      onToast(`@${bot.username} respondendo normalmente.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Falha ao testar bot.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleBot = async (bot: BotAccountPublic) => {
    setBusyId(bot.id);
    try {
      await api.updateBot(bot.id, { active: !bot.active });
      await onRefresh();
      onToast(bot.active ? `Bot @${bot.username} pausado.` : `Bot @${bot.username} ativado.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar bot.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBot = async (bot: BotAccountPublic) => {
    setBusyId(bot.id);
    try {
      await api.deleteBot(bot.id);
      await onRefresh();
      onToast(`Bot @${bot.username} removido.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao remover bot.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyChat = async (chat: TargetChat) => {
    setBusyId(chat.id);
    try {
      const updated = await api.verifyChat(chat.id);
      await onRefresh();
      onToast(`Chat "${updated.title}" verificado com sucesso.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Não foi possível validar este chat.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteChat = async (chat: TargetChat) => {
    setBusyId(chat.id);
    try {
      await api.deleteChat(chat.id);
      await onRefresh();
      onToast(`Chat "${chat.title}" removido.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao remover chat.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const formatChatType = (type: ChatType) => {
    if (type === 'channel') return 'Canal';
    if (type === 'supergroup') return 'Supergrupo';
    if (type === 'private') return 'Privado';
    return 'Grupo';
  };

  const discoveryBot = bots.find((b) => b.id === discoveryBotId) || bots[0];
  const unsavedDiscoveredCount = (discoveredChats ?? []).filter((c) => !c.alreadySaved).length;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-[#9D94B5] mb-1">Múltiplas contas e disparo em massa</p>
        <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F1FA]">
          Contas e Chats
        </h1>
      </div>

      {/* Section 1: Bot Accounts */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#241C38]">
          <h2 className="text-base font-semibold text-[#F4F1FA] flex items-center gap-2">
            <Bot className="w-4 h-4 text-[#A855F7]" />
            Contas de Bots do Telegram ({bots.length})
          </h2>
          <p className="text-xs text-[#9D94B5] mt-0.5">
            Cole o token fornecido pelo @BotFather e pronto: o EZYNEX-BOT valida automaticamente na API oficial.
          </p>
        </div>

        <form onSubmit={handleAddBot} className="p-5 border-b border-[#1E1730] bg-[#0A0810] grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-6">
            <label htmlFor="bot-token-input" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
              Token do Bot Telegram
            </label>
            <input
              id="bot-token-input"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="1234567890:AAH..."
              required
              className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] font-mono text-xs text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <div className="lg:col-span-4">
            <label htmlFor="bot-label-input" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
              Apelido da conta (opcional)
            </label>
            <input
              id="bot-label-input"
              type="text"
              value={botLabel}
              onChange={(e) => setBotLabel(e.target.value)}
              placeholder="Ex: Conta Principal VIP"
              maxLength={60}
              className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={addingBot}
              className="w-full h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {addingBot ? 'Validando...' : 'Conectar bot'}
            </button>
          </div>
        </form>

        {bots.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#9D94B5]">
            Nenhum bot conectado ainda. Cole seu token acima para começar.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1E1730] text-left text-xs text-[#766D91]">
                  <th className="py-3 px-5 font-medium">Conta</th>
                  <th className="py-3 px-4 font-medium">@Username</th>
                  <th className="py-3 px-4 font-medium">Token (protegido)</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1429]">
                {bots.map((bot) => (
                  <tr key={bot.id} className="hover:bg-[#141020]/60 transition-colors">
                    <td className="py-3.5 px-5 font-medium text-[#F4F1FA]">{bot.label}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#C4B5FD]">@{bot.username}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#766D91]">{bot.tokenMask}</td>
                    <td className="py-3.5 px-4 text-xs">
                      <span className={bot.active ? 'text-emerald-400 font-medium' : 'text-[#766D91]'}>
                        {bot.active ? 'Ativo' : 'Pausado'}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openWelcomeModal(bot)}
                          title="Configurar saudação automática quando alguém entra"
                          className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                            bot.welcomeConfig?.pvEnabled || bot.welcomeConfig?.groupEnabled
                              ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                              : 'bg-[#1E1730] hover:bg-[#2A2044] text-[#D6D0E8]'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Saudação
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDiscoverChats(bot.id)}
                          disabled={discovering}
                          title="Ler automaticamente os IDs de grupos e canais deste bot"
                          className="h-8 px-2.5 rounded-md bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/30 text-[#D8B4FE] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <Radar className={`w-3.5 h-3.5 ${discovering && discoveryBotId === bot.id ? 'animate-spin' : ''}`} />
                          Ler IDs
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleVerifyBot(bot.id)}
                          disabled={busyId === bot.id}
                          title="Testar conexão com Telegram"
                          aria-label="Testar conexão"
                          className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-[#C4B5FD] hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busyId === bot.id ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleBot(bot)}
                          title={bot.active ? 'Pausar bot' : 'Ativar bot'}
                          aria-label={bot.active ? 'Pausar bot' : 'Ativar bot'}
                          className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-white hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                        >
                          {bot.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBot(bot)}
                          title="Remover conta"
                          aria-label="Remover conta"
                          className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 2: Groups & Channels */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#241C38] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA] flex items-center gap-2">
              <Hash className="w-4 h-4 text-[#A855F7]" />
              Grupos e Canais de Destino ({chats.length})
            </h2>
            <p className="text-xs text-[#9D94B5] mt-0.5">
              Adicione seu bot como ADM no grupo ou canal e clique em Ler automático para capturar o Chat ID sozinho.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleDiscoverChats(effectiveBotId)}
              disabled={discovering || bots.length === 0}
              className="h-9 px-3.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Radar className={`w-4 h-4 ${discovering ? 'animate-spin' : ''}`} />
              {discovering ? 'Lendo chats...' : 'Ler automático'}
            </button>
            <button
              type="button"
              onClick={() => setShowChatForm((v) => !v)}
              className="h-9 px-3.5 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/45 text-[#E9D5FF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Plus className="w-4 h-4" />
              Adicionar mais chats
            </button>
          </div>
        </div>

        {/* Auto-discovery results panel */}
        {discoveredChats !== null && (
          <div className="p-5 border-b border-[#241C38] bg-[#110C1D] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F4F1FA]">
                  Leitura automática — {discoveryBot ? `@${discoveryBot.username}` : 'Bot'}
                </h3>
                <p className="text-xs text-[#9D94B5]">
                  {discoveredChats.length === 0
                    ? 'Nenhum chat detectado ainda. Adicione o bot como ADM no grupo/canal (ou envie qualquer mensagem nele) e clique em Ler novamente.'
                    : `${discoveredChats.length} chat(s) detectado(s) · ${unsavedDiscoveredCount} novo(s) para importar`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {unsavedDiscoveredCount > 0 && (
                  <button
                    type="button"
                    disabled={importingAll}
                    onClick={() => void handleImportAllDiscovered()}
                    className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {importingAll ? 'Importando...' : `Importar todos (${unsavedDiscoveredCount})`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={discovering}
                  onClick={() => void handleDiscoverChats(discoveryBot?.id)}
                  className="h-8 px-3 rounded-lg border border-[#352854] hover:bg-[#1C1430] text-[#D6D0E8] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${discovering ? 'animate-spin' : ''}`} />
                  Ler novamente
                </button>
                <button
                  type="button"
                  onClick={() => setDiscoveredChats(null)}
                  aria-label="Fechar leitura automática"
                  className="w-8 h-8 rounded-lg text-[#9D94B5] hover:text-white hover:bg-[#1C1430] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {discoveredChats.length > 0 && (
              <div className="divide-y divide-[#241C38] border border-[#241C38] rounded-lg bg-[#090710] overflow-hidden">
                {discoveredChats.map((item) => (
                  <div
                    key={item.chatId}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F4F1FA] truncate">
                        {item.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#9D94B5] mt-0.5">
                        <span className="font-mono tabular-nums text-[#C4B5FD]">{item.chatId}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatChatType(item.type)}</span>
                        {item.username && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">@{item.username}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className={item.isAdmin ? 'text-emerald-400 font-medium' : 'text-[#A9A0C2]'}>
                          {item.isAdmin
                            ? 'Bot é ADM'
                            : item.botStatus === 'member'
                              ? 'Bot é membro'
                              : 'Detectado'}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {item.alreadySaved ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                          <Check className="w-3.5 h-3.5" />
                          Já adicionado
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={importingId === item.chatId}
                          onClick={() => void handleImportSingleChat(item)}
                          className="h-8 px-3 rounded-md bg-[#8B5CF6]/20 hover:bg-[#8B5CF6]/35 border border-[#8B5CF6]/45 text-[#E9D5FF] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {importingId === item.chatId ? 'Adicionando...' : 'Adicionar'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {showChatForm && (
          <form onSubmit={handleAddChat} className="p-5 border-b border-[#1E1730] bg-[#0A0810] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-3">
                <label htmlFor="chat-id-input" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
                  Chat ID ou @username
                </label>
                <input
                  id="chat-id-input"
                  type="text"
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="-1001234567890 ou @canal"
                  required
                  className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] font-mono text-xs text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
                />
              </div>
              <div className="lg:col-span-3">
                <label htmlFor="chat-title-input" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
                  Nome do grupo/canal (opcional)
                </label>
                <input
                  id="chat-title-input"
                  type="text"
                  value={chatTitle}
                  onChange={(e) => setChatTitle(e.target.value)}
                  placeholder="Buscado automaticamente"
                  maxLength={80}
                  className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-[#A9A0C2] mb-1.5">Tipo</label>
                <select
                  value={chatType}
                  onChange={(e) => setChatType(e.target.value as ChatType)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
                >
                  <option value="group">Grupo</option>
                  <option value="supergroup">Supergrupo</option>
                  <option value="channel">Canal</option>
                  <option value="private">Privado</option>
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-[#A9A0C2] mb-1.5">Bot vinculado</label>
                <select
                  value={effectiveBotId}
                  onChange={(e) => setChatBotId(e.target.value)}
                  disabled={bots.length === 0}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6] disabled:opacity-50"
                >
                  {bots.length === 0 ? (
                    <option value="">Sem bot</option>
                  ) : (
                    bots.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="lg:col-span-2">
                <button
                  type="submit"
                  disabled={addingChat || bots.length === 0}
                  className="w-full h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  {addingChat ? 'Salvando...' : 'Adicionar chat'}
                </button>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#9D94B5] cursor-pointer">
              <input
                type="checkbox"
                checked={verifyBeforeSave}
                onChange={(e) => setVerifyBeforeSave(e.target.checked)}
                className="accent-[#8B5CF6]"
              />
              Validar nome e acesso diretamente na API do Telegram antes de salvar
            </label>
          </form>
        )}

        {chats.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#9D94B5]">
            Nenhum grupo ou canal cadastrado ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1E1730] text-left text-xs text-[#766D91]">
                  <th className="py-3 px-5 font-medium">Grupo / Canal</th>
                  <th className="py-3 px-4 font-medium">Chat ID</th>
                  <th className="py-3 px-4 font-medium">Tipo</th>
                  <th className="py-3 px-4 font-medium">Bot vinculado</th>
                  <th className="py-3 px-5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1429]">
                {chats.map((chat) => (
                  <tr key={chat.id} className="hover:bg-[#141020]/60 transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-medium text-[#F4F1FA]">{chat.title}</p>
                      {chat.username && (
                        <p className="text-xs font-mono text-[#766D91]">@{chat.username}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#C4B5FD]">
                      {chat.chatId}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#A9A0C2]">{formatChatType(chat.type)}</td>
                    <td className="py-3.5 px-4">
                      <select
                        value={chat.botId}
                        onChange={(e) => {
                          void api.updateChat(chat.id, { botId: e.target.value }).then(onRefresh);
                        }}
                        className="h-8 px-2 rounded bg-[#06050A] border border-[#241C38] text-xs text-[#D6D0E8] focus:outline-none focus:border-[#8B5CF6]"
                      >
                        {bots.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label} (@{b.username})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleVerifyChat(chat)}
                          disabled={busyId === chat.id}
                          title="Verificar acesso do bot ao chat"
                          aria-label="Verificar chat"
                          className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-[#C4B5FD] hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busyId === chat.id ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteChat(chat)}
                          title="Remover chat"
                          aria-label="Remover chat"
                          className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Welcome / Saudação Modal */}
      {welcomeBot && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveWelcome(e)}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0D0A14] border border-[#2C2245] p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-[Outfit] text-lg font-bold text-[#F4F1FA] flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#A855F7]" />
                  Saudação automática — @{welcomeBot.username}
                </h3>
                <p className="text-xs text-[#9D94B5] mt-1">
                  Use <code className="text-[#D8B4FE]">{'{nome}'}</code> ou{' '}
                  <code className="text-[#D8B4FE]">{'{username}'}</code> para personalizar a mensagem automaticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWelcomeBot(null)}
                className="p-1.5 rounded-lg text-[#9D94B5] hover:text-white hover:bg-[#19132A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* PV Welcome */}
            <div className="rounded-xl bg-[#06050A] border border-[#241C38] p-4 space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-semibold text-[#F4F1FA]">Saudação no Privado (PV)</span>
                  <p className="text-xs text-[#9D94B5]">
                    Dispara na hora quando alguém clica em Começar (/start) ou chama o bot no PV.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={welcomeDraft.pvEnabled}
                  onChange={(e) => setWelcomeDraft((p) => ({ ...p, pvEnabled: e.target.checked }))}
                  className="w-4 h-4 accent-[#8B5CF6]"
                />
              </label>

              {welcomeDraft.pvEnabled && (
                <div className="space-y-3 pt-2 border-t border-[#1D162E]">
                  <textarea
                    rows={3}
                    value={welcomeDraft.pvText}
                    onChange={(e) => setWelcomeDraft((p) => ({ ...p, pvText: e.target.value }))}
                    placeholder="Olá {nome}! 👋 Seja bem-vindo(a)!"
                    className="w-full p-3 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-sm text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={pvPhotoRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleWelcomePhotoUpload(e, 'pv')}
                    />
                    <button
                      type="button"
                      onClick={() => pvPhotoRef.current?.click()}
                      disabled={uploadingWelcomePhoto === 'pv'}
                      className="h-8 px-3 rounded-lg bg-[#161024] border border-[#2C2245] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[#A855F7]" />
                      {welcomeDraft.pvPhoto ? `Foto: ${welcomeDraft.pvPhoto.originalName}` : 'Anexar foto'}
                    </button>
                    {welcomeDraft.pvPhoto && (
                      <button
                        type="button"
                        onClick={() => setWelcomeDraft((p) => ({ ...p, pvPhoto: null }))}
                        className="text-xs text-[#F43F5E] cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => addWelcomeButton('pv')}
                      className="h-8 px-3 rounded-lg bg-[#161024] border border-[#2C2245] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#A855F7]" />
                      Adicionar botão
                    </button>
                  </div>
                  {(welcomeDraft.pvButtons ?? []).map((btn, idx) => (
                    <div key={btn.id} className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={btn.text}
                        onChange={(e) =>
                          setWelcomeDraft((p) => ({
                            ...p,
                            pvButtons: (p.pvButtons ?? []).map((b) =>
                              b.id === btn.id ? { ...b, text: e.target.value } : b,
                            ),
                          }))
                        }
                        placeholder={`Texto do botão ${idx + 1}`}
                        className="h-8 px-2.5 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                      />
                      <div className="flex items-center gap-1.5 flex-1">
                        <Link2 className="w-3.5 h-3.5 text-[#766D91]" />
                        <input
                          type="text"
                          value={btn.url}
                          onChange={(e) =>
                            setWelcomeDraft((p) => ({
                              ...p,
                              pvButtons: (p.pvButtons ?? []).map((b) =>
                                b.id === btn.id ? { ...b, url: e.target.value } : b,
                              ),
                            }))
                          }
                          placeholder="https://..."
                          className="h-8 px-2.5 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setWelcomeDraft((p) => ({
                              ...p,
                              pvButtons: (p.pvButtons ?? []).filter((b) => b.id !== btn.id),
                            }))
                          }
                          className="p-1.5 text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Group Welcome */}
            <div className="rounded-xl bg-[#06050A] border border-[#241C38] p-4 space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-semibold text-[#F4F1FA]">Saudação no Grupo</span>
                  <p className="text-xs text-[#9D94B5]">
                    Envia boas-vindas automaticamente no grupo quando um novo membro entra.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={welcomeDraft.groupEnabled}
                  onChange={(e) => setWelcomeDraft((p) => ({ ...p, groupEnabled: e.target.checked }))}
                  className="w-4 h-4 accent-[#8B5CF6]"
                />
              </label>

              {welcomeDraft.groupEnabled && (
                <div className="space-y-3 pt-2 border-t border-[#1D162E]">
                  <textarea
                    rows={3}
                    value={welcomeDraft.groupText}
                    onChange={(e) => setWelcomeDraft((p) => ({ ...p, groupText: e.target.value }))}
                    placeholder="Bem-vindo(a) ao grupo, {nome}! 🎉"
                    className="w-full p-3 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-sm text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={groupPhotoRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleWelcomePhotoUpload(e, 'group')}
                    />
                    <button
                      type="button"
                      onClick={() => groupPhotoRef.current?.click()}
                      disabled={uploadingWelcomePhoto === 'group'}
                      className="h-8 px-3 rounded-lg bg-[#161024] border border-[#2C2245] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[#A855F7]" />
                      {welcomeDraft.groupPhoto ? `Foto: ${welcomeDraft.groupPhoto.originalName}` : 'Anexar foto'}
                    </button>
                    {welcomeDraft.groupPhoto && (
                      <button
                        type="button"
                        onClick={() => setWelcomeDraft((p) => ({ ...p, groupPhoto: null }))}
                        className="text-xs text-[#F43F5E] cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => addWelcomeButton('group')}
                      className="h-8 px-3 rounded-lg bg-[#161024] border border-[#2C2245] text-xs text-[#E4DDF5] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#A855F7]" />
                      Adicionar botão
                    </button>
                  </div>
                  {(welcomeDraft.groupButtons ?? []).map((btn, idx) => (
                    <div key={btn.id} className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={btn.text}
                        onChange={(e) =>
                          setWelcomeDraft((p) => ({
                            ...p,
                            groupButtons: (p.groupButtons ?? []).map((b) =>
                              b.id === btn.id ? { ...b, text: e.target.value } : b,
                            ),
                          }))
                        }
                        placeholder={`Texto do botão ${idx + 1}`}
                        className="h-8 px-2.5 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                      />
                      <div className="flex items-center gap-1.5 flex-1">
                        <Link2 className="w-3.5 h-3.5 text-[#766D91]" />
                        <input
                          type="text"
                          value={btn.url}
                          onChange={(e) =>
                            setWelcomeDraft((p) => ({
                              ...p,
                              groupButtons: (p.groupButtons ?? []).map((b) =>
                                b.id === btn.id ? { ...b, url: e.target.value } : b,
                              ),
                            }))
                          }
                          placeholder="https://..."
                          className="h-8 px-2.5 rounded-lg bg-[#0D0A14] border border-[#2C2245] text-xs text-[#F4F1FA] flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setWelcomeDraft((p) => ({
                              ...p,
                              groupButtons: (p.groupButtons ?? []).filter((b) => b.id !== btn.id),
                            }))
                          }
                          className="p-1.5 text-[#9D94B5] hover:text-[#F43F5E] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWelcomeBot(null)}
                className="h-10 px-4 rounded-lg border border-[#2C2245] text-sm text-[#D6D0E8] hover:bg-[#19132A] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingWelcome || uploadingWelcomePhoto !== null}
                className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {savingWelcome && <Loader2 className="w-4 h-4 animate-spin" />}
                Salvar saudação
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
