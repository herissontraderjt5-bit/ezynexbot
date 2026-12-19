import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { DeliveryLog, DeliveryStatus, TodaySummary } from '../types';

interface ReportsViewProps {
  logs: DeliveryLog[];
  summary: TodaySummary;
  wsConnected: boolean;
  onRetry: (logId: string) => Promise<void>;
  onClearLogs: () => Promise<void>;
}

export function ReportsView({ logs, summary, wsConnected, onRetry, onClearLogs }: ReportsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | DeliveryStatus>('all');
  const [search, setSearch] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const filtered = logs.filter((log) => {
    if (statusFilter !== 'all' && log.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        log.messageTitle.toLowerCase().includes(q) ||
        log.chatTitle.toLowerCase().includes(q) ||
        log.botLabel.toLowerCase().includes(q) ||
        (log.errorMessage || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleRetry = async (id: string) => {
    setRetryingId(id);
    try {
      await onRetry(id);
    } finally {
      setRetryingId(null);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Data/Hora',
      'Status',
      'Mensagem',
      'Bot',
      'Chat Destino',
      'Chat ID',
      'Tipo de Midia',
      'Origem',
      'Latencia (ms)',
      'Erro',
    ];
    const escape = (val: string | number | undefined) =>
      `"${String(val ?? '').replaceAll('"', '""')}"`;

    const rows = filtered.map((l) =>
      [
        new Date(l.createdAt).toLocaleString('pt-BR'),
        l.status === 'sent' ? 'Enviado' : l.status === 'failed' ? 'Falha' : 'Enviando',
        l.messageTitle,
        `${l.botLabel} (@${l.botUsername})`,
        l.chatTitle,
        l.chatId,
        l.mediaSummary,
        l.trigger === 'schedule' ? 'Agendado' : l.trigger === 'retry' ? 'Reenvio' : 'Manual',
        l.durationMs ?? '',
        l.errorMessage ?? '',
      ]
        .map(escape)
        .join(','),
    );

    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ezynex-relatorio-${summary.dateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatDateTime = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#9D94B5] mb-1">
            {wsConnected ? 'Transmissão ao vivo ativa' : 'Reconectando fluxo em tempo real'}
          </p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F1FA]">
            Relatórios de Entrega
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="h-9 px-3.5 rounded-lg border border-[#2C2245] text-[#D6D0E8] hover:text-white hover:bg-[#141020] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => void onClearLogs()}
            disabled={logs.length === 0}
            className="h-9 px-3.5 rounded-lg border border-[#2C2245] text-[#9D94B5] hover:text-rose-400 hover:border-rose-500/40 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Limpar logs
          </button>
        </div>
      </div>

      {/* Analytics by bot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-[#0D0A14] border border-[#241C38] rounded-xl p-5">
          <h2 className="text-sm font-semibold text-[#F4F1FA] mb-1">Desempenho por conta de bot (hoje)</h2>
          <p className="text-xs text-[#9D94B5] mb-4">Comparativo de entregas concluídas e falhas reais</p>
          {summary.botBreakdown.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-[#766D91]">
              Conecte bots e execute envios para ver métricas comparativas.
            </div>
          ) : (
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.botBreakdown} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E1730" vertical={false} />
                  <XAxis dataKey="name" stroke="#766D91" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#766D91" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#120E1D',
                      borderColor: '#352854',
                      borderRadius: '8px',
                      color: '#F4F1FA',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="enviadas" name="Enviadas" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="falhas" name="Falhas" fill="#FB7185" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-[#0D0A14] border border-[#241C38] rounded-xl p-5 flex flex-col justify-between space-y-4">
          <h2 className="text-sm font-semibold text-[#F4F1FA]">Resumo do dia</h2>
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between py-2 border-b border-[#1A1429]">
              <span className="text-[#9D94B5]">Enviadas com sucesso</span>
              <span className="font-mono tabular-nums font-semibold text-emerald-400">{summary.sentToday}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#1A1429]">
              <span className="text-[#9D94B5]">Falhas de entrega</span>
              <span className="font-mono tabular-nums font-semibold text-rose-400">{summary.failedToday}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#1A1429]">
              <span className="text-[#9D94B5]">Agendas pendentes</span>
              <span className="font-mono tabular-nums font-semibold text-[#C4B5FD]">{summary.pendingToday}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#9D94B5]">Taxa de sucesso</span>
              <span className="font-mono tabular-nums font-semibold text-[#F4F1FA]">
                {summary.deliveryRate.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#766D91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por mensagem, chat, bot ou erro..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0D0A14] border border-[#241C38] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
          />
        </div>
        <div className="inline-flex items-center p-1 bg-[#0D0A14] border border-[#241C38] rounded-lg self-start">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'sent', label: 'Enviados' },
              { id: 'sending', label: 'Enviando' },
              { id: 'failed', label: 'Falhas' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                statusFilter === t.id ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Delivery Log Table */}
      <div className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#9D94B5]">
            {logs.length === 0
              ? 'Nenhum disparo registrado ainda. Os envios agendados ou manuais aparecerão aqui em tempo real.'
              : 'Nenhum registro encontrado para este filtro.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1E1730] text-left text-xs text-[#766D91]">
                  <th className="py-3 px-5 font-medium">Data / Hora</th>
                  <th className="py-3 px-4 font-medium">Mensagem</th>
                  <th className="py-3 px-4 font-medium">Destino / Bot</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Detalhes</th>
                  <th className="py-3 px-5 font-medium text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1429]">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-[#141020]/60 transition-colors">
                    <td className="py-3 px-5 font-mono text-xs tabular-nums text-[#A9A0C2] whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-3 px-4 max-w-[200px]">
                      <p className="font-medium text-[#F4F1FA] truncate">{log.messageTitle}</p>
                      <p className="text-[11px] text-[#766D91] truncate">
                        {log.mediaSummary} ·{' '}
                        {log.trigger === 'schedule' ? 'Auto' : log.trigger === 'retry' ? 'Reenvio' : 'Manual'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="text-[#D6D0E8] truncate max-w-[180px]">{log.chatTitle}</p>
                      <p className="text-[#766D91] truncate">
                        {log.botUsername ? `@${log.botUsername}` : log.botLabel}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      {log.status === 'sent' ? (
                        <span className="text-emerald-400 font-medium">Enviado</span>
                      ) : log.status === 'sending' ? (
                        <span className="text-[#C4B5FD] font-medium">Enviando...</span>
                      ) : (
                        <span className="text-rose-400 font-medium">Falhou</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs max-w-xs">
                      {log.status === 'failed' ? (
                        <span className="text-rose-300/90 break-words">{log.errorMessage || 'Erro na API'}</span>
                      ) : log.status === 'sent' ? (
                        <span className="text-[#766D91] font-mono tabular-nums">
                          ID #{log.telegramMessageId}
                          {log.durationMs !== undefined ? ` · ${log.durationMs}ms` : ''}
                        </span>
                      ) : (
                        <span className="text-[#766D91]">Processando na API...</span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right">
                      {log.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => void handleRetry(log.id)}
                          disabled={retryingId === log.id}
                          className="h-7 px-2.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${retryingId === log.id ? 'animate-spin' : ''}`} />
                          Reenviar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
