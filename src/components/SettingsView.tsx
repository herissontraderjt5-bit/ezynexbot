import React, { useState } from 'react';
import { Lock, LogOut, ShieldCheck, Users } from 'lucide-react';
import { api, setSessionToken } from '../api';
import type { AppSettings, PublicUser } from '../types';

interface SettingsViewProps {
  currentUser: PublicUser;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error') => void;
  onLoggedOut: () => void;
  onGoToUsers?: () => void;
}

const TIMEZONES = [
  { value: 'America/Sao_Paulo', label: 'Brasília / São Paulo (UTC-3)' },
  { value: 'America/Manaus', label: 'Manaus (UTC-4)' },
  { value: 'America/Fortaleza', label: 'Fortaleza (UTC-3)' },
  { value: 'America/Belem', label: 'Belém (UTC-3)' },
  { value: 'America/Cuiaba', label: 'Cuiabá (UTC-4)' },
  { value: 'America/Rio_Branco', label: 'Rio Branco (UTC-5)' },
  { value: 'Europe/Lisbon', label: 'Lisboa (Portugal)' },
  { value: 'UTC', label: 'UTC (Universal)' },
];

export function SettingsView({
  currentUser,
  settings,
  onRefresh,
  onToast,
  onLoggedOut,
  onGoToUsers,
}: SettingsViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const isEnvAdmin = settings.envPasswordActive && currentUser.role === 'admin';

  const handleToggleScheduler = async () => {
    try {
      await api.updateSettings({ schedulerEnabled: !settings.schedulerEnabled });
      await onRefresh();
      onToast(
        settings.schedulerEnabled
          ? 'Agendador automático pausado.'
          : 'Agendador automático ativado.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar configuração.', 'error');
    }
  };

  const handleTimezoneChange = async (tz: string) => {
    try {
      await api.updateSettings({ timezone: tz });
      await onRefresh();
      onToast('Fuso horário atualizado.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao alterar fuso horário.', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onToast('A nova senha precisa ter pelo menos 6 caracteres.', 'error');
      return;
    }
    setSavingPass(true);
    try {
      await api.changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      onToast('Sua senha foi alterada com sucesso.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao alterar senha.', 'error');
    } finally {
      setSavingPass(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setSessionToken(null);
      onLoggedOut();
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <p className="text-xs text-[#9D94B5] mb-1">Sua conta e agenda</p>
        <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F1FA]">
          Configurações
        </h1>
      </div>

      {/* Scheduler & Timezone */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#1E1730]">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA]">Disparo automático agendado</h2>
            <p className="text-xs text-[#9D94B5] mt-0.5">
              Quando ativo, o servidor verifica sua grade de segunda a domingo e dispara no minuto exato.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleToggleScheduler()}
            className={`h-10 px-4 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              settings.schedulerEnabled
                ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-[#1A152A] border border-[#352854] text-[#D6D0E8] hover:bg-[#231B38]'
            }`}
          >
            {settings.schedulerEnabled ? 'Ativo (clique para pausar)' : 'Pausado (clique para ativar)'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <label htmlFor="tz-select" className="block text-sm font-medium text-[#F4F1FA]">
              Fuso horário da agenda
            </label>
            <p className="text-xs text-[#9D94B5] mt-0.5">
              Define a hora e o dia da semana usados para enviar as mensagens programadas da sua conta.
            </p>
          </div>
          <select
            id="tz-select"
            value={settings.timezone}
            onChange={(e) => void handleTimezoneChange(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6] sm:w-72"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Account & Password */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#F4F1FA] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#A855F7]" />
              Minha conta e senha
            </h2>
            <p className="text-xs text-[#9D94B5] mt-0.5">
              Conectado como{' '}
              <span className="font-semibold text-[#E2DCEF]">{currentUser.displayName}</span>{' '}
              <span className="font-mono text-[#C4B5FD]">@{currentUser.username}</span>{' '}
              ({currentUser.role === 'admin' ? 'Administrador' : 'Usuário'}).
            </p>
          </div>
          <div className="flex items-center gap-2 self-start flex-wrap">
            {currentUser.role === 'admin' && onGoToUsers && (
              <button
                type="button"
                onClick={onGoToUsers}
                className="h-9 px-3 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/40 text-xs font-semibold text-[#D8B4FE] hover:bg-[#8B5CF6]/25 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5" />
                Criar logins e senhas
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="h-9 px-3 rounded-lg border border-[#2C2245] text-xs text-[#D6D0E8] hover:text-white hover:bg-[#141020] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair da conta
            </button>
          </div>
        </div>

        {isEnvAdmin ? (
          <p className="text-xs text-[#A9A0C2] pt-2 border-t border-[#1E1730]">
            A senha desta conta administrativa é gerenciada pelas variáveis de ambiente{' '}
            <span className="font-mono text-[#C4B5FD]">ADMIN_USERNAME</span> e{' '}
            <span className="font-mono text-[#C4B5FD]">ADMIN_PASSCODE</span> no servidor.
          </p>
        ) : (
          <form
            onSubmit={handleChangePassword}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#1E1730]"
          >
            <div className="relative">
              <Lock className="w-4 h-4 text-[#766D91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Senha atual"
                required
                autoComplete="current-password"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
              />
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#766D91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nova senha (mín. 6)"
                minLength={6}
                required
                autoComplete="new-password"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
              />
            </div>
            <button
              type="submit"
              disabled={savingPass}
              className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              {savingPass ? 'Salvando...' : 'Trocar minha senha'}
            </button>
          </form>
        )}
      </section>

      {/* Quick setup guide */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl p-6 space-y-3">
        <h2 className="text-base font-semibold text-[#F4F1FA]">Guia rápido de configuração no Telegram</h2>
        <ol className="space-y-2.5 text-sm text-[#A9A0C2] list-decimal list-inside">
          <li>
            Abra o Telegram, busque <span className="font-mono text-[#C4B5FD]">@BotFather</span>, envie{' '}
            <span className="font-mono text-[#C4B5FD]">/newbot</span> e copie o token gerado.
          </li>
          <li>
            No EZYNEX-BOT, acesse <strong className="text-[#F4F1FA]">Contas e Chats</strong>, cole o token e clique em
            <strong className="text-[#F4F1FA]"> Conectar bot</strong>.
          </li>
          <li>
            Adicione o seu bot como <strong className="text-[#F4F1FA]">Administrador</strong> nos grupos e canais que
            receberão as mensagens (com permissão de enviar mensagens e mídias).
          </li>
          <li>
            No EZYNEX-BOT, clique em <strong className="text-[#F4F1FA]">Ler automático</strong> (ou <strong className="text-[#F4F1FA]">Ler IDs</strong> ao lado do bot) para capturar automaticamente o nome e o Chat ID de todos os grupos e canais onde o bot foi adicionado como administrador.
          </li>
        </ol>
      </section>
    </div>
  );
}
