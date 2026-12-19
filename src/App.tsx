import { useCallback, useEffect, useState } from 'react';
import { Menu, Plus } from 'lucide-react';
import { api, setSessionToken, useLiveEvents } from './api';
import { AccountsChatsView } from './components/AccountsChatsView';
import { AuthGate } from './components/AuthGate';
import { BotUsersView } from './components/BotUsersView';
import { ComposerModal } from './components/ComposerModal';
import { ReportsView } from './components/ReportsView';
import { SchedulerView } from './components/SchedulerView';
import { SettingsView } from './components/SettingsView';
import { Sidebar, type NavSection } from './components/Sidebar';
import { TodayView } from './components/TodayView';
import { UsersView } from './components/UsersView';
import { WelcomeView } from './components/WelcomeView';
import type { AppStatePayload, DayOfWeek, LiveEvent, ScheduledMessage } from './types';

interface ToastState {
  id: number;
  message: string;
  kind: 'success' | 'error';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [authMeta, setAuthMeta] = useState<{
    needsAdminSetup: boolean;
    registrationEnabled: boolean;
    envAdminUsername?: string;
  }>({
    needsAdminSetup: false,
    registrationEnabled: false,
  });
  const [state, setState] = useState<AppStatePayload | null>(null);
  const [loadError, setLoadError] = useState('');
  const [httpSynced, setHttpSynced] = useState(false);

  const [section, setSection] = useState<NavSection>('today');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingMessage, setEditingMessage] = useState<ScheduledMessage | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, message, kind });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3600);
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const res = await api.authStatus();
      setAuthMeta({
        needsAdminSetup: res.needsAdminSetup,
        registrationEnabled: res.registrationEnabled,
        envAdminUsername: res.envAdminUsername,
      });
      return res;
    } catch {
      return null;
    }
  }, []);

  const loadState = useCallback(async () => {
    try {
      const data = await api.getState();
      setState(data);
      setLoadError('');
      setHttpSynced(true);
      if (data.user.role !== 'admin') {
        setSection((prev) => (prev === 'users' ? 'today' : prev));
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setSessionToken(null);
        setState(null);
        setNeedsLogin(true);
        void refreshAuthStatus();
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Não foi possível carregar os dados do painel.');
      setHttpSynced(false);
    }
  }, [refreshAuthStatus]);

  useEffect(() => {
    let active = true;
    refreshAuthStatus()
      .then((res) => {
        if (!active) return;
        if (!res || !res.authenticated) {
          setNeedsLogin(true);
        } else {
          setNeedsLogin(false);
          void loadState();
        }
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, [loadState, refreshAuthStatus]);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore network error on logout
    } finally {
      setSessionToken(null);
      setState(null);
      setSection('today');
      setComposerOpen(false);
      setEditingMessage(null);
      setNeedsLogin(true);
      void refreshAuthStatus();
    }
  }, [refreshAuthStatus]);

  const handleLiveEvent = useCallback((event: LiveEvent) => {
    if (event.type === 'state:sync') {
      setState(event.payload);
      return;
    }
    if (event.type === 'tick') {
      setState((prev) =>
        prev
          ? {
              ...prev,
              summary: event.payload.summary,
              serverNow: event.payload.serverNow,
            }
          : prev,
      );
      return;
    }
    if (event.type === 'log:upsert') {
      setState((prev) => {
        if (!prev) return prev;
        const incoming = event.payload;
        const existsIdx = prev.logs.findIndex((l) => l.id === incoming.id);
        const nextLogs =
          existsIdx >= 0
            ? prev.logs.map((l, idx) => (idx === existsIdx ? incoming : l))
            : [incoming, ...prev.logs].slice(0, 300);
        return {
          ...prev,
          logs: nextLogs,
          summary: event.summary,
          messages: event.messages,
        };
      });
    }
  }, []);

  const wsConnected = useLiveEvents(authReady && !needsLogin, handleLiveEvent);

  // Serverless fallback: when WebSocket is unavailable (e.g. Vercel), trigger scheduler tick & refresh state every 20s
  useEffect(() => {
    if (!authReady || needsLogin || wsConnected) return;
    const runFallbackTick = async () => {
      try {
        await api.cronTick();
        await loadState();
      } catch {
        // ignore transient polling errors
      }
    };
    const timer = window.setInterval(() => {
      void runFallbackTick();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [authReady, needsLogin, wsConnected, loadState]);

  const openNewComposer = () => {
    setEditingMessage(null);
    setComposerOpen(true);
  };

  const openEditComposer = (msg: ScheduledMessage) => {
    setEditingMessage(msg);
    setComposerOpen(true);
  };

  const handleQuickTimeSave = async (id: string, time: string) => {
    try {
      await api.updateSchedule(id, { time });
      await loadState();
      showToast(`Horário atualizado para ${time}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar horário.', 'error');
    }
  };

  const handleQuickScheduleUpdate = async (
    id: string,
    patch: { time?: string; days?: DayOfWeek[]; active?: boolean },
  ) => {
    try {
      await api.updateSchedule(id, patch);
      await loadState();
      showToast('Programação atualizada.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar agenda.', 'error');
    }
  };

  const handleSendNow = async (id: string) => {
    try {
      const res = await api.sendMessageNow(id);
      await loadState();
      if (res.failed > 0) {
        showToast(
          `Disparo concluído: ${res.sent} enviada(s), ${res.failed} falha(s). Veja em Relatórios.`,
          'error',
        );
      } else {
        showToast(`Disparo enviado para ${res.sent} destino(s) com sucesso.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao disparar mensagem.', 'error');
    }
  };

  const handleDuplicateMessage = async (id: string) => {
    try {
      await api.duplicateMessage(id);
      await loadState();
      showToast('Mensagem duplicada.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao duplicar mensagem.', 'error');
    }
  };

  const handleDeleteMessage = async (id: string) => {
    try {
      await api.deleteMessage(id);
      await loadState();
      showToast('Mensagem excluída.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir mensagem.', 'error');
    }
  };

  const handleRetryLog = async (logId: string) => {
    try {
      const res = await api.retryLog(logId);
      await loadState();
      showToast(
        res.failed > 0 ? 'Falha ao reenviar. Verifique o erro retornado.' : 'Reenvio concluído com sucesso.',
        res.failed > 0 ? 'error' : 'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao reenviar.', 'error');
    }
  };

  const handleClearLogs = async () => {
    try {
      await api.clearLogs();
      await loadState();
      showToast('Histórico de relatórios limpo.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao limpar logs.', 'error');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#06050A] flex items-center justify-center text-sm text-[#9D94B5]">
        Carregando EZYNEX-BOT...
      </div>
    );
  }

  if (needsLogin) {
    return (
      <AuthGate
        needsAdminSetup={authMeta.needsAdminSetup}
        registrationEnabled={authMeta.registrationEnabled}
        envAdminUsername={authMeta.envAdminUsername}
        onAuthenticated={() => {
          setNeedsLogin(false);
          setSection('today');
          void loadState();
          void refreshAuthStatus();
        }}
      />
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen bg-[#06050A] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-[#D6D0E8]">
          {loadError || 'Sincronizando com o servidor do EZYNEX-BOT...'}
        </p>
        {loadError && (
          <button
            type="button"
            onClick={() => void loadState()}
            className="h-9 px-4 rounded-lg bg-[#8B5CF6] text-white text-sm font-semibold cursor-pointer"
          >
            Tentar novamente
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#06050A] text-[#F4F1FA] flex">
      <Sidebar
        active={section}
        onChange={setSection}
        onNewMessage={openNewComposer}
        onLogout={() => void handleLogout()}
        currentUser={state.user}
        wsConnected={wsConnected || httpSynced}
        schedulerEnabled={state.settings.schedulerEnabled}
        currentTime={state.summary.currentTime}
        timezone={state.settings.timezone}
        pendingToday={state.summary.pendingToday}
        botsCount={state.bots.length}
        chatsCount={state.chats.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact mobile top bar */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-[#0A0810]/95 backdrop-blur border-b border-[#241C38] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="p-2 -ml-2 rounded-lg text-[#D6D0E8] hover:bg-[#19132A] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-[Outfit] text-base font-bold tracking-tight whitespace-nowrap">
              EZYNEX-BOT
            </span>
          </div>
          <button
            type="button"
            onClick={openNewComposer}
            className="h-8 px-3 rounded-lg bg-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova
          </button>
        </header>

        {/* Main workspace */}
        <main className="flex-1 p-5 sm:p-8 max-w-[1360px] w-full mx-auto">
          {section === 'today' && (
            <TodayView
              summary={state.summary}
              messages={state.messages}
              bots={state.bots}
              chats={state.chats}
              onNewMessage={openNewComposer}
              onEditMessage={openEditComposer}
              onQuickTimeSave={handleQuickTimeSave}
              onSendNow={handleSendNow}
              onDeleteMessage={handleDeleteMessage}
              onGoToAccounts={() => setSection('accounts')}
              onGoToReports={() => setSection('reports')}
            />
          )}

          {section === 'scheduler' && (
            <SchedulerView
              messages={state.messages}
              bots={state.bots}
              chats={state.chats}
              onNewMessage={openNewComposer}
              onEditMessage={openEditComposer}
              onQuickScheduleUpdate={handleQuickScheduleUpdate}
              onDuplicate={handleDuplicateMessage}
              onSendNow={handleSendNow}
              onDelete={handleDeleteMessage}
            />
          )}

          {section === 'accounts' && (
            <AccountsChatsView
              bots={state.bots}
              chats={state.chats}
              onRefresh={loadState}
              onToast={showToast}
            />
          )}

          {section === 'welcome' && (
            <WelcomeView
              bots={state.bots}
              onRefresh={loadState}
              onToast={showToast}
              onGoToAccounts={() => setSection('accounts')}
            />
          )}

          {section === 'pv-users' && (
            <BotUsersView
              bots={state.bots}
              botUsers={state.botUsers ?? []}
              onRefresh={loadState}
              onToast={showToast}
            />
          )}

          {section === 'reports' && (
            <ReportsView
              logs={state.logs}
              summary={state.summary}
              wsConnected={wsConnected || httpSynced}
              onRetry={handleRetryLog}
              onClearLogs={handleClearLogs}
            />
          )}

          {section === 'users' && state.user.role === 'admin' && (
            <UsersView
              currentUser={state.user}
              onToast={showToast}
              onRefreshState={loadState}
            />
          )}

          {section === 'settings' && (
            <SettingsView
              currentUser={state.user}
              settings={state.settings}
              onRefresh={loadState}
              onToast={showToast}
              onLoggedOut={() => void handleLogout()}
              onGoToUsers={state.user.role === 'admin' ? () => setSection('users') : undefined}
            />
          )}
        </main>
      </div>

      {/* Composer Modal */}
      <ComposerModal
        open={composerOpen}
        editing={editingMessage}
        bots={state.bots}
        chats={state.chats}
        onClose={() => setComposerOpen(false)}
        onSaved={async (sentNow) => {
          await loadState();
          showToast(
            sentNow
              ? 'Mensagem salva e disparada!'
              : editingMessage
                ? 'Alterações salvas.'
                : 'Mensagem programada com sucesso.',
          );
        }}
        onGoToAccounts={() => setSection('accounts')}
      />

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl border text-sm font-medium shadow-2xl ${
            toast.kind === 'error'
              ? 'bg-[#1D0F16] border-rose-500/40 text-rose-200'
              : 'bg-[#140F22] border-[#8B5CF6]/50 text-[#F4F1FA]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
