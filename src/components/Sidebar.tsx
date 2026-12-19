import {
  Activity,
  Bot,
  CalendarClock,
  LayoutDashboard,
  LogOut,
  MessageSquareHeart,
  Plus,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { PublicUser } from '../types';

export type NavSection =
  | 'today'
  | 'scheduler'
  | 'accounts'
  | 'welcome'
  | 'pv-users'
  | 'reports'
  | 'users'
  | 'settings';

interface SidebarProps {
  active: NavSection;
  onChange: (section: NavSection) => void;
  onNewMessage: () => void;
  onLogout: () => void;
  currentUser: PublicUser;
  wsConnected: boolean;
  schedulerEnabled: boolean;
  currentTime: string;
  timezone: string;
  pendingToday: number;
  botsCount: number;
  chatsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard; adminOnly?: boolean }[] = [
  { id: 'today', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'scheduler', label: 'Agendador', icon: CalendarClock },
  { id: 'accounts', label: 'Contas e Chats', icon: Bot },
  { id: 'welcome', label: 'Saudação', icon: Sparkles },
  { id: 'pv-users', label: 'Usuários do PV', icon: MessageSquareHeart },
  { id: 'reports', label: 'Relatórios', icon: Activity },
  { id: 'users', label: 'Usuários', icon: Users, adminOnly: true },
  { id: 'settings', label: 'Configurações', icon: Settings },
];

export function Sidebar({
  active,
  onChange,
  onNewMessage,
  onLogout,
  currentUser,
  wsConnected,
  schedulerEnabled,
  currentTime,
  timezone,
  pendingToday,
  botsCount,
  chatsCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const shortTz = timezone.split('/').pop()?.replace('_', ' ') || timezone;
  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || currentUser.role === 'admin');
  const initial = (currentUser.displayName || currentUser.username || '?').slice(0, 1).toUpperCase();

  const content = (
    <div className="h-full flex flex-col bg-[#0A0810] border-r border-[#241C38]">
      {/* Brand header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#1D162E] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="28" height="28" rx="8" fill="#1A1230" />
            <rect x="0.5" y="0.5" width="27" height="27" rx="7.5" stroke="#8B5CF6" strokeOpacity="0.5" />
            <path
              d="M7.5 13.7L19.8 8.6L16.5 20.1L12.7 15.8L7.5 13.7Z"
              stroke="#C4B5FD"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M12.7 15.8L19.8 8.6" stroke="#A855F7" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span className="font-[Outfit] text-lg font-bold tracking-tight text-[#F4F1FA] whitespace-nowrap">
            EZYNEX-BOT
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="lg:hidden p-1.5 rounded-lg text-[#9D94B5] hover:text-white hover:bg-[#19132A] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary CTA */}
      <div className="p-4">
        <button
          type="button"
          onClick={() => {
            onNewMessage();
            onCloseMobile();
          }}
          className="w-full h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          Nova mensagem
        </button>
      </div>

      {/* Navigation links */}
      <nav aria-label="Navegação principal" className="flex-1 px-3 space-y-1 overflow-y-auto">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onChange(item.id);
                onCloseMobile();
              }}
              className={`w-full h-10 px-3 rounded-lg flex items-center justify-between text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#8B5CF6]/15 text-[#F4F1FA]'
                  : 'text-[#9D94B5] hover:text-[#F4F1FA] hover:bg-[#141020]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#A855F7]' : 'text-[#766D91]'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'today' && pendingToday > 0 && (
                <span className="font-mono text-xs tabular-nums text-[#C4B5FD]">{pendingToday}</span>
              )}
              {item.id === 'accounts' && (
                <span className="font-mono text-xs tabular-nums text-[#766D91]">
                  {botsCount}/{chatsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Live server clock, account card & real WebSocket connection status */}
      <div className="p-4 border-t border-[#1D162E] space-y-3 text-xs">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[#A9A0C2]">
            <span>Horário do servidor</span>
            <span className="font-mono tabular-nums text-[#F4F1FA] font-medium">{currentTime}</span>
          </div>
          <div className="flex items-center justify-between text-[#766D91]">
            <span className="truncate">{shortTz}</span>
            <span className="whitespace-nowrap">{schedulerEnabled ? 'Auto ativo' : 'Auto pausado'}</span>
          </div>
          <div className="flex items-center gap-2 pt-0.5 text-[#9D94B5]">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                wsConnected ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="whitespace-nowrap">
              {wsConnected ? 'Tempo real conectado' : 'Reconectando...'}
            </span>
          </div>
        </div>

        <div className="pt-3 border-t border-[#1D162E] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#1A1230] border border-[#352854] flex items-center justify-center text-xs font-semibold text-[#C4B5FD] shrink-0">
              {initial}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F4F1FA] truncate">
                {currentUser.displayName || currentUser.username}
              </p>
              <p className="text-[11px] text-[#766D91] truncate">
                @{currentUser.username} · {currentUser.role === 'admin' ? 'Admin' : 'Usuário'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onLogout();
            }}
            title="Sair da conta"
            aria-label="Sair da conta"
            className="h-8 px-2 rounded-lg text-[#9D94B5] hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="text-[11px] font-medium">Sair</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">{content}</aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[85vw] h-full">{content}</div>
          <div className="flex-1 bg-black/70" onClick={onCloseMobile} aria-hidden="true" />
        </div>
      )}
    </>
  );
}
