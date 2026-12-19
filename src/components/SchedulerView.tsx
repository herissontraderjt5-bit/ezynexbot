import { useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Film,
  Image as ImageIcon,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  DAY_LABELS,
  type BotAccountPublic,
  type DayOfWeek,
  type ScheduledMessage,
  type TargetChat,
} from '../types';

interface SchedulerViewProps {
  messages: ScheduledMessage[];
  bots: BotAccountPublic[];
  chats: TargetChat[];
  onNewMessage: () => void;
  onEditMessage: (msg: ScheduledMessage) => void;
  onQuickScheduleUpdate: (id: string, patch: { time?: string; days?: DayOfWeek[]; active?: boolean }) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onSendNow: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function SchedulerView({
  messages,
  bots,
  chats,
  onNewMessage,
  onEditMessage,
  onQuickScheduleUpdate,
  onDuplicate,
  onSendNow,
  onDelete,
}: SchedulerViewProps) {
  const [search, setSearch] = useState('');
  const [dayFilter, setDayFilter] = useState<DayOfWeek | 'all'>('all');
  const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
  const [draftTime, setDraftTime] = useState('09:00');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = messages
    .filter((m) => {
      if (dayFilter !== 'all' && !m.days.includes(dayFilter)) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          m.title.toLowerCase().includes(q) ||
          m.text.toLowerCase().includes(q) ||
          m.time.includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  const saveQuickTime = async (id: string) => {
    setBusyId(id);
    try {
      await onQuickScheduleUpdate(id, { time: draftTime });
      setEditingTimeId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendNow = async (id: string) => {
    setBusyId(id);
    try {
      await onSendNow(id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#9D94B5] mb-1">Grade semanal · Seg a Dom</p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F1FA]">
            Agendador de Mensagens
          </h1>
        </div>
        <button
          type="button"
          onClick={onNewMessage}
          className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nova programação
        </button>
      </div>

      {/* Filters bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#766D91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por título, texto ou horário..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0D0A14] border border-[#241C38] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D0A14] border border-[#241C38] rounded-lg">
          <button
            type="button"
            onClick={() => setDayFilter('all')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              dayFilter === 'all' ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5] hover:text-white'
            }`}
          >
            Todos
          </button>
          {DAY_LABELS.map((d) => (
            <button
              key={d.value}
              type="button"
              onClick={() => setDayFilter(d.value)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                dayFilter === d.value ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5] hover:text-white'
              }`}
            >
              {d.short}
            </button>
          ))}
        </div>
      </div>

      {/* Schedule Table */}
      <div className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-[#9D94B5]">
              {messages.length === 0
                ? 'Nenhuma mensagem programada ainda. Crie sua primeira automação com texto, foto, áudio e botões.'
                : 'Nenhuma programação corresponde aos filtros selecionados.'}
            </p>
            {messages.length === 0 && (
              <button
                type="button"
                onClick={onNewMessage}
                className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold cursor-pointer"
              >
                Criar mensagem programada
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
                  <th className="py-3 px-4 font-medium">Dias da semana</th>
                  <th className="py-3 px-4 font-medium">Conta / Destinos</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1429]">
                {filtered.map((msg) => {
                  const isEditing = editingTimeId === msg.id;
                  const botName =
                    msg.botId === 'chat_default'
                      ? 'Bot padrão de cada chat'
                      : bots.find((b) => b.id === msg.botId)?.label || 'Bot removido';
                  const validChatsCount = msg.chatIds.filter((id) => chats.some((c) => c.id === id)).length;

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
                              onClick={() => void saveQuickTime(msg.id)}
                              disabled={busyId === msg.id}
                              aria-label="Salvar horário"
                              className="w-7 h-7 rounded bg-[#8B5CF6] text-white flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTimeId(null)}
                              aria-label="Cancelar"
                              className="w-7 h-7 rounded border border-[#2C2245] text-[#9D94B5] flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTimeId(msg.id);
                              setDraftTime(msg.time);
                            }}
                            title="Editar horário"
                            className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums text-[#F4F1FA] hover:text-[#C4B5FD] cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-[#8B5CF6]" />
                            {msg.time}
                          </button>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="flex items-center gap-1.5">
                          {msg.photo && <ImageIcon className="w-3.5 h-3.5 text-[#A855F7] shrink-0" />}
                          {msg.video && <Film className="w-3.5 h-3.5 text-[#A855F7] shrink-0" />}
                          {msg.audio && <Mic className="w-3.5 h-3.5 text-[#A855F7] shrink-0" />}
                          <p className="font-medium text-[#F4F1FA] truncate">{msg.title}</p>
                        </div>
                        <p className="text-xs text-[#766D91] truncate mt-0.5">
                          {msg.buttons.length > 0 ? `${msg.buttons.length} ${msg.buttons.length === 1 ? 'botão' : 'botões'} · ` : ''}
                          {msg.text.trim() || 'Mídia sem legenda'}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1">
                          {DAY_LABELS.map((d) => {
                            const on = msg.days.includes(d.value);
                            return (
                              <span
                                key={d.value}
                                className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${
                                  on ? 'bg-[#8B5CF6]/20 text-[#D8B4FE]' : 'text-[#4C4363]'
                                }`}
                              >
                                {d.short}
                              </span>
                            );
                          })}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <p className="text-[#D6D0E8] truncate max-w-[180px]">{botName}</p>
                        <p className="text-[#766D91] tabular-nums">{validChatsCount} grupo(s)/canal(is)</p>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <span className={msg.active ? 'text-emerald-400 font-medium' : 'text-[#766D91]'}>
                          {msg.active ? 'Ativa' : 'Pausada'}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleSendNow(msg.id)}
                            disabled={busyId === msg.id}
                            title="Disparar agora"
                            aria-label="Disparar agora"
                            className="w-8 h-8 rounded-md text-[#C4B5FD] hover:bg-[#8B5CF6]/20 flex items-center justify-center cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onQuickScheduleUpdate(msg.id, { active: !msg.active })}
                            title={msg.active ? 'Pausar agenda' : 'Ativar agenda'}
                            aria-label={msg.active ? 'Pausar agenda' : 'Ativar agenda'}
                            className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-white hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                          >
                            {msg.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDuplicate(msg.id)}
                            title="Duplicar mensagem"
                            aria-label="Duplicar mensagem"
                            className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-white hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditMessage(msg)}
                            title="Editar mensagem"
                            aria-label="Editar mensagem"
                            className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-white hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDelete(msg.id)}
                            title="Excluir programação"
                            aria-label="Excluir programação"
                            className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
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
