import { useState } from 'react';
import {
  Search,
  MessageCircle,
  Menu,
  Moon,
  Sun,
  X,
  LogOut,
  Settings,
  ShieldCheck,
  Gift,
  DollarSign,
  Bookmark,
} from 'lucide-react';
import { Avatar } from './Avatar.tsx';
import { APP_ICON_IMAGE, type AppView, type PublicUser } from '../types.ts';

interface TopNavProps {
  appName: string;
  user: PublicUser;
  unreadMessages: number;
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (view: AppView) => void;
  onSearch: (query: string) => void;
  onTriggerAdminLogin: () => void;
  onLogout: () => void;
}

export function TopNav({
  appName,
  user,
  unreadMessages,
  darkMode,
  onToggleDark,
  onNavigate,
  onSearch,
  onTriggerAdminLogin,
  onLogout,
}: TopNavProps) {
  const [searchValue, setSearchValue] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = searchValue.trim();
    if (!trimmed) return;
    // Authorized Admin search shortcut opens login screen (never bypasses auth)
    if (trimmed.toUpperCase() === 'ADMIN') {
      setSearchValue('');
      onTriggerAdminLogin();
      return;
    }
    onSearch(trimmed);
  }

  return (
    <header className="sticky top-0 z-40 h-14 bg-white/95 dark:bg-[#131A26]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
      <div className="max-w-[1440px] h-full mx-auto px-3 sm:px-5 flex items-center justify-between gap-3 sm:gap-6">
        {/* Zone 1: Brand mark */}
        <button
          onClick={() => onNavigate('feed')}
          className="flex items-center gap-2 shrink-0 whitespace-nowrap focus:outline-none"
        >
          <img
            src={APP_ICON_IMAGE}
            alt="NextGen Social"
            className="w-8 h-8 rounded-lg object-cover"
          />
          <span className="font-display font-bold text-base sm:text-lg tracking-tight text-[#185ADB] dark:text-white hidden sm:inline">
            {appName}
          </span>
        </button>

        {/* Zone 2: Global Search */}
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-md relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            placeholder="Search people, posts, #hashtags..."
            aria-label="Search NextGen Social"
            className="w-full h-9 pl-9 pr-8 rounded-full bg-slate-100 dark:bg-slate-800/80 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => { setSearchValue(''); onSearch(''); }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        {/* Zone 3: Messenger & Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={() => onNavigate('messenger')}
            aria-label="Open Messenger"
            className="relative min-w-[40px] min-h-[40px] rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
          >
            <MessageCircle className="w-5 h-5" />
            {unreadMessages > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#185ADB] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadMessages > 99 ? '99+' : unreadMessages}
              </span>
            )}
          </button>

          <button
            onClick={onToggleDark}
            aria-label="Toggle dark mode"
            className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="relative">
            <button
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Open menu"
              className="min-w-[40px] min-h-[40px] rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>

            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-800 shadow-xl z-50 p-2">
                  <button
                    onClick={() => { setMenuOpen(false); onNavigate('profile'); }}
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left"
                  >
                    <Avatar src={user.avatarUrl} name={user.name} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{user.name}</p>
                      <p className="text-xs text-slate-500 truncate">@{user.username}</p>
                    </div>
                  </button>

                  <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

                  <button
                    onClick={() => { setMenuOpen(false); onNavigate('referrals'); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                  >
                    <Gift className="w-4 h-4 text-[#185ADB]" /> Referral Dashboard
                  </button>
                  <button
                    onClick={() => { setMenuOpen(false); onNavigate('monetization'); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                  >
                    <DollarSign className="w-4 h-4 text-[#185ADB]" /> Creator Monetization
                  </button>
                  <button
                    onClick={() => { setMenuOpen(false); onNavigate('saved'); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                  >
                    <Bookmark className="w-4 h-4 text-slate-500" /> Saved Posts
                  </button>
                  <button
                    onClick={() => { setMenuOpen(false); onNavigate('settings'); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                  >
                    <Settings className="w-4 h-4 text-slate-500" /> Privacy &amp; Account
                  </button>
                  <button
                    onClick={() => { setMenuOpen(false); onToggleDark(); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-sm sm:hidden"
                  >
                    {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                    {darkMode ? 'Light Mode' : 'Dark Mode'}
                  </button>

                  {user.role === 'admin' && (
                    <button
                      onClick={() => { setMenuOpen(false); onNavigate('admin'); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium text-[#185ADB] dark:text-sky-400"
                    >
                      <ShieldCheck className="w-4 h-4" /> Admin Dashboard
                    </button>
                  )}

                  <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                  <button
                    onClick={() => { setMenuOpen(false); onLogout(); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 text-sm text-red-600 dark:text-red-400"
                  >
                    <LogOut className="w-4 h-4" /> Sign Out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
