import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import { api, setSessionToken } from '../api';

interface AuthGateProps {
  needsAdminSetup: boolean;
  registrationEnabled: boolean;
  envAdminUsername?: string;
  onAuthenticated: () => void;
}

export function AuthGate({
  needsAdminSetup,
  registrationEnabled,
  envAdminUsername,
  onAuthenticated,
}: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState(needsAdminSetup ? 'professor' : envAdminUsername || '');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (needsAdminSetup || mode === 'register') {
      if (password.length < 6) {
        setError('A senha precisa ter pelo menos 6 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As senhas digitadas não conferem.');
        return;
      }
    }

    setLoading(true);
    try {
      if (needsAdminSetup) {
        const { token } = await api.setupAdmin({
          username: username.trim(),
          displayName: displayName.trim() || undefined,
          password,
        });
        setSessionToken(token);
      } else if (mode === 'register') {
        const { token } = await api.register({
          username: username.trim(),
          displayName: displayName.trim() || undefined,
          password,
        });
        setSessionToken(token);
      } else {
        const { token } = await api.login(username.trim(), password);
        setSessionToken(token);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao autenticar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#06050A] flex items-center justify-center p-5 relative overflow-hidden">
      {/* Subtle purple ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(139,92,246,0.16),transparent_55%)]"
      />

      <div className="relative w-full max-w-md bg-[#0D0A14] border border-[#241C38] rounded-2xl p-7 sm:p-8 shadow-2xl">
        {/* Brand lockup */}
        <div className="flex items-center gap-3 mb-6">
          <svg width="36" height="36" viewBox="0 0 28 28" fill="none" aria-hidden="true" className="shrink-0">
            <rect width="28" height="28" rx="8" fill="#1A1230" />
            <rect x="0.5" y="0.5" width="27" height="27" rx="7.5" stroke="#8B5CF6" strokeOpacity="0.55" />
            <path
              d="M7.5 13.7L19.8 8.6L16.5 20.1L12.7 15.8L7.5 13.7Z"
              stroke="#C4B5FD"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M12.7 15.8L19.8 8.6" stroke="#A855F7" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div>
            <h1 className="font-[Outfit] text-xl font-bold tracking-tight text-[#F4F1FA]">
              EZYNEX-BOT
            </h1>
            <p className="text-xs text-[#9D94B5]">
              {needsAdminSetup
                ? 'Configuração inicial da conta administradora'
                : 'Painel de automação para Telegram'}
            </p>
          </div>
        </div>

        {needsAdminSetup ? (
          <div className="mb-5 p-3.5 rounded-xl bg-[#8B5CF6]/10 border border-[#8B5CF6]/30 text-xs text-[#D8B4FE] flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#A855F7] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Primeiro acesso detectado. Defina o nome de usuário e a senha da sua conta{' '}
              <strong className="text-white">Administrador</strong> para proteger o painel.
            </p>
          </div>
        ) : (
          registrationEnabled && (
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#06050A] border border-[#241C38] mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`h-9 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5] hover:text-white'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`h-9 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'register' ? 'bg-[#8B5CF6] text-white' : 'text-[#9D94B5] hover:text-white'
                }`}
              >
                Criar conta
              </button>
            </div>
          )
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {(needsAdminSetup || mode === 'register') && (
            <div>
              <label htmlFor="auth-displayname" className="block text-xs font-medium text-[#D6D0E8] mb-1.5">
                Nome (opcional)
              </label>
              <input
                id="auth-displayname"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={needsAdminSetup ? 'Ex: Professor Admin' : 'Seu nome'}
                maxLength={60}
                className="w-full h-11 px-3.5 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] transition-colors"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-username" className="block text-xs font-medium text-[#D6D0E8] mb-1.5">
              Nome de usuário
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#766D91] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ex: professor"
                autoComplete="username"
                autoFocus={!needsAdminSetup}
                required
                className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] transition-colors"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#D6D0E8] mb-1.5">
              Senha
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#766D91] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsAdminSetup || mode === 'register' ? 'Mínimo 6 caracteres' : 'Digite sua senha'}
                autoComplete={needsAdminSetup || mode === 'register' ? 'new-password' : 'current-password'}
                autoFocus={needsAdminSetup}
                required
                className="w-full h-11 pl-10 pr-10 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#766D91] hover:text-[#D6D0E8] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {(needsAdminSetup || mode === 'register') && (
            <div>
              <label htmlFor="auth-confirm" className="block text-xs font-medium text-[#D6D0E8] mb-1.5">
                Confirmar senha
              </label>
              <input
                id="auth-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a senha"
                autoComplete="new-password"
                required
                className="w-full h-11 px-3.5 rounded-lg bg-[#06050A] border border-[#2C2245] text-sm text-[#F4F1FA] placeholder:text-[#6B6285] focus:outline-none focus:border-[#8B5CF6] transition-colors"
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2.5" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {loading
              ? 'Autenticando...'
              : needsAdminSetup
                ? 'Criar conta Admin e entrar'
                : mode === 'register'
                  ? 'Criar minha conta'
                  : 'Entrar no painel'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {!needsAdminSetup && !registrationEnabled && (
          <p className="mt-5 text-[11px] text-center text-[#766D91]">
            O cadastro aberto está desativado. Solicite seu login ao administrador.
          </p>
        )}
      </div>
    </div>
  );
}
