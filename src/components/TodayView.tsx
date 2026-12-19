import { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Check,
  Clock,
  Film,
  Image as ImageIcon,
  Mic,
  Pencil,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  DAY_LABELS,
  type BotAccountPublic,
  type ScheduledMessage,
  type TargetChat,
  type TodaySummary,
} from '../types';

interface TodayViewProps {
  summary: TodaySummary;
  messages: ScheduledMessage[];
  bots: BotAccountPublic[];
  chats: TargetChat[];
  onNewMessage: () => void;
  onEditMessage: (msg: ScheduledMessage) => void;
  onQuickTimeSave: (id: string, time: string) => Promise<void>;
  onSendNow: (id: string) => Promise<void>;
  onDeleteMessage: (id: string) => Promise<void>;
  onGoToAccounts: () => void;
  onGoToReports: () => void;
}

type TodayFilter = 'all' | 'pending' | 'sent' | 'failed';

export function TodayView({
  summary,
  messages,
  bots,
  chats,
  onNewMessage,
  onEditMessage,
  onQuickTimeSave,
  onSendNow,
  onDeleteMessage,
  onGoToAccounts,
  onGoToReports,
}: TodayViewProps) {
  const [filter, setFilter] = useState<TodayFilter>('all');
  const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
  const [draftTime, setDraftTime] = useState('09:00');
  const [savingTimeId, setSavingTimeId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const todayWeekdayLabel = DAY_LABELS.find((d) => d.value === summary.weekday)?.full || '';
  const todayMessages = messages
    .filter((m) => m.active && m.days.includes(summary.weekday))
    .sort((a, b) => a.time.localeCompare(b.time));

  const filteredMessages = todayMessages.filter((m) => {
    if (filter === 'all') return true;
    if (filter === 'sent') return m.todayStatus === 'sent';
    if (filter === 'failed') return m.todayStatus === 'failed';
    return m.todayStatus === 'pending' || m.todayStatus === 'sending';
  });

  const startEditTime = (msg: ScheduledMessage) => {
    setEditingTimeId(msg.id);
    setDraftTime(msg.time);
  };

  const commitEditTime = async (id: string) => {
    setSavingTimeId(id);
    try {
      await onQuickTimeSave(id, draftTime);
      setEditingTimeId(null);
    } finally {
      setSavingTimeId(null);
    }
  };

  const handleSendNow = async (id: string) => {
    setSendingId(id);
    try {
      await onSendNow(id);
    } finally {
      setSendingId(null);
    }
  };

  const renderStatusText = (msg: ScheduledMessage) => {
    const counts = msg.todayCounts ?? { sent: 0, failed: 0, sending: 0, total: 0 };
    if (msg.todayStatus === 'sent') {
      return (
        <span className="text-emerald-400 font-medium whitespace-nowrap">
          Enviada ({counts.sent}/{counts.total})
        </span>
      );
    }
    if (msg.todayStatus === 'sending') {
      return <span className="text-[#C4B5FD] font-medium whitespace-nowrap">Enviando...</span>;
    }
    if (msg.todayStatus === 'failed') {
      return (
        <span className="text-rose-400 font-medium whitespace-nowrap">
          Falhou ({counts.failed} erro{counts.failed > 1 ? 's' : ''})
        </span>
      );
    }
    return (
      <span className="text-amber-300 font-medium whitespace-nowrap">
        Falta enviar ({counts.sent}/{counts.total})
      </span>
    );
  };

  const hasSetupGap = bots.length === 0 || chats.length === 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#9D94B5] mb-1">
            {todayWeekdayLabel} · {summary.dateKey}
          </p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F1FA]">
            Painel do Dia
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onGoToReports}
            className="h-9 px-3.5 rounded-lg border border-[#2C2245] text-[#D6D0E8] hover:text-white hover:bg-[#141020] text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Ver relatórios
          </button>
          <button
            type="button"
            onClick={onNewMessage}
            className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Programar envio
          </button>
        </div>
      </div>

      {/* Onboarding prompt if no bots or chats configured yet */}
      {hasSetupGap && (
        <div className="bg-[#0D0A14] border border-[#352854] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#F4F1FA]">
              {bots.length === 0
                ? 'Conecte seu primeiro bot do Telegram'
                : 'Adicione seus grupos ou canais de destino'}
            </h2>
            <p className="text-sm text-[#9D94B5]">
              {bots.length === 0
                ? 'Cole o token gerado pelo @BotFather em Contas e Chats para começar a automatizar disparos reais.'
                : 'Seu bot já está pronto. Agora informe os IDs ou @usernames dos grupos e canais que receberão as mensagens.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToAccounts}
            className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            {bots.length === 0 ? 'Colocar token do bot' : 'Adicionar chats'}
          </button>
        </div>
      )}

      {/* KPI Strip (Single-level elevation, tabular numerals) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#241C38] rounded-xl bg-[#0D0A14] divide-y lg:divide-y-0 lg:divide-x divide-[#241C38] overflow-hidden">
        <div className="p-5">
          <p className="text-xs text-[#9D94B5] mb-2">Enviadas hoje</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#F4F1FA]">
            {summary.sentToday}
          </p>
          <p className="text-xs text-[#766D91] mt-1">
            {summary.completedMessagesToday} de {summary.scheduledMessagesToday} agenda(s) concluídas
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#9D94B5] mb-2">Faltam hoje</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#C4B5FD]">
            {summary.pendingToday}
          </p>
          <p className="text-xs text-[#766D91] mt-1">
            {summary.totalTargetsToday} destino(s) programados
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#9D94B5] mb-2">Falhas hoje</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-rose-400">
            {summary.failedToday}
          </p>
          <p className="text-xs text-[#766D91] mt-1">
            {summary.sendingToday > 0 ? `${summary.sendingToday} enviando agora` : 'Nenhum envio travado'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#9D94B5] mb-2">Taxa de entrega</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-emerald-400">
            {summary.deliveryRate.toFixed(1)}%
          </p>
          <p className="text-xs text-[#766D91] mt-1">
            {bots.length} bot(s) · {chats.length} chat(s)
          </p>
        </div>
      </div>

      {/* Real-time delivery chart */}
      <div className="bg-[#0D0A14] border border-[#241C38] rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA]">Entregas em tempo real por hora</h2>
            <p className="text-xs text-[#9D94B5]">
              Atualização automática conforme os disparos saem pelos bots conectados
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#9D94B5]">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#8B5CF6] inline-block" /> Enviadas
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-rose-400 inline-block" /> Falhas
            </span>
          </div>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={summary.hourlySeries} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="purpleFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8B5CF6" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#8B5CF6" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="roseFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FB7185" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#FB7185" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E1730" vertical={false} />
              <XAxis
                dataKey="hour"
                stroke="#766D91"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                interval={2}
              />
              <YAxis
                stroke="#766D91"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#120E1D',
                  borderColor: '#352854',
                  borderRadius: '8px',
                  color: '#F4F1FA',
                  fontSize: '12px',
                }}
              />
              <Area
                type="monotone"
                dataKey="enviadas"
                name="Enviadas"
                stroke="#A855F7"
                strokeWidth={2}
                fill="url(#purpleFill)"
              />
              <Area
                type="monotone"
                dataKey="falhas"
                name="Falhas"
                stroke="#FB7185"
                strokeWidth={1.8}
                fill="url(#roseFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Today's scheduled messages: Sent vs Pending vs Failed */}
      <div className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#241C38] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA]">Mensagens de hoje</h2>
            <p className="text-xs text-[#9D94B5]">
              Acompanhe as enviadas e as que faltam, ou edite o horário direto na linha
            </p>
          </div>
          <div className="inline-flex items-center p-1 bg-[#06050A] border border-[#241C38] rounded-lg self-start">
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'pending', label: 'Faltam' },
                { id: 'sent', label: 'Enviadas' },
                { id: 'failed', label: 'Falhas' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-[#8B5CF6] text-white'
                    : 'text-[#9D94B5] hover:text-[#F4F1FA]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredMessages.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-[#9D94B5]">
              {todayMessages.length === 0
                ? `Nenhuma mensagem programada para ${todayWeekdayLabel}.`
                : 'Nenhuma mensagem neste filtro para hoje.'}
            </p>
            {todayMessages.length === 0 && (
              <button
                type="button"
                onClick={onNewMessage}
                className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Criar primeira programação
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1E1730] text-left text-xs text-[#766D91]">
                  <th className="py-3 px-5 font-medium">Horário</th>
                  <th className="py-3 px-4 font-medium">Mensagem</th>
                  <th className="py-3 px-4 font-medium">Mídia / Destinos</th>
                  <th className="py-3 px-4 font-medium">Status hoje</th>
                  <th className="py-3 px-5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1429]">
                {filteredMessages.map((msg) => {
                  const isEditing = editingTimeId === msg.id;
                  const mediaParts: string[] = [];
                  if (msg.photo) mediaParts.push('Foto');
                  if (msg.video) mediaParts.push('Vídeo');
                  if (msg.audio) mediaParts.push(msg.audio.audioMode === 'voice' ? 'Voz' : 'Áudio');
                  if (msg.text.trim()) mediaParts.push('Texto');
                  if (msg.buttons.length > 0) mediaParts.push(`${msg.buttons.length} ${msg.buttons.length === 1 ? 'botão' : 'botões'}`);

                  return (
                    <tr key={msg.id} className="hover:bg-[#141020]/70 transition-colors">
                      <td className="py-3.5 px-5 align-middle">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="time"
                              value={draftTime}
                              onChange={(e) => setDraftTime(e.target.value)}
                              className="h-8 px-2 rounded bg-[#06050A] border border-[#8B5CF6] text-[#F4F1FA] font-mono text-xs tabular-nums focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void commitEditTime(msg.id)}
                              disabled={savingTimeId === msg.id}
                              aria-label="Salvar horário"
                              className="w-7 h-7 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-white flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTimeId(null)}
                              aria-label="Cancelar edição"
                              className="w-7 h-7 rounded border border-[#2C2245] text-[#9D94B5] hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditTime(msg)}
                            title="Clique para editar o horário"
                            className="inline-flex items-center gap-1.5 font-mono text-sm font-medium tabular-nums text-[#F4F1FA] hover:text-[#C4B5FD] cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-[#8B5CF6]" />
                            {msg.time}
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="font-medium text-[#F4F1FA] truncate">{msg.title}</p>
                        <p className="text-xs text-[#766D91] truncate mt-0.5">
                          {msg.text.trim() || 'Envio de mídia sem legenda'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#A9A0C2]">
                        <div className="flex items-center gap-1.5">
                          {msg.photo && <ImageIcon className="w-3.5 h-3.5 text-[#A855F7]" />}
                          {msg.video && <Film className="w-3.5 h-3.5 text-[#A855F7]" />}
                          {msg.audio && <Mic className="w-3.5 h-3.5 text-[#A855F7]" />}
                          <span className="truncate">{mediaParts.join(' · ')}</span>
                        </div>
                        <p className="text-[#766D91] mt-0.5 tabular-nums">
                          {msg.chatIds.length} chat(s) selecionado(s)
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs">{renderStatusText(msg)}</td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleSendNow(msg.id)}
                            disabled={sendingId === msg.id}
                            title="Enviar agora em massa"
                            className="h-8 px-2.5 rounded-md bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/30 text-[#C4B5FD] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {sendingId === msg.id ? 'Enviando' : 'Enviar agora'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditMessage(msg)}
                            title="Editar mensagem e botões"
                            aria-label="Editar mensagem"
                            className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-white hover:bg-[#1E1730] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteMessage(msg.id)}
                            title="Excluir mensagem"
                            aria-label="Excluir mensagem"
                            className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
