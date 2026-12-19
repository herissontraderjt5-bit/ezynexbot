import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AdminUserSummary, PublicUser, UserRole } from '../types';

interface UsersViewProps {
  currentUser: PublicUser;
  onToast: (message: string, kind?: 'success' | 'error') => void;
  onRefreshState: () => Promise<void>;
}

interface CreatedCredentialNotice {
  username: string;
  password: string;
  action: 'created' | 'reset';
}

function generateStrongPassword(length = 10): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint32Array(length);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

export function UsersView({ currentUser, onToast, onRefreshState }: UsersViewProps) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [registrationEnabled, setRegistrationEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  // Create form
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showCreatePass, setShowCreatePass] = useState(false);
  const [role, setRole] = useState<UserRole>('user');
  const [creating, setCreating] = useState(false);

  // Temporary in-memory credential banner (never persisted or returned by API)
  const [recentCredential, setRecentCredential] = useState<CreatedCredentialNotice | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Inline password reset
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      const res = await api.listUsers();
      setUsers(res.users);
      setRegistrationEnabled(res.registrationEnabled);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar usuários.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadUsers();
    return () => {
      setRecentCredential(null);
    };
  }, [loadUsers]);

  const handleGenerateCreatePassword = () => {
    setPassword(generateStrongPassword(10));
    setShowCreatePass(true);
  };

  const handleGenerateResetPassword = () => {
    setResetPassword(generateStrongPassword(10));
    setShowResetPass(true);
  };

  const handleCopyCredential = async () => {
    if (!recentCredential) return;
    const text = `Acesso EZYNEX-BOT\nUsuário: ${recentCredential.username}\nSenha: ${recentCredential.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(true);
      onToast('Usuário e senha copiados.');
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      onToast('Não foi possível copiar automaticamente. Copie o texto exibido.', 'error');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername || !password) return;
    if (password.length < 6) {
      onToast('A senha deve ter pelo menos 6 caracteres.', 'error');
      return;
    }
    setCreating(true);
    try {
      const createdPass = password;
      const res = await api.createUser({
        username: cleanUsername,
        displayName: displayName.trim() || undefined,
        password: createdPass,
        role,
      });
      setUsers(res.users);
      setRecentCredential({ username: cleanUsername, password: createdPass, action: 'created' });
      setCopiedKey(false);
      setUsername('');
      setDisplayName('');
      setPassword('');
      setShowCreatePass(false);
      setRole('user');
      onToast(`Login "${cleanUsername}" criado com sucesso.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar conta.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleRegistration = async () => {
    try {
      const res = await api.updateAdminSettings({ registrationEnabled: !registrationEnabled });
      setRegistrationEnabled(res.registrationEnabled);
      await onRefreshState();
      onToast(
        res.registrationEnabled
          ? 'Cadastro aberto ativado na tela de login.'
          : 'Cadastro aberto desativado. Somente você cria logins e senhas.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar configuração.', 'error');
    }
  };

  const handleToggleActive = async (user: AdminUserSummary) => {
    setBusyId(user.id);
    try {
      const res = await api.updateUser(user.id, { active: !user.active });
      setUsers(res.users);
      onToast(user.active ? `Conta "${user.username}" pausada.` : `Conta "${user.username}" reativada.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar conta.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleRole = async (user: AdminUserSummary) => {
    setBusyId(user.id);
    try {
      const nextRole: UserRole = user.role === 'admin' ? 'user' : 'admin';
      const res = await api.updateUser(user.id, { role: nextRole });
      setUsers(res.users);
      onToast(`Permissão de "${user.username}" alterada para ${nextRole === 'admin' ? 'Admin' : 'Usuário'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao alterar permissão.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (user: AdminUserSummary) => {
    if (resetPassword.length < 6) {
      onToast('A nova senha deve ter pelo menos 6 caracteres.', 'error');
      return;
    }
    setBusyId(user.id);
    try {
      const nextPass = resetPassword;
      const res = await api.updateUser(user.id, { newPassword: nextPass });
      setUsers(res.users);
      setRecentCredential({ username: user.username, password: nextPass, action: 'reset' });
      setCopiedKey(false);
      setResetUserId(null);
      setResetPassword('');
      setShowResetPass(false);
      onToast(`Senha de "${user.username}" redefinida.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao redefinir senha.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (user: AdminUserSummary) => {
    setBusyId(user.id);
    try {
      const res = await api.deleteUser(user.id);
      setUsers(res.users);
      if (recentCredential?.username === user.username) {
        setRecentCredential(null);
      }
      onToast(`Conta "${user.username}" removida.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao excluir conta.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#9D94B5] mb-1">Administração multi-contas</p>
          <h1 className="font-[Outfit] text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F1FA]">
            Usuários e Senhas
          </h1>
        </div>
        <div className="flex flex-col sm:items-end gap-1">
          <button
            type="button"
            onClick={() => void handleToggleRegistration()}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto ${
              registrationEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-[#141020] border-[#8B5CF6]/40 text-[#D8B4FE] hover:bg-[#1E1730]'
            }`}
          >
            {registrationEnabled ? 'Cadastro aberto: Ativo' : 'Somente admin cria contas'}
          </button>
          <span className="text-[11px] text-[#766D91]">
            {registrationEnabled
              ? 'Visitantes podem criar a própria conta no login.'
              : 'Apenas você pode criar logins e senhas.'}
          </span>
        </div>
      </div>

      {/* Temporary copy-credentials notice right after create/reset */}
      {recentCredential && (
        <section
          role="status"
          className="bg-[#120D22] border border-[#8B5CF6]/50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-[#D8B4FE]">
              {recentCredential.action === 'created'
                ? 'Novo acesso criado — copie antes de fechar este aviso'
                : 'Nova senha definida — copie antes de fechar este aviso'}
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-mono text-[#F4F1FA]">
              <span>
                <span className="text-[#9D94B5] text-xs font-sans mr-1.5">Usuário:</span>
                {recentCredential.username}
              </span>
              <span>
                <span className="text-[#9D94B5] text-xs font-sans mr-1.5">Senha:</span>
                {recentCredential.password}
              </span>
            </div>
            <p className="text-[11px] text-[#766D91]">
              Por segurança, a senha fica criptografada no servidor e não poderá ser visualizada novamente depois.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyCredential()}
              className="h-9 px-3.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey ? 'Copiado' : 'Copiar acesso'}
            </button>
            <button
              type="button"
              onClick={() => setRecentCredential(null)}
              aria-label="Fechar aviso"
              className="w-9 h-9 rounded-lg border border-[#2C2245] text-[#9D94B5] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Create new user form */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#241C38]">
          <h2 className="text-base font-semibold text-[#F4F1FA] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#A855F7]" />
            Criar login e senha
          </h2>
          <p className="text-xs text-[#9D94B5] mt-0.5">
            Defina o usuário e a senha de cada cliente. Cada conta tem seu painel isolado com bots, grupos, vídeos, áudios e agendas.
          </p>
        </div>

        <form onSubmit={handleCreate} className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end bg-[#0A0810]">
          <div className="lg:col-span-3">
            <label htmlFor="new-user-username" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
              Nome de usuário (login)
            </label>
            <input
              id="new-user-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ex: cliente1"
              autoComplete="off"
              required
              className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="new-user-name" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
              Nome (opcional)
            </label>
            <input
              id="new-user-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Nome completo"
              maxLength={60}
              className="w-full h-10 px-3 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <div className="lg:col-span-3">
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="new-user-pass" className="text-xs font-medium text-[#A9A0C2]">
                Senha de acesso
              </label>
              <button
                type="button"
                onClick={handleGenerateCreatePassword}
                className="text-[11px] font-medium text-[#C4B5FD] hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Gerar
              </button>
            </div>
            <div className="relative">
              <input
                id="new-user-pass"
                type={showCreatePass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mín. 6 caracteres"
                minLength={6}
                autoComplete="new-password"
                required
                className="w-full h-10 pl-3 pr-9 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6]"
              />
              <button
                type="button"
                onClick={() => setShowCreatePass((v) => !v)}
                aria-label={showCreatePass ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#766D91] hover:text-[#D6D0E8] cursor-pointer"
              >
                {showCreatePass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="new-user-role" className="block text-xs font-medium text-[#A9A0C2] mb-1.5">
              Perfil
            </label>
            <select
              id="new-user-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#06050A] border border-[#2C2245] text-xs text-[#F4F1FA] focus:outline-none focus:border-[#8B5CF6]"
            >
              <option value="user">Usuário</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="w-full h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {creating ? 'Criando...' : 'Criar conta'}
            </button>
          </div>
        </form>
      </section>

      {/* Users list */}
      <section className="bg-[#0D0A14] border border-[#241C38] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#241C38]">
          <h2 className="text-base font-semibold text-[#F4F1FA]">
            Contas cadastradas ({users.length})
          </h2>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#9D94B5]">Carregando usuários...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1E1730] text-left text-xs text-[#766D91]">
                  <th className="py-3 px-5 font-medium">Usuário</th>
                  <th className="py-3 px-4 font-medium">Perfil</th>
                  <th className="py-3 px-4 font-medium">Recursos</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1429]">
                {users.map((user) => {
                  const isSelf = user.id === currentUser.id;
                  const isResetting = resetUserId === user.id;
                  return (
                    <tr key={user.id} className="hover:bg-[#141020]/60 transition-colors">
                      <td className="py-3.5 px-5">
                        <p className="font-medium text-[#F4F1FA]">
                          {user.displayName} {isSelf && <span className="text-xs text-[#C4B5FD]">(você)</span>}
                        </p>
                        <p className="text-xs font-mono text-[#766D91]">@{user.username}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <span className={user.role === 'admin' ? 'text-[#C4B5FD] font-semibold' : 'text-[#A9A0C2]'}>
                          {user.role === 'admin' ? 'Admin' : 'Usuário'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#A9A0C2] font-mono tabular-nums">
                        {user.botsCount} bot(s) · {user.chatsCount} chat(s) · {user.messagesCount} agenda(s) · {user.sentToday} env. hoje
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <span className={user.active ? 'text-emerald-400 font-medium' : 'text-rose-400'}>
                          {user.active ? 'Ativa' : 'Pausada'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {isResetting ? (
                          <div className="inline-flex items-center gap-1.5">
                            <div className="relative">
                              <input
                                type={showResetPass ? 'text' : 'password'}
                                value={resetPassword}
                                onChange={(e) => setResetPassword(e.target.value)}
                                placeholder="Nova senha"
                                minLength={6}
                                className="h-8 w-36 pl-2 pr-7 rounded bg-[#06050A] border border-[#8B5CF6] text-xs text-[#F4F1FA] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowResetPass((v) => !v)}
                                aria-label={showResetPass ? 'Ocultar senha' : 'Mostrar senha'}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#766D91] hover:text-[#D6D0E8] cursor-pointer"
                              >
                                {showResetPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={handleGenerateResetPassword}
                              title="Gerar senha"
                              aria-label="Gerar nova senha"
                              className="w-7 h-7 rounded border border-[#2C2245] text-[#C4B5FD] hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === user.id}
                              onClick={() => void handleResetPassword(user)}
                              aria-label="Salvar nova senha"
                              className="w-7 h-7 rounded bg-[#8B5CF6] text-white flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetUserId(null);
                                setResetPassword('');
                                setShowResetPass(false);
                              }}
                              aria-label="Cancelar"
                              className="w-7 h-7 rounded border border-[#2C2245] text-[#9D94B5] flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setResetUserId(user.id);
                                setResetPassword('');
                                setShowResetPass(false);
                              }}
                              title="Redefinir senha"
                              aria-label="Redefinir senha"
                              className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-[#C4B5FD] hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === user.id}
                                  onClick={() => void handleToggleRole(user)}
                                  title={user.role === 'admin' ? 'Tornar usuário comum' : 'Promover a administrador'}
                                  aria-label="Alterar permissão"
                                  className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-[#C4B5FD] hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                                >
                                  <Shield className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === user.id}
                                  onClick={() => void handleToggleActive(user)}
                                  title={user.active ? 'Pausar conta' : 'Ativar conta'}
                                  aria-label={user.active ? 'Pausar conta' : 'Ativar conta'}
                                  className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-white hover:bg-[#1E1730] flex items-center justify-center cursor-pointer"
                                >
                                  {user.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === user.id}
                                  onClick={() => void handleDeleteUser(user)}
                                  title="Excluir conta e agendas"
                                  aria-label="Excluir conta"
                                  className="w-8 h-8 rounded-md text-[#9D94B5] hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
